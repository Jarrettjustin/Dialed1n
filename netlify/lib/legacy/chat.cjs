/* ==============================================================
   chat  —  the employee onboarding assistant's backend
   ==============================================================
   employee/index.html POSTs here with {prompt, imageBase64, history}
   and renders the `answer` field of the JSON that comes back. This
   file is the only place the Gemini API key exists: it is read from
   process.env.GEMINI_API_KEY at call time and never leaves this
   process — not in a response, not in a log line, not in the ZIP.

   --------------------------------------------------------------
   WHY THIS FILE EXISTS AS A SERVER FUNCTION
   --------------------------------------------------------------

   Two things cannot happen in a browser:

   1. Holding the Gemini key. Anything the page can read, so can any
      employee with devtools, and a leaked key is billable by anyone
      who finds it.

   2. Deciding who is allowed to ask. The page knows its own teamId,
      but a teamId that arrived from a browser is a claim, not a
      fact — the request body is whatever the sender typed. So this
      function ignores any team in the body entirely and re-derives
      it: verify the Firebase ID token, read users/{uid} with the
      Admin SDK, and use the teamId written there.

   That is the same shape delete-agents.js uses, deliberately. The
   Admin SDK bypasses firestore.rules, so each function is its own
   front door and has to lock itself.

   --------------------------------------------------------------
   ENVIRONMENT
   --------------------------------------------------------------

   Required:
     GEMINI_API_KEY            Google AI Studio key. Server-side only.
     FIREBASE_SERVICE_ACCOUNT  Service-account JSON, one line. Already
                               required by delete-agents.js — the same
                               value serves both.

   Optional:
     GEMINI_MODEL              Default "gemini-3.5-flash" (see below).
     CHAT_ALLOWED_TEAMS        Comma-separated team IDs allowed to use
                               the assistant. Default: Affordacare only.
                               "*" opens it to every signed-in employee
                               who has a company.
     GEMINI_TIMEOUT_MS         Default 20000. Keep it below the Netlify
                               function timeout for this site.
     PLATFORM_OWNER_UIDS       Shared with delete-agents.js; the owner
                               may use the assistant from any company.

   --------------------------------------------------------------
   MODEL
   --------------------------------------------------------------

   Default: gemini-3.5-flash — a current, image-capable, generally
   available model on the Gemini Developer API. Override with
   GEMINI_MODEL without touching this file; other image-capable
   choices at time of writing include gemini-3.8-flash,
   gemini-3.6-flash, gemini-2.5-flash and gemini-2.5-pro. Google
   retires models on its own schedule, so if the assistant starts
   answering "that model isn't available", set GEMINI_MODEL to a
   model listed as current at ai.google.dev/gemini-api/docs/models.
   That error is reported distinctly for exactly this reason.
   ============================================================== */

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/* v46: usage metering + monthly limits. The modern wrapper (chat.mjs)
   hands in netlify/lib/usage.mjs; tests and old callers leave it null and
   nothing is metered. */
let usageApi = null;
exports.setUsage = u => { usageApi = u || null; };

const DEFAULT_MODEL = "gemini-3.5-flash";

/* Affordacare. Matches TC_AFF_TEAM in employee/index.html. */
const AFFORDACARE_TEAM = "709D-37M-1W6A-A79";

/* Same owner list as delete-agents.js, same override variable. The
   owner is not tied to one company, so the team check can't apply. */
const OWNER_UIDS_DEFAULT = ["EQI1dWuLdoRsG4XUdLS9xHrM5wh1", "hNZS2wE88qPnSohTa4BfWbEkDPv2"];
const OWNER_UIDS = process.env.PLATFORM_OWNER_UIDS
  ? process.env.PLATFORM_OWNER_UIDS.split(",").map(s => s.trim()).filter(Boolean)
  : OWNER_UIDS_DEFAULT;
const isOwnerUid = uid => OWNER_UIDS.includes(uid);

/* Which companies get the assistant. Defaults to Affordacare alone so
   that turning this function on does not silently start billing the
   Gemini key for every tenant on the platform. Add a team ID here (or
   set "*") when a company is meant to have it. */
function allowedTeams() {
  const raw = (process.env.CHAT_ALLOWED_TEAMS || "").trim();
  if (!raw) return [AFFORDACARE_TEAM];
  if (raw === "*") return "*";
  return raw.split(",").map(s => s.trim()).filter(Boolean);
}

