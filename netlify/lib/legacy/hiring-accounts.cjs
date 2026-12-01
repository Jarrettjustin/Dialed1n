/* ===========================================================================
   hiring-accounts — Hiring (directme-d5216) account tools for employers.

   POST /.netlify/functions/hiring-accounts   Authorization: Bearer <ID token>

     {op:"create", firstName, lastName, email, password, role:"employee"|"manager"}
        Creates a login for someone on the CALLER'S OWN team, exactly like the
        admin console does (Auth user + users/{uid}; employees also get a row
        in the CRM's New Hires list). Employers can't do this from the browser
        because firestore.rules only lets the platform owner create users —
        so it runs here, with the service account, after checking the caller.

     {op:"repair-team"}
        If the caller's teams/{teamId} record is missing (the "Live sync isn't
        connected … there is no teams/… record" error), recreates it. The
        caller's teamId is only ever set by the platform owner, so this grants
        nothing the account didn't already have.

   Needs FIREBASE_SERVICE_ACCOUNT (or HIRING_FIREBASE_SERVICE_ACCOUNT) — the
   same value delete-agents.js uses.
   ========================================================================= */

const OWNER_UIDS = (process.env.PLATFORM_OWNER_UIDS || "EQI1dWuLdoRsG4XUdLS9xHrM5wh1,hNZS2wE88qPnSohTa4BfWbEkDPv2")
  .split(",").map(s => s.trim()).filter(Boolean);

let adminBundle = null;
function getAdmin() {
  if (adminBundle) return adminBundle;
  const raw = process.env.HIRING_FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  const admin = require("firebase-admin");
  let sa;
  try { sa = JSON.parse(raw); } catch (e) { return null; }
  const app = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(sa) });
  adminBundle = { admin, app };
  return adminBundle;
}

const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });
const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max || 200);

/* Pure: may this caller manage accounts, and for which team? */
function callerTeam(callerUid, callerData, requestedTeam) {
  const owner = OWNER_UIDS.includes(callerUid);
  if (owner) {
    const t = str(requestedTeam || (callerData && callerData.teamId), 60).toUpperCase();
    return t ? { ok: true, team: t, owner } : { ok: false, status: 400, error: "Pick the team this account belongs to." };
  }
  if (!callerData || (callerData.status || "active") === "disabled")
    return { ok: false, status: 403, error: "Your account isn't active." };
  const role = String(callerData.role || "").toLowerCase();
  if (role !== "employer" && role !== "admin")
    return { ok: false, status: 403, error: "Only a manager can create team logins." };
  const team = str(callerData.teamId, 60);
  if (!team) return { ok: false, status: 403, error: "Your account isn't attached to a company yet." };
  return { ok: true, team, owner: false };
}

async function ensureTeam(db, admin, team, caller, callerData) {
  const ref = db.collection("teams").doc(team);
  const snap = await ref.get();
  if (snap.exists) return { created: false, data: snap.data() || {} };
  const rec = {
    name: str(callerData && callerData.company, 120),
    code: team,
    status: "approved",
    ownerId: caller.uid,
    ownerEmail: caller.email || (callerData && callerData.email) || "",
    ownerName: str(callerData && (callerData.name || callerData.displayName), 120),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    createdBy: caller.email || "",
    repaired: true
  };
  await ref.set(rec, { merge: true });
  return { created: true, data: rec };
}

async function handle(event, services) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  let body;
  try { body = JSON.parse(event.body || "{}"); } catch (e) { return json(400, { error: "Invalid request." }); }

  let admin, auth, db;
  if (services) ({ admin, auth, db } = services);
  else {
    const setup = getAdmin();
    if (!setup) return json(503, { error: "Account tools aren't configured yet (missing FIREBASE_SERVICE_ACCOUNT on Netlify)." });
    admin = setup.admin; auth = admin.auth(); db = admin.firestore();
  }

  const hdr = (event.headers && (event.headers.authorization || event.headers.Authorization)) || "";
  const token = hdr.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "Sign in again and retry." });
  let caller;
  try { caller = await auth.verifyIdToken(token, true); }
  catch (e) { return json(401, { error: "Your sign-in expired. Reload the page and try again." }); }

  const cSnap = await db.collection("users").doc(caller.uid).get();
  const callerData = cSnap.exists ? cSnap.data() : null;
  const who = callerTeam(caller.uid, callerData, body.team);
  if (!who.ok) return json(who.status, { error: who.error });

  if (body.op === "repair-team") {
    const r = await ensureTeam(db, admin, who.team, caller, callerData);
    return json(200, { ok: true, team: who.team, created: r.created });
  }
  if (body.op !== "create") return json(400, { error: "Unknown action." });

  const first = str(body.firstName, 100), last = str(body.lastName, 100);
  const email = str(body.email, 254).toLowerCase(), password = String(body.password || "");
  const role = body.role === "manager" ? "manager" : "employee";
  if (!first) return json(400, { error: "Enter a first name." });
  if (!last) return json(400, { error: "Enter a last name." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: "Enter a valid email address." });
  if (password.length < 6 || password.length > 128) return json(400, { error: "Password must be at least 6 characters." });

  const team = await ensureTeam(db, admin, who.team, caller, callerData);
  const company = str((team.data && team.data.name) || (callerData && callerData.company), 120);
  const name = (first + " " + last).trim();

  let user;
  try { user = await auth.createUser({ email, password, displayName: name }); }
  catch (e) {
    const c = e && (e.code || (e.errorInfo && e.errorInfo.code)) || "";
    if (/email-already-exists/.test(c)) return json(409, { error: "There's already a Hiring login for that email." });
    if (/invalid-password/.test(c)) return json(400, { error: "That password isn't allowed. Use at least 6 characters." });
    if (/invalid-email/.test(c)) return json(400, { error: "Enter a valid email address." });
    return json(500, { error: "Couldn't create the login. Try again." });
  }

  const FV = admin.firestore.FieldValue;
  try {
    await db.collection("users").doc(user.uid).set({
      uid: user.uid, role: role === "employee" ? "agent" : "employer", teamId: who.team,
      firstName: first, lastName: last, name, displayName: name, email, phone: "",
      company, fcmTokens: [], status: "active",
      createdAt: FV.serverTimestamp(), createdBy: caller.email || ""
    });
  } catch (e) {
    try { await auth.deleteUser(user.uid); } catch (e2) {}
    return json(500, { error: "Couldn't save the new account. Nothing was created — try again." });
  }

  if (role === "employee") {
    /* Same row the admin console adds, so the person shows up in New Hires
       and Documents straight away (an open CRM tab picks it up live). */
    try {
      await db.collection("crmState").doc(who.team).set({
        contacts: FV.arrayUnion({
          id: "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 9),
          firstName: first, lastName: last, npn: "", phone: "", email, workEmail: "",
          hired: "scheduled", customFields: [], notes: [], progress: {}, createdAt: Date.now()
        }),
        _writer: "hiring-accounts", _rev: Date.now()
      }, { merge: true });
    } catch (e) { /* the login works either way; the row can be added by hand */ }
  }

  return json(200, { ok: true, uid: user.uid, name, email, role, team: who.team, teamCreated: team.created });
}

exports.handler = event => handle(event);
exports._handle = handle;
exports._callerTeam = callerTeam;
