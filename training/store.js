/* ===========================================================================
   store.js — Firebase Auth + Firestore + Cloud Storage for Call Training.

   This replaces the browser-only IndexedDB version. A new hire records at
   home, the manager opens the dashboard at the office, and the recordings
   are there. That was the one thing V1 could not do.

   ---------------------------------------------------------------------------
   HOW IT LOADS
   ---------------------------------------------------------------------------
   This is an ES module, so it runs after the page parses. Each page creates
   `window.TCReady` in <head> before this file loads, and this file resolves
   it with the signed-in context. Page code does:

       window.TCReady.then(function (me) { ... }, function (err) { ... });

   If Firebase can't be reached or nobody is signed in, TCReady rejects with
   {code, message} and the page shows that instead of spinning. The one
   failure mode we refuse to have is a tab that loads forever — see the note
   at the top of brand.js for why that matters on this platform.

   ---------------------------------------------------------------------------
   AUTH
   ---------------------------------------------------------------------------
   Same Dialed1n session as the rest of the site: same origin, so signing in
   at "/" is enough. Identity and team come from users/{uid}, exactly like
   the employer and employee apps. Nobody types their name anywhere.

     role employer / admin / provider  -> manager portal
     any active role                   -> can do training

   ---------------------------------------------------------------------------
   DATA
   ---------------------------------------------------------------------------
   trainingScenarios/{id}
     teamId, title, category, status: 'draft'|'published',
     steps: [ {id, order, caption, script, coach, audioPath, audioSeconds} ],
     createdAt/Ms, createdBy, createdByName, updatedAt/Ms, updatedBy…

   trainingSubmissions/{id}
     teamId, uid, name, email, scenarioId, scenarioTitle,
     submittedAt/Ms, reviewed, reviewedBy, reviewedByName, reviewedAtMs,
     responses: [ {step, storagePath, seconds, caption, script} ]

   Storage
     training/{teamId}/scenarios/{scenarioId}/{stepId}-{stamp}.<ext>
     training/{teamId}/submissions/{uid}/{submissionId}/{n}-{stamp}.<ext>

   Two platform rules carried over from BACKEND-CONTRACT.md: every document
   carries teamId, and nothing here ever writes `undefined` — Firestore
   rejects the whole update if you do, so optional fields default to "".
   ========================================================================= */

import { initializeApp, getApp, getApps }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc,
  updateDoc, deleteDoc, query, where, serverTimestamp, deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getStorage, ref as sRef, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

import { FIREBASE_CONFIG as FB } from "./firebase-config.js";

const SCENARIOS = "trainingScenarios";
const SUBMISSIONS = "trainingSubmissions";

const app = getApps().length ? getApp() : initializeApp(FB);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

let ctx = null;

/* --------------------------------------------------------------------------
   small helpers
   -------------------------------------------------------------------------- */

function extFor(b) {
  const t = (b.type || "").toLowerCase();
  if (t.indexOf("mpeg") > -1 || t.indexOf("mp3") > -1) return "mp3";
  if (t.indexOf("wav") > -1) return "wav";
  if (t.indexOf("mp4") > -1 || t.indexOf("m4a") > -1) return "m4a";
  if (t.indexOf("ogg") > -1) return "ogg";
  return "webm";
}

function stamp() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/* MediaRecorder hands back "audio/webm;codecs=opus". Storage rules match on
   the content type, so the parameter has to come off before upload or every
   recording is rejected. */
function mimeOf(b) {
  const t = (b.type || "audio/webm").split(";")[0].trim().toLowerCase();
  return t.indexOf("audio/") === 0 ? t : "audio/webm";
}

/* Firestore rejects undefined outright, so optional values land as "" or 0. */
function str(v) { return typeof v === "string" ? v : ""; }
function num(v) { return typeof v === "number" && isFinite(v) ? v : 0; }

function cleanStep(s, i) {
  return {
    id: str(s.id) || "st_" + stamp(),
    order: i,
    section: str(s.section),
    caption: str(s.caption),
    script: str(s.script),
    coach: str(s.coach),
    audioPath: str(s.audioPath),
    audioSeconds: num(s.audioSeconds),
    deliveryStyle: str(s.deliveryStyle).slice(0,600),
    audioSource: ['gemini','jessica'].includes(s.audioSource) ? s.audioSource : '',
    audioText: str(s.audioText), audioDeliveryStyle: str(s.audioDeliveryStyle).slice(0,600),
    audioVoiceName: str(s.audioVoiceName), audioTtsModel: str(s.audioTtsModel)
  };
}

/* --------------------------------------------------------------------------
   audio
   -------------------------------------------------------------------------- */