/* ---- request limits -------------------------------------------
   Bounds, not guesses: an oversized screenshot should come back as a
   sentence the employee can act on, not a 502 from Google.

   THE CEILING THAT MATTERS IS NETLIFY'S, NOT GOOGLE'S.

   Netlify rejects a function request over 6 MB, and it measures the
   *encoded* body. base64 inflates a file by 4/3, so the 5 MB decoded
   image this first allowed arrived as ~6.7 MB on the wire and was
   refused by the platform before this function ran at all — the
   employee saw an opaque failure instead of the polite message below,
   and nothing reached the logs to explain it.

   So the numbers are set from the wire size, backwards:

       6.00 MB   Netlify's hard limit
      -1.50 MB   headroom (history, prompt, JSON, base64 padding)
       ------
       4.50 MB   MAX_BODY_BYTES, refused here with an explanation
       3.00 MB   MAX_IMAGE_B64_CHARS  (~2.25 MB decoded)

   chat-client.js shrinks screenshots to ~1.4 MB encoded in the
   browser before sending, so these are the backstop, not the usual
   path. They are enforced anyway: a browser is not a place to
   enforce anything. */
const MAX_PROMPT_CHARS      = 8000;
const MAX_HISTORY_TURNS     = 16;       /* newest kept, older dropped */
const MAX_HISTORY_CHARS     = 24000;    /* across the whole history */
const MAX_IMAGE_B64_CHARS   = 3000000;  /* ~2.25 MB decoded, ~3 MB on the wire */
const MAX_IMAGE_BYTES       = Math.floor(MAX_IMAGE_B64_CHARS * 3 / 4);
const MAX_BODY_BYTES        = 4500000;  /* the whole request, encoded */
const IMAGE_MIME_OK      = ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif", "image/gif"];

/* --------------------------------------------------------------
   Who the assistant is.

   Deliberately NOT "only answer onboarding checklist questions". An
   employee who asks something off-checklist should get a real answer,
   not a wall. The instruction shapes tone and context; it does not
   fence the subject matter. There are no canned fallback answers
   anywhere in this file — if Gemini cannot be reached, the employee
   is told that, rather than handed a scripted non-answer that reads
   like a real one.
   -------------------------------------------------------------- */
function systemInstruction(companyName) {
  const co = companyName || "Affordacare";
  return [
    `You are the ${co} assistant, embedded in the ${co} agent portal.`,
    "",
    `The people talking to you are insurance agents joining ${co}, which sells ACA`,
    "(Marketplace) plans. Many are mid-onboarding: licensing, E&O, FFM certification,",
    "carrier contracting, PDB records, and getting ready to sell. When a question is",
    "about that, answer it with that context in mind, concretely and in order.",
    "",
    "You are a general-purpose assistant, not a checklist reader. Answer whatever is",
    "asked — general knowledge, writing help, explaining a form, working through a",
    "screenshot — as helpfully as you would anywhere else. Never tell someone their",
    "question is out of scope.",
    "",
    "When an employee sends a screenshot, read it carefully and tell them exactly what",
    "to click or type next, referring to what is actually on their screen.",
    "",
    "Style: direct and practical. Short paragraphs, numbered steps for anything",
    "sequential, Markdown for structure. No preamble.",
    "",
    "Be honest about limits. If you are not sure, say so. You cannot see their",
    "Firestore records, their documents, or their carrier portals, and you cannot",
    "browse the web — if something needs a live lookup or an account only their",
    "administrator can see, say that and tell them who to ask. Never invent a policy,",
    "a deadline, a commission figure, or a carrier requirement: those come from their",
    "employer, and guessing at them causes real harm. For licensing or compliance",
    "specifics, point them to their contracting manager rather than improvising."
  ].join("\n");
}

/* ==============================================================
   Pure parts — testable without Firebase, without the network.
   ============================================================== */

/* The authorisation decision. Takes only facts derived server-side:
   the verified uid and the users/{uid} record read with the Admin
   SDK. Nothing from the request body reaches it.

   Returns {ok:true, teamId} or {ok:false, status, reason}. */
function decide({ callerUid, callerData, teams }) {
  if (isOwnerUid(callerUid)) {
    return { ok: true, teamId: (callerData && callerData.teamId) || "" };
  }
  if (!callerData) {
    return { ok: false, status: 403, reason: "Your account has no profile on file. Ask your administrator to finish setting it up." };
  }
  if ((callerData.status || "active") === "disabled") {
    return { ok: false, status: 403, reason: "This account has been disabled. Contact your administrator." };
  }
  const teamId = callerData.teamId || "";
  if (!teamId) {
    return { ok: false, status: 403, reason: "Your account isn't assigned to a company yet. Ask your administrator to assign it." };
  }
  if (teams !== "*" && !teams.includes(teamId)) {
    /* Says what is refused without naming which companies do have it. */
    return { ok: false, status: 403, reason: "The assistant isn't enabled for your company." };
  }
  return { ok: true, teamId };
}

