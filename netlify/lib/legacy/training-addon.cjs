/* ===========================================================================
   training-addon — "Training add-on" for Hiring accounts.

   In the Hiring admin console (dialed1n.com/hiring/) the platform admin ticks
   "Training" on a Hiring account. That account can then open Training with
   its Hiring login alone — no second email/password.

   POST /.netlify/functions/training-addon   Authorization: Bearer <Hiring ID token>
     → {token}  a Firebase custom token for the Training project.

   What it does, after checking the Hiring account is active and has the
   add-on (users/{uid}.trainingAddon === true) and a team:
     · finds the Training login with the same email, or creates one
       (no password — it is only ever entered through this add-on);
     · makes sure it has a Training profile: same company (Team ID),
       Hiring employer → Training manager, Hiring employee → Training employee.
       An existing Training profile is left exactly as it is, and is only
       linked if it belongs to the same company;
     · returns a custom token the browser signs into Training with.

   Needs on Netlify:
     FIREBASE_SERVICE_ACCOUNT           Hiring  (directme-d5216)   — already set
     TRAINING_FIREBASE_SERVICE_ACCOUNT  Training (ai-training-12b27) — new
   ========================================================================= */

const OWNER_UIDS = (process.env.PLATFORM_OWNER_UIDS || "EQI1dWuLdoRsG4XUdLS9xHrM5wh1,hNZS2wE88qPnSohTa4BfWbEkDPv2")
  .split(",").map(s => s.trim()).filter(Boolean);

let bundle = null;
function getApps(adminSdk) {
  if (bundle) return bundle;
  const h = process.env.HIRING_FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  const t = process.env.TRAINING_FIREBASE_SERVICE_ACCOUNT;
  if (!h) throw Object.assign(new Error("Hiring service account is missing in Netlify (HIRING_FIREBASE_SERVICE_ACCOUNT or FIREBASE_SERVICE_ACCOUNT)."), { code: "hiring-config" });
  if (!t) throw Object.assign(new Error("Training service account is missing in Netlify (TRAINING_FIREBASE_SERVICE_ACCOUNT)."), { code: "training-config" });
  const admin = adminSdk || require("firebase-admin");
  let hs, ts;
  try { hs = JSON.parse(h); ts = JSON.parse(t); } catch (e) { throw Object.assign(new Error("A Firebase service account in Netlify is not valid JSON."), {code: "invalid-config"}); }
  if (hs.project_id !== "directme-d5216" || ts.project_id !== "ai-training-12b27") throw Object.assign(new Error("Firebase service accounts point to the wrong projects. Hiring must use directme-d5216 and Training must use ai-training-12b27."), {code: "wrong-project"});
  const get = (name, sa) => admin.apps.find(a => a && a.name === name) ||
    admin.initializeApp({ credential: admin.credential.cert(sa) }, name);
  const hiring = get("d1-addon-hiring", hs), training = get("d1-addon-training", ts);
  bundle = {
    hiringAuth: hiring.auth(), hiringDb: hiring.firestore(),
    trainingAuth: training.auth(), trainingDb: training.firestore()
  };
  return bundle;
}

const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });

/* Training is sold per business: teams/{teamId}.trainingAddon (boolean).
   A team record with no boolean yet (created before this) falls back to the
   old per-user tick so nobody loses Training during the changeover. */
async function teamAddon(s, data) {
  const teamId = String((data && data.teamId) || "").trim();
  if (!teamId) return undefined;
  const snap = await s.hiringDb.collection("teams").doc(teamId).get();
  const t = snap.exists ? snap.data() : null;
  return t && typeof t.trainingAddon === "boolean" ? t.trainingAddon : undefined;
}

/* Pure: may this Hiring account use Training? `teamFlag` is the business's
   setting (true/false), or undefined when the business hasn't got one yet. */
function eligible(uid, data, teamFlag) {
  if (!data) return { ok: false, status: 403, error: "This Hiring account has no profile." };
  if ((data.status || "active") === "disabled") return { ok: false, status: 403, error: "This Hiring account is disabled." };
  const included = typeof teamFlag === "boolean" ? teamFlag : data.trainingAddon === true;
  if (!included) return { ok: false, status: 403, code: "no-addon", error: "This business doesn't include the Training add-on." };
  if (!String(data.teamId || "").trim() && !OWNER_UIDS.includes(uid))
    return { ok: false, status: 403, error: "This Hiring account isn't attached to a company." };
  return { ok: true };
}
function trainingRole(hiringRole) {
  const r = String(hiringRole || "").trim().toLowerCase();
  return r === "employer" || r === "admin" || r === "manager" ? "employer" : "employee";
}

/* Read only the authenticated Training user's own team's entitlements.
   This covers direct Training logins with no Hiring session, including
   managers who created Training accounts from their New Hires tab. */
async function trainingPolicy(s, tok) {
  let caller;
  try { caller = await s.trainingAuth.verifyIdToken(tok, true); }
  catch (e) { return json(401, { error: "Sign in to Training again." }); }
  try {
    const p = await s.trainingDb.collection("users").doc(caller.uid).get();
    const d = p.exists ? p.data() : null;
    if (!d || d.status === "disabled" || !String(d.teamId || "").trim())
      return json(403, {error: "No active Training profile."});
    const teamId = String(d.teamId).trim();
    const snap = await s.hiringDb.collection("teams").doc(teamId).get();
    const t = snap.exists ? snap.data() : null;
    if (!t) return json(200, {ok: true, training: true, onboarding: false});
    return json(200, {ok: true, training: t.trainingAddon !== false, onboarding: t.onboardingAddon !== false});
  } catch (e) { return failure("hiring-profile", e); }
}