async function uploadScenarioAudio(scenarioId, stepId, blob) {
  const path = "training/" + ctx.teamId + "/scenarios/" + scenarioId + "/" +
               stepId + "-" + stamp() + "." + extFor(blob);
  await uploadBytes(sRef(storage, path), blob,
                    { contentType: mimeOf(blob) });
  return path;
}

async function uploadResponseAudio(submissionId, index, blob) {
  const path = "training/" + ctx.teamId + "/submissions/" + ctx.uid + "/" +
               submissionId + "/" + index + "-" + stamp() + "." + extFor(blob);
  await uploadBytes(sRef(storage, path), blob,
                    { contentType: mimeOf(blob) });
  return path;
}

/* Download URLs are fetched on demand and never written into Firestore. A
   Firebase download URL carries a permanent token, so storing one would turn
   the document into a bearer link that outlives the rules — the same reason
   the onboarding documents store storagePath instead. */
const urlCache = {};
async function audioUrl(path) {
  if (!path) return null;
  if (urlCache[path]) return urlCache[path];
  try {
    const u = await getDownloadURL(sRef(storage, path));
    urlCache[path] = u;
    return u;
  } catch (e) {
    return null;
  }
}

/* Sweeps files whose owning document was never written — a failed
   submission, or an abandoned new scenario. Never throws, but it does
   report: the caller needs to know whether it can honestly tell someone
   nothing was left behind. */
async function removeAudioMany(paths) {
  let removed = 0;
  const failed = [];
  for (const p of (paths || [])) {
    if (await removeAudio(p)) removed++;
    else failed.push(p);
  }
  return { ok: failed.length === 0, removed, failed };
}

/* Resolves true if the object is gone, false if the delete was refused.
   A "not found" counts as gone — the goal is absence, not a receipt. */
async function removeAudio(path) {
  if (!path) return true;
  delete urlCache[path];
  try {
    await deleteObject(sRef(storage, path));
    return true;
  } catch (e) {
    return !!(e && e.code === "storage/object-not-found");
  }
}

/* --------------------------------------------------------------------------
   scenarios
   -------------------------------------------------------------------------- */

async function listScenarios(opts) {
  opts = opts || {};
  const parts = [collection(db, SCENARIOS), where("teamId", "==", ctx.teamId)];
  if (opts.publishedOnly) parts.push(where("status", "==", "published"));
  const snap = await getDocs(query.apply(null, parts));
  const out = [];
  snap.forEach(d => out.push(Object.assign({ id: d.id }, d.data())));
  /* Sorted here rather than with orderBy so no composite index is needed. */
  out.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
  return out;
}

async function getScenario(id) {
  const d = await getDoc(doc(db, SCENARIOS, id));
  return d.exists() ? Object.assign({ id: d.id }, d.data()) : null;
}

/* The editor reserves an id up front so audio recorded while the scenario is
   still unsaved has a folder to live in. */
const newScenarios = new Map();
function newScenarioId() {
  const id = doc(collection(db, SCENARIOS)).id;
  newScenarios.set(id, null);
  return id;
}

async function saveScenario(id, sc, options) {
  const st = sc.settings || {};
  const body = {
    teamId: ctx.teamId,
    title: str(sc.title) || "Untitled scenario",
    category: str(sc.category) || "Objections",
    description: str(sc.description),
    openingScript: str(sc.openingScript),
    practiceMode: sc.practiceMode === 'full' ? 'full' : 'individual',
    clientVoice: { enabled: !!(sc.clientVoice && sc.clientVoice.enabled), voiceName: str(sc.clientVoice && sc.clientVoice.voiceName) || 'Charon', voiceProfile: ['male50s','male60s','male70s','female50s','female60s','female70s'].includes(sc.clientVoice && sc.clientVoice.voiceProfile) ? sc.clientVoice.voiceProfile : 'natural', model: str(sc.clientVoice && sc.clientVoice.model) || 'gemini-3.8-flash-tts' },
    settings: {
      allowRerecord:     st.allowRerecord     !== false,
      showScript:        st.showScript        !== false,
      requireCompletion: st.requireCompletion !== false
    },
    status: sc.status === "published" ? "published" : "draft",
    steps: (sc.steps || []).map(cleanStep),
    updatedAt: serverTimestamp(),
    updatedAtMs: Date.now(),
    updatedBy: ctx.uid,
    updatedByName: ctx.name
  };
  // IDs reserved in this session are new. Reading them before creating them
  // fails under rules that require resource.data.teamId on every read.
  // Do not catch a permission error and treat an unknown ID as new: that could
  // hide a real access problem on an existing scenario.
  const reserved = newScenarios.has(id);
  const existing = reserved ? null : await getDoc(doc(db, SCENARIOS, id));
  if (reserved || !existing.exists()) {
    let created = newScenarios.get(id);
    if (!created) {
      created = { createdAt: serverTimestamp(), createdAtMs: Date.now(),
                  createdBy: ctx.uid, createdByName: ctx.name };
      if (reserved) newScenarios.set(id, created);
    }
    Object.assign(body, created);
  }
  // Clear unfinished import data in the same write as publishing. A second
  // write could fail after publication and incorrectly report a failed save.
  if (options && options.clearImportDraft) body.importDraft = deleteField();
  await setDoc(doc(db, SCENARIOS, id), body, { merge: true });
  newScenarios.delete(id);
  return id;
}