/* Pull a base64 image out of whatever the page sent.

   The frontend uses FileReader.readAsDataURL, so this normally arrives
   as "data:image/png;base64,AAAA...". A bare base64 string is accepted
   too and assumed to be PNG, so a future frontend change can't quietly
   break the attachment path.

   Returns {ok:true, part} | {ok:false, reason} | {ok:true, part:null}
   when there was no image at all. */
function buildImagePart(imageBase64) {
  if (!imageBase64) return { ok: true, part: null };
  if (typeof imageBase64 !== "string") {
    return { ok: false, reason: "That attachment wasn't readable. Try adding the screenshot again." };
  }

  let mime = "image/png";
  let data = imageBase64.trim();

  const m = /^data:([^;,]+);base64,(.*)$/s.exec(data);
  if (m) {
    mime = m[1].toLowerCase();
    data = m[2];
  } else if (/^data:/.test(data)) {
    return { ok: false, reason: "That attachment wasn't a base64 image. Try a PNG or JPG screenshot." };
  }

  data = data.replace(/\s+/g, "");
  if (!data) return { ok: true, part: null };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    return { ok: false, reason: "That attachment wasn't readable. Try adding the screenshot again." };
  }

  if (!IMAGE_MIME_OK.includes(mime)) {
    return { ok: false, reason: "That file type isn't supported. Please attach a PNG, JPG, or WebP screenshot." };
  }

  /* Decoded size without allocating the buffer twice. */
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  const bytes = Math.floor(data.length * 3 / 4) - padding;
  if (data.length > MAX_IMAGE_B64_CHARS) {
    return {
      ok: false,
      reason: `That screenshot is too large to send (${(bytes / (1024 * 1024)).toFixed(1)} MB). `
            + `Crop it to the part you're asking about, or screenshot one window rather than the whole screen.`
    };
  }

  return { ok: true, part: { inline_data: { mime_type: mime, data } } };
}

/* Turn the page's {role, text} history plus this turn into Gemini
   `contents`. The frontend holds history in React state and sends it
   on every request; nothing is stored on this side between calls (see
   "Conversation state" in readme.md). */
function buildContents({ prompt, history, imagePart }) {
  const contents = [];

  let budget = MAX_HISTORY_CHARS;
  const recent = (Array.isArray(history) ? history : [])
    .filter(h => h && typeof h.text === "string" && h.text.trim())
    .slice(-MAX_HISTORY_TURNS);

  /* Walk backwards so the char budget drops the OLDEST turns. */
  const kept = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const text = String(recent[i].text).slice(0, MAX_PROMPT_CHARS);
    if (text.length > budget) break;
    budget -= text.length;
    kept.unshift({
      role: recent[i].role === "assistant" || recent[i].role === "model" ? "model" : "user",
      parts: [{ text }]
    });
  }

  /* Gemini rejects a history that opens on a model turn. */
  while (kept.length && kept[0].role === "model") kept.shift();

  contents.push(...kept);

  const parts = [];
  const text = String(prompt || "").slice(0, MAX_PROMPT_CHARS).trim();
  if (text) parts.push({ text });
  if (imagePart) parts.push(imagePart);
  if (!parts.length) return null;

  contents.push({ role: "user", parts });
  return contents;
}

/* Everything that can come back from Google, turned into something an
   employee can act on. Status codes are logged; bodies are not — a
   Gemini error body can quote the prompt back. */
function describeUpstream(status) {
  if (status === 400) {
    return { status: 502, error: "The assistant rejected that request. If it keeps happening, the API key or model setting may need attention." };
  }
  if (status === 401 || status === 403) {
    return { status: 502, error: "The assistant isn't configured correctly — its API key was refused. Please tell your administrator." };
  }
  if (status === 404) {
    return { status: 502, error: "The assistant's model isn't available. An administrator needs to set GEMINI_MODEL to a current model." };
  }
  if (status === 429) {
    return { status: 429, error: "The assistant is over its rate limit right now. Please wait a moment and try again." };
  }
  if (status === 503) {
    return { status: 503, error: "The assistant is temporarily overloaded. Please try again in a moment." };
  }
  if (status >= 500) {
    return { status: 502, error: "The assistant had a problem on its end. Please try again." };
  }
  return { status: 502, error: "The assistant couldn't answer that request. Please try again." };
}

/* Gemini can return a response with no text: blocked by a safety
   filter, or stopped at the token limit. Both deserve a true
   explanation rather than a fabricated answer. */
