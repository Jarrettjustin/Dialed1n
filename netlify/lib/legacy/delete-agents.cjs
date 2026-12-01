/* ==============================================================
   delete-agents
   ==============================================================
   Deletes one or more employees' Firebase Auth accounts so they can
   no longer sign in. Called by the employer dashboard's "All Joined
   Agents" modal after the employer confirms.

   Deleting another user's Auth account needs the Firebase Admin SDK
   (a service account), which can never run in a browser. That is why
   this exists as a server-side function.

   --------------------------------------------------------------
   WHY THIS FILE NEEDED REWRITING IN BUILD 41
   --------------------------------------------------------------

   The Admin SDK bypasses security rules completely. Every check in
   firestore.rules is invisible here — this function is its own front
   door, and it was standing open.

   The previous version authorised like this:

       if (callerRole !== "employer" && callerRole !== "admin") deny;
       ...
       if (callerRole === "employer") { check the team }

   So an account whose Firestore record said role:"admin" skipped the
   team check entirely and could delete ANY account in ANY company.
   Worse, it was trusting exactly the thing build 41 stopped trusting
   everywhere else: a role written in a document. Tightening the rules
   did nothing for this path, because this path never consults them.

   It also never checked whether the caller was disabled, never
   checked what the target was, and so would happily let one employer
   delete another employer — or the platform owner.

   Authority here now matches the rules: the platform owner is a UID,
   and an employer's reach stops at their own company's employees.
   ============================================================== */

/* Must match isOwner() in firestore.rules and storage.rules, and
   OWNER_UIDS in index.html. `node tests/audit-rules.js` checks all four
   agree. Set PLATFORM_OWNER_UIDS in the Netlify environment (comma
   separated) to override without editing code. */
const OWNER_UIDS_DEFAULT = [
  "EQI1dWuLdoRsG4XUdLS9xHrM5wh1",
  "hNZS2wE88qPnSohTa4BfWbEkDPv2"
];

/* PLATFORM_OWNER_UIDS (comma separated) in the Netlify environment overrides
   the list without a code change. Note that if you use it, audit-rules.js can
   no longer verify this file against the rules — it reads the source, not
   your Netlify settings — so keep them in step yourself. */
const OWNER_UIDS = process.env.PLATFORM_OWNER_UIDS
  ? process.env.PLATFORM_OWNER_UIDS.split(",").map(s => s.trim()).filter(Boolean)
  : OWNER_UIDS_DEFAULT;

/* Roles that are not ordinary employees. An employer may delete their
   company's employees; removing anyone else is the owner's job, in the
   admin console. */
const PRIVILEGED_ROLES = ["employer", "admin"];

const isOwnerUid = uid => OWNER_UIDS.includes(uid);

/* --------------------------------------------------------------
   The whole authorisation decision, as one pure function.

   Pure on purpose: it is the part that must be right, and this way it
   can be tested exhaustively without Firebase, without the network,
   and without anything that could quietly succeed. See
   tests/delete-agents.test.js.

   Returns {ok:true} or {ok:false, reason} — reason is shown to the
   caller, so it says what was refused without describing accounts
   they are not allowed to know about.
   -------------------------------------------------------------- */
function decide({ callerUid, callerData, targetUid, targetData }) {

  /* 1. The platform owner's own account is never deletable through a
        web request, by anybody, including the owner. Losing it means
        losing the console; if it ever genuinely needs to go, it goes
        from the Firebase Console. */
  if (isOwnerUid(targetUid)) {
    return { ok: false, reason: "the platform owner account cannot be deleted here" };
  }

  /* 2. Nobody deletes themselves. An employer doing so would strand
        their own company with no staff account. */
  if (callerUid === targetUid) {
    return { ok: false, reason: "you cannot delete your own account" };
  }

  /* 3. The platform owner may delete anyone else, in any company.
        Checked by UID, never by a role field — that is the whole
        point of the rewrite. Deliberately does NOT require a users/
        record, so a missing or damaged one cannot strand the owner. */
  if (isOwnerUid(callerUid)) {
    return { ok: true };
  }

  /* 4. Everyone else must be a live, assigned employer. */
  if (!callerData) {
    return { ok: false, reason: "your account has no profile on file" };
  }
  if ((callerData.status || "active") === "disabled") {
    return { ok: false, reason: "your account is disabled" };
  }
  if (callerData.role !== "employer") {
    /* role:"admin" lands here too, and that is the fix. */
    return { ok: false, reason: "only an employer can remove their company's employees" };
  }
  const callerTeam = callerData.teamId || "";
  if (!callerTeam) {
    return { ok: false, reason: "your account is not assigned to a company" };
  }

  /* 5. The target must exist, be in the caller's company, and be an
        ordinary employee. A missing record is refused rather than
        waved through — the old version treated "no record" as "no
        team to check". */
  if (!targetData) {
    return { ok: false, reason: "no such account in your company" };
  }
  const targetTeam = targetData.teamId || "";
  if (!targetTeam || targetTeam !== callerTeam) {
    /* Same wording as a missing account: an employer probing uids
       should not learn which ones exist elsewhere. */
    return { ok: false, reason: "no such account in your company" };
  }
  if (PRIVILEGED_ROLES.includes(targetData.role)) {
    return { ok: false, reason: "that account is not an employee — ask the platform owner to remove it" };
  }

  return { ok: true };
}