/* "Finish import later": the part of an imported call that hasn't been
   split into Agent/Client yet, kept on the DRAFT scenario it belongs to
   ({ v, audio:{name,size,lastModified}, units:[{start,end,text}], context }).
   Pass null to clear it. Only managers can read drafts (rules unchanged),
   and it's cleared before a scenario is published. */
async function saveImportDraft(id, draft) {
  await updateDoc(doc(db, SCENARIOS, id), {
    importDraft: draft ? draft : deleteField(),
    updatedAt: serverTimestamp(),
    updatedAtMs: Date.now()
  });
}

async function deleteScenario(id) {
  const sc = await getScenario(id);
  if (sc) for (const st of (sc.steps || [])) await removeAudio(st.audioPath);
  await deleteDoc(doc(db, SCENARIOS, id));
}

/* --------------------------------------------------------------------------
   submissions
   -------------------------------------------------------------------------- */

/* answers: [{blob, seconds}] in step order. Every file uploads before the
   document is written, so a half-finished upload never appears in the
   manager's queue. */
async function submitScenario(scenario, answers, onProgress) {
  const id = doc(collection(db, SUBMISSIONS)).id;
  const responses = [];
  const written = [];
  try {
    for (let i = 0; i < answers.length; i++) {
      onProgress && onProgress(i, answers.length);
      const path = await uploadResponseAudio(id, i + 1, answers[i].blob);
      written.push(path);
      responses.push({
        step: scenario.steps[i].responseNumber || i + 1,
        stepId: str(scenario.steps[i].id),
        section: str(scenario.steps[i].section),
        storagePath: path,
        seconds: num(answers[i].seconds),
        caption: str(scenario.steps[i].caption),
        script: str(scenario.steps[i].script)
      });
    }
    onProgress && onProgress(answers.length, answers.length);
    await writeSubmission(id, scenario, responses);
  } catch (err) {
    /* Answer 3 failed after 1 and 2 landed. No document points at those
       files, so sweep them before handing the trainee back to the exercise.

       The Storage rules allow this precisely because no submission document
       exists for this id yet. If the sweep is refused anyway, say so on the
       error rather than letting the UI promise a clean slate it didn't
       deliver. */
    const swept = await removeAudioMany(written);
    err.partialUploads = written.length;
    err.cleanedUp = swept.ok;
    throw err;
  }
  return id;
}

async function writeSubmission(id, scenario, responses) {
  await setDoc(doc(db, SUBMISSIONS, id), {
    teamId: ctx.teamId,
    uid: ctx.uid,
    name: ctx.name,
    email: ctx.email,
    scenarioId: str(scenario.id),
    scenarioTitle: str(scenario.title),
    submittedAt: serverTimestamp(),
    submittedAtMs: Date.now(),
    reviewed: false,
    reviewedBy: "",
    reviewedByName: "",
    reviewedAtMs: 0,
    managerNotes: "",
    reflection: scenario.reflection || { section: "", stepId: "", text: "" },
    responses: responses
  });
}

async function listSubmissions(opts) {
  opts = opts || {};
  const parts = [collection(db, SUBMISSIONS), where("teamId", "==", ctx.teamId)];
  if (opts.mine) parts.push(where("uid", "==", ctx.uid));
  const snap = await getDocs(query.apply(null, parts));
  const out = [];
  snap.forEach(d => out.push(Object.assign({ id: d.id }, d.data())));
  out.sort((a, b) => (b.submittedAtMs || 0) - (a.submittedAtMs || 0));
  return out;
}

async function setReviewed(id, reviewed) {
  await updateDoc(doc(db, SUBMISSIONS, id), {
    reviewed: !!reviewed,
    reviewedBy: reviewed ? ctx.uid : "",
    reviewedByName: reviewed ? ctx.name : "",
    reviewedAtMs: reviewed ? Date.now() : 0
  });
}

async function saveNotes(id, notes) {
  await updateDoc(doc(db, SUBMISSIONS, id), { managerNotes: str(notes) });
}