function extractAnswer(payload) {
  const cand = payload && Array.isArray(payload.candidates) ? payload.candidates[0] : null;

  if (!cand) {
    const blocked = payload && payload.promptFeedback && payload.promptFeedback.blockReason;
    if (blocked) {
      return { ok: false, error: "The assistant couldn't answer that one — it was blocked by a content filter. Try rewording the question." };
    }
    return { ok: false, error: "The assistant returned an empty response. Please try again." };
  }

  const parts = (cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
  const text = parts.map(p => (p && typeof p.text === "string") ? p.text : "").join("").trim();

  if (text) {
    if (cand.finishReason === "MAX_TOKENS") {
      return { ok: true, answer: text + "\n\n_(cut off at the length limit — ask me to continue.)_" };
    }
    return { ok: true, answer: text };
  }

  if (cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT") {
    return { ok: false, error: "The assistant couldn't answer that one — it was blocked by a content filter. Try rewording the question." };
  }
  if (cand.finishReason === "MAX_TOKENS") {
    return { ok: false, error: "That answer hit the length limit before any text came back. Try a narrower question." };
  }
  return { ok: false, error: "The assistant returned an empty response. Please try again." };
}

/* ==============================================================
   Firebase Admin — same caching shape as delete-agents.js, and for
   the same reason: cache the bundle, not a piece of it, or the
   second request on a warm instance dies on a missing property.
   ============================================================== */

let adminBundle = null;

function getAdmin() {
  if (adminBundle) return adminBundle;
  /* Env first, require second: an unconfigured site should answer with
     "not configured" rather than crash on a missing module. */
  const raw = process.env.HIRING_FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;                 /* not configured — stays uncached */
  const admin = require("firebase-admin");
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch (e) {
    return null;                         /* malformed — reported as unconfigured */
  }
  const app = admin.apps.length
    ? admin.app()
    : admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  adminBundle = { admin, app };
  return adminBundle;
}

function resetAdminForTests(){ adminBundle = null; }

/* ==============================================================
   The handler.

   `services` is for tests: {auth, db, fetchImpl}. Production passes
   nothing and the real Admin SDK and global fetch are used.
   ============================================================== */

const json = (statusCode, obj) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(obj)
});