/* -------------------------------------------------------------- */

/* The cache holds the SAME SHAPE the function returns on a cold call.

   It used to cache the Firebase App and return {admin, app}, which meant the
   first call handed back an object with .admin on it and every call after
   that handed back the App itself. Netlify reuses a warm function instance
   for subsequent requests, so the first delete of an instance's life worked
   and the second died on `setup.admin.firestore()` with "Cannot read
   properties of undefined". Intermittent, invisible in testing that only ever
   makes one request, and it had nothing to do with permissions — which is
   exactly the sort of bug that gets misdiagnosed as one.

   Cache the bundle, not a piece of it. */
let adminBundle = null;

function getAdmin() {
  if (adminBundle) return adminBundle;
  const admin = require("firebase-admin");
  const raw = process.env.HIRING_FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;                 /* not configured — stays uncached */
  const serviceAccount = JSON.parse(raw);
  const app = admin.apps.length
    ? admin.app()
    : admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  adminBundle = { admin, app };
  return adminBundle;
}

/* Tests reset the warm-instance state between cases. */
function resetAdminForTests(){ adminBundle = null; }

/* Tests inject their own {auth, db} here. Production passes nothing and
   the real Admin SDK is used. */
async function handle(event, services) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  let uids;
  try {
    uids = (JSON.parse(event.body || "{}").uids || []).filter(Boolean);
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON body" }) };
  }
  if (!uids.length) {
    return { statusCode: 400, body: JSON.stringify({ error: "No uids provided" }) };
  }
  if (uids.length > 200) {
    return { statusCode: 400, body: JSON.stringify({ error: "Too many accounts in one request" }) };
  }

  let auth, db;
  if (services) {
    ({ auth, db } = services);
  } else {
    const setup = getAdmin();
    if (!setup) {
      return {
        statusCode: 500,
        body: JSON.stringify({
          error: "Account deletion isn't configured yet (missing FIREBASE_SERVICE_ACCOUNT). The agent was still removed from the CRM."
        })
      };
    }
    db = setup.admin.firestore();
    auth = setup.admin.auth();
  }

  const authHeader = (event.headers && (event.headers.authorization || event.headers.Authorization)) || "";
  const idToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!idToken) {
    return { statusCode: 401, body: JSON.stringify({ error: "Missing auth token" }) };
  }

  let caller;
  try {
    /* checkRevoked: a token from a session that has since been revoked, or
       from an account disabled in Firebase Auth, is rejected rather than
       accepted on its own say-so. */
    caller = await auth.verifyIdToken(idToken, true);
  } catch (e) {
    return { statusCode: 401, body: JSON.stringify({ error: "Invalid or expired auth token" }) };
  }

  const read = async uid => {
    const snap = await db.collection("users").doc(uid).get();
    return snap.exists ? snap.data() : null;
  };

  const callerData = await read(caller.uid);

  /* One cheap pre-check so an unauthorised caller gets a single clear 403
     instead of a list of per-account refusals. */
  if (!isOwnerUid(caller.uid)) {
    if (!callerData || (callerData.status || "active") === "disabled" || callerData.role !== "employer") {
      return { statusCode: 403, body: JSON.stringify({
        error: "Only an employer can remove their company's employees" }) };
    }
    if (!(callerData.teamId || "")) {
      return { statusCode: 403, body: JSON.stringify({
        error: "Your account is not assigned to a company" }) };
    }
  }

  const errors = [];
  let deleted = 0;

  for (const uid of uids) {
    try {
      const targetData = await read(uid);
      const verdict = decide({ callerUid: caller.uid, callerData, targetUid: uid, targetData });
      if (!verdict.ok) {
        errors.push(`${uid}: ${verdict.reason}`);
        continue;
      }

      /* Two steps, and they can fail independently. Revoking sign-in is the
         one that matters for security, so it goes first — but a success here
         with a failure below leaves an account that cannot sign in and still
         appears in every roster, and reporting that as "deleted" is how it
         stays that way.

         So each step is reported for what it actually did. */
      try {
        await auth.deleteUser(uid);
      } catch (e) {
        /* Already gone from Auth — either it never existed, or a previous
           run got this far and failed on the profile. Either way sign-in is
           revoked, so carry on to the profile. This is what makes re-running
           the same request a safe way to finish the job. */
        if (!e || e.code !== "auth/user-not-found") throw e;
      }

      try {
        await db.collection("users").doc(uid).delete();
      } catch (e) {
        /* Deliberately NOT counted as deleted. The caller is told the truth
           and told that running it again will finish it. */
        errors.push(`${uid}: sign-in was revoked, but the profile could not be `
          + `removed (${(e && e.message) || "unknown error"}). `
          + `Run the deletion again to finish it.`);
        continue;
      }

      deleted++;
    } catch (e) {
      errors.push(`${uid}: ${(e && e.message) || "unknown error"}`);
    }
  }

  if (errors.length) {
    return { statusCode: 207, body: JSON.stringify({ deleted, error: errors.join("; ") }) };
  }
  return { statusCode: 200, body: JSON.stringify({ deleted }) };
}

exports.handler = event => handle(event);

/* Exported for tests. Not referenced by the deployed function. */
exports._decide = decide;
exports._handle = handle;
exports._getAdmin = getAdmin;
exports._resetAdminForTests = resetAdminForTests;
exports._OWNER_UIDS = OWNER_UIDS;