async function deleteSubmission(sub) {
  for (const r of (sub.responses || [])) await removeAudio(r.storagePath);
  await deleteDoc(doc(db, SUBMISSIONS, sub.id));
}

/* --------------------------------------------------------------------------
   public surface
   -------------------------------------------------------------------------- */

async function listTeamMembers() {
  if (!ctx || !ctx.isStaff) throw new Error('Manager access is required.');
  const snap = await getDocs(query(collection(db, 'users'), where('teamId', '==', ctx.teamId)));
  const out = [];
  snap.forEach(d => {
    const p = d.data();
    out.push({uid:d.id,firstName:str(p.firstName),lastName:str(p.lastName),
      name:str(p.name)||str(p.displayName)||str(p.email),email:str(p.email),
      role:str(p.role),status:str(p.status)||'active',createdAtMs:num(p.createdAtMs)});
  });
  return out.sort((a,b)=>a.name.localeCompare(b.name));
}

async function createAccount(details) {
  if (!ctx || !ctx.isStaff || !auth.currentUser) throw new Error('Sign in as a manager to create accounts.');
  let response;
  try {
    response = await fetch('/api/training/accounts', {
      method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+await auth.currentUser.getIdToken()},
      body:JSON.stringify(details)
    });
  } catch {
    throw new Error('Could not confirm account creation. Refresh the account list before trying again.');
  }
  let data;try {data=await response.json();} catch {
    throw new Error('The account service is unavailable. Deploy the full v20 folder with Netlify functions, then refresh the account list before retrying.');
  }
  if (!response.ok || !data.ok) {
    const err = new Error(data.message || 'Could not create the account.');
    err.code=data.code || 'account_error';throw err;
  }
  return data.user;
}

/* Ends the Firebase session, then goes to the login page. Without the
   signOut the browser would bounce straight back in from the cached
   session, which makes swapping accounts on a shared machine impossible. */
async function signOutNow() {
  try { await signOut(auth); } catch (e) { /* going to login either way */ }
  /* ?signout=1 makes the login page end the Hiring session too. */
  location.replace("login.html?signout=1");
}

window.Store = {
  listTeamMembers, createAccount,
  signOutNow,
  listScenarios, getScenario, newScenarioId, saveScenario, deleteScenario, saveImportDraft,
  uploadScenarioAudio, audioUrl, removeAudio, removeAudioMany,
  submitScenario, listSubmissions, setReviewed, saveNotes, deleteSubmission,
  /* Proves who is calling the server-side call-import functions. */
  getIdToken: () => auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(""),
  me: () => ctx
};

/* --------------------------------------------------------------------------
   boot
   -------------------------------------------------------------------------- */

function fail(code, message) {
  window.__tcReject && window.__tcReject({ code: code, message: message });
}

/* A tab that spins forever is worse than one that says what went wrong. */
const watchdog = setTimeout(function () {
  fail("timeout",
    "Couldn't reach Firebase. Check your connection, or whether an extension " +
    "is blocking googleapis.com, then reload.");
}, 15000);

onAuthStateChanged(auth, async (user) => {
  clearTimeout(watchdog);

  if (!user) {
    ctx = null;
    location.replace("login.html");
    return;
  }

  let profile = null;
  try {
    const p = await getDoc(doc(db, "users", user.uid));
    profile = p.exists() ? p.data() : null;
  } catch (e) {
    fail("blocked", "Signed in, but your profile couldn't be loaded. " +
                    "If this keeps happening, tell your administrator.");
    return;
  }

  if (!profile) {
    fail("noprofile", "This account doesn't have a profile yet. " +
                      "Ask your administrator to finish setting it up.");
    return;
  }
  if ((profile.status || "active") === "disabled") {
    fail("disabled", "This account has been switched off.");
    return;
  }
  if (!profile.teamId) {
    fail("noteam", "This account isn't attached to a company yet. " +
                   "Ask your administrator to assign it.");
    return;
  }

  /* The role is typed by hand into a Firestore console with no validation,
     so "Manager", " employer " and "EMPLOYER" all turn up in practice.
     Compare on a trimmed lowercase value and treat manager as a synonym
     for employer — a capitalisation slip shouldn't silently drop someone
     into the trainee view with no clue why. */
  const role = String(profile.role || "").trim().toLowerCase();
  const STAFF = ["employer", "manager", "provider", "admin"];
  ctx = {
    uid: user.uid,
    email: user.email || "",
    name: profile.name || profile.displayName || user.email || "Unnamed",
    teamId: profile.teamId,
    role: role,
    isStaff: STAFF.indexOf(role) !== -1
  };

  window.__tcResolve && window.__tcResolve(ctx);
});