async function handle(event, services) {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: { Allow: "POST" }, body: "" };
  }
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  /* ---- 1. configuration ---------------------------------------
     Checked before anything else so a missing variable reads as a
     setup problem rather than a mysterious failure mid-conversation. */
  /* Combined Dialed1n site: the Hiring (DirectMe) assistant can use its own
     key so it never shares quota/billing with the Training call importer.
     HIRING_GEMINI_API_KEY wins; GEMINI_API_KEY is the fallback. */
  const apiKey = (process.env.HIRING_GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    console.error("[chat] GEMINI_API_KEY is not set");
    return json(503, { error: "The assistant isn't configured yet (missing GEMINI_API_KEY). Please tell your administrator." });
  }

  let auth, db;
  const doFetch = (services && services.fetchImpl) || globalThis.fetch;
  if (services && services.auth) {
    ({ auth, db } = services);
  } else {
    const setup = getAdmin();
    if (!setup) {
      console.error("[chat] FIREBASE_SERVICE_ACCOUNT missing or unparseable");
      return json(503, { error: "The assistant isn't configured yet (missing FIREBASE_SERVICE_ACCOUNT). Please tell your administrator." });
    }
    db = setup.admin.firestore();
    auth = setup.admin.auth();
  }

  /* ---- 2. body ------------------------------------------------- */

  /* Size before parse. A body this big is a client that skipped the
     shrink step, and JSON.parse on several megabytes of base64 is
     work worth not doing. Netlify may well have refused it before it
     got here — this is for the case where it did not. */
  const bodyBytes = Buffer.byteLength(event.body || "", "utf8");
  if (bodyBytes > MAX_BODY_BYTES) {
    console.warn("[chat] request body too large:", bodyBytes);
    return json(413, {
      error: "That message is too large to send. If you attached a screenshot, crop it to the part "
           + "you're asking about and try again."
    });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch (e) {
    return json(400, { error: "Invalid request." });
  }

  /* Note what is NOT read from the body: teamId, uid, role, model.
     Anything that decides access or cost is derived server-side. */
  const { prompt, imageBase64, history } = body;

  /* ---- 3. who is asking ---------------------------------------- */
  const authHeader = (event.headers && (event.headers.authorization || event.headers.Authorization)) || "";
  const idToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!idToken) {
    return json(401, { error: "You're signed out. Refresh the page and sign in again." });
  }

  let caller;
  try {
    /* checkRevoked, as in delete-agents.js: a token from a revoked
       session or an account disabled in Firebase Auth is rejected. */
    caller = await auth.verifyIdToken(idToken, true);
  } catch (e) {
    console.warn("[chat] token rejected:", (e && e.code) || "unknown");
    return json(401, { error: "Your session has expired. Refresh the page and sign in again." });
  }

  let callerData = null;
  try {
    const snap = await db.collection("users").doc(caller.uid).get();
    callerData = snap.exists ? snap.data() : null;
  } catch (e) {
    console.error("[chat] profile read failed:", (e && e.code) || "unknown");
    return json(503, { error: "Couldn't verify your access just now. Please try again in a moment." });
  }

  const verdict = decide({ callerUid: caller.uid, callerData, teams: allowedTeams() });
  if (!verdict.ok) {
    return json(verdict.status, { error: verdict.reason });
  }

  /* ---- 4. the message ------------------------------------------ */
  const img = buildImagePart(imageBase64);
  if (!img.ok) return json(413, { error: img.reason });

  const contents = buildContents({ prompt, history, imagePart: img.part });
  if (!contents) {
    return json(400, { error: "Type a question or attach a screenshot first." });
  }

  /* Company name for the system prompt, best effort — a branding
     lookup must never be able to fail the request. */
  let companyName = "";
  try {
    if (verdict.teamId) {
      const t = await db.collection("teams").doc(verdict.teamId).get();
      if (t.exists) companyName = (t.data() || {}).name || "";
    }
  } catch (e) { /* cosmetic only */ }

  /* ---- 4b. company monthly limit (v46) ------------------------- */
  if (usageApi && verdict.teamId) {
    try { await usageApi.assertCanSpend(verdict.teamId); }
    catch (e) {
      if (e && e.code === "usage_limit") return json(402, { error: e.message });
      /* any other failure: fail open, metering never blocks the assistant */
    }
  }

  /* ---- 5. Gemini ----------------------------------------------- */
  const model = (process.env.HIRING_GEMINI_MODEL || process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const timeoutMs = Number(process.env.GEMINI_TIMEOUT_MS || 20000) || 20000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await doFetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        /* Header, not ?key= — a key in a query string ends up in
           access logs and proxy traces. */
        "x-goog-api-key": apiKey
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction(companyName) }] },
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 2048 }
      })
    });
  } catch (e) {
    clearTimeout(timer);
    if (e && (e.name === "AbortError" || e.code === "ABORT_ERR")) {
      console.warn("[chat] upstream timeout after", timeoutMs, "ms");
      return json(504, { error: "The assistant took too long to answer. Please try again — a shorter question or a smaller screenshot usually helps." });
    }
    console.error("[chat] upstream unreachable:", (e && e.code) || (e && e.name) || "unknown");
    return json(502, { error: "Couldn't reach the assistant. Please try again in a moment." });
  }
  clearTimeout(timer);

  if (!res.ok) {
    /* Status only. An error body from Google can echo the prompt. */
    console.error("[chat] upstream status", res.status);
    const d = describeUpstream(res.status);
    return json(d.status, { error: d.error });
  }

  let payload;
  try {
    payload = await res.json();
  } catch (e) {
    console.error("[chat] upstream body was not JSON, status", res.status);
    return json(502, { error: "The assistant sent back something unreadable. Please try again." });
  }

  if (usageApi && verdict.teamId) {
    const used = usageApi.geminiTokens(payload && payload.usageMetadata);
    if (used) await usageApi.recordUsage(verdict.teamId, { feature: "chat", workspace: "hiring", gemini: Object.assign({ model }, used) });
  }

  const out = extractAnswer(payload);
  if (!out.ok) return json(502, { error: out.error });

  /* The shape employee/index.html reads: {answer}. Nothing else is
     needed, and nothing about the caller is echoed back. */
  return json(200, { answer: out.answer });
}

exports.handler = event => handle(event);

/* Exported for tests. Not referenced by the deployed function. */
exports._decide = decide;
exports._handle = handle;
exports._buildImagePart = buildImagePart;
exports._buildContents = buildContents;
exports._extractAnswer = extractAnswer;
exports._describeUpstream = describeUpstream;
exports._systemInstruction = systemInstruction;
exports._getAdmin = getAdmin;
exports._resetAdminForTests = resetAdminForTests;
exports._DEFAULT_MODEL = DEFAULT_MODEL;
exports._AFFORDACARE_TEAM = AFFORDACARE_TEAM;