async function handle(event, s, adminSdk) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  try { s = s || getApps(adminSdk); } catch (e) {
    return json(503, {code: e.code && ["hiring-config","training-config","invalid-config","wrong-project"].includes(e.code) ? e.code : "invalid-config", error: ["hiring-config","training-config","invalid-config","wrong-project"].includes(e.code) ? e.message : "Firebase service account initialization failed. Check the Netlify service account JSON and private key."});
  }

  const hdr = (event.headers && (event.headers.authorization || event.headers.Authorization)) || "";
  const tok = hdr.replace(/^Bearer\s+/i, "").trim();
  if (!tok) return json(401, { error: "Sign in first." });
  let request = {};
  try { request = JSON.parse(event.body || "{}"); } catch (e) { return json(400, {error: "Invalid request."}); }
  if (request && request.op === "training-policy") return trainingPolicy(s, tok);
  let caller;
  try { caller = await s.hiringAuth.verifyIdToken(tok, true); }
  catch (e) { return json(401, { error: "Your Hiring sign-in expired. Sign in again." }); }

  let snap;
  try { snap = await s.hiringDb.collection("users").doc(caller.uid).get(); } catch (e) { return failure("hiring-profile", e); }
  const h = snap.exists ? snap.data() : null;
  let flag;
  try { flag = h ? await teamAddon(s, h) : undefined; } catch (e) { return failure("hiring-profile", e); }
  const ok = eligible(caller.uid, h, flag);
  if (!ok.ok) return json(ok.status, { error: ok.error, code: ok.code || "refused" });

  const email = String(caller.email || "").trim().toLowerCase();
  if (h.email && String(h.email).trim().toLowerCase() !== email) return json(409, {code: "email-mismatch", error: "Hiring profile email does not match the authenticated account. Ask your administrator to correct it."});
  if (!email) return json(400, { error: "This Hiring account has no email address." });
  const name = String(h.name || h.displayName || [h.firstName, h.lastName].filter(Boolean).join(" ") || email);

  let tUser;
  try { tUser = await s.trainingAuth.getUserByEmail(email); }
  catch (e) {
    if (!/user-not-found/.test((e && (e.code || (e.errorInfo && e.errorInfo.code))) || "")) return failure("training-account", e);
    try { tUser = await s.trainingAuth.createUser({ email, displayName: name }); }
    catch (err) {
      if (!/email-already-exists/.test(err.code || "")) return failure("training-account", err);
      try { tUser = await s.trainingAuth.getUserByEmail(email); } catch (retry) { return failure("training-account", retry); }
    }
  }

  if (tUser.disabled) return json(403, {code: "disabled", error: "This Training login is disabled. Ask your administrator."});
  try {
  const pRef = s.trainingDb.collection("users").doc(tUser.uid);
  const pSnap = await pRef.get();
  if (pSnap.exists) {
    /* Role-switch support: the Hiring role is authoritative for add-on logins.
       Align the existing Training profile on every add-on sign-in, otherwise
       a promoted employee would still land in their old Training portal.
       NEVER touch a record belonging to another company. */
    const profile = pSnap.data() || {};
    if (profile.status === "disabled") return json(403, {code: "disabled", error: "This Training profile is disabled. Ask your administrator."});
    const tTeam = String(profile.teamId || "").trim();
    if (tTeam && tTeam !== String(h.teamId || "").trim())
      return json(409, { code: "othercompany", error: "A Training login with this email already belongs to a different company. Use that Training login, or ask your administrator." });
    const changes = {};
    if (profile.role !== trainingRole(h.role)) changes.role = trainingRole(h.role);
    if (!tTeam && h.teamId) changes.teamId = String(h.teamId).trim();
    if (Object.keys(changes).length) await pRef.update(changes);
  } else {
    const parts = name.split(/\s+/);
    await pRef.set({
      firstName: h.firstName || parts[0] || "", lastName: h.lastName || parts.slice(1).join(" "),
      name, email, role: trainingRole(h.role), teamId: String(h.teamId || "").trim(),
      status: "active", createdBy: "hiring-addon:" + caller.uid,
      createdAt: new Date(), createdAtMs: Date.now(), source: "hiring-addon"
    });
  }

  } catch (e) { return failure("training-profile", e); }
  let token;
  try { token = await s.trainingAuth.createCustomToken(tUser.uid, { via: "hiring-addon" }); } catch (e) { return failure("training-token", e); }
  return json(200, { ok: true, token });
}

function failure(stage, e) {
  const code = String(e && e.code || "unknown");
  console.error("[training-addon]", stage, /^[a-zA-Z0-9_\/-]{1,80}$/.test(code) ? code : "unknown");
  const messages = {"hiring-profile":"Could not read the Hiring account profile.", "training-account":"Could not find or create the Training authentication account.", "training-profile":"Could not read or save the Training profile.", "training-token":"Could not issue the Training sign-in token."};
  return json(502, {code: stage, error: messages[stage] + " Check the Training/Hiring service account permissions in Netlify and Firebase, then retry."});
}
exports.handler = event => handle(event);
exports.withAdmin = admin => event => handle(event, null, admin);
exports._handle = handle;
exports._eligible = eligible;
exports._trainingRole = trainingRole;
