/*
 * v45 — Admin: switch an existing Hiring login between Employee and Manager.
 * POST /.netlify/functions/admin-update-role
 * Authorization: Bearer <Hiring Firebase ID token>
 * Body: { uid: '<target Firebase uid>', role: 'employee' | 'manager' }
 *
 * Only the platform owner's Firebase UID may call this endpoint. Client-side
 * admin badges, team IDs and role values are NEVER authorization. The two
 * stored Hiring roles are deliberately 'agent' and 'employer'.
 *
 * The employee's UID, email, password, team, onboarding records and training
 * submissions are left unchanged. Optional Training add-on accounts are kept
 * in sync (the add-on endpoint also heals the role at the next sign-in).
 */
'use strict';
const OWNER_UIDS = (process.env.PLATFORM_OWNER_UIDS || 'EQI1dWuLdoRsG4XUdLS9xHrM5wh1,hNZS2wE88qPnSohTa4BfWbEkDPv2')
  .split(',').map(s => s.trim()).filter(Boolean);
const response = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(data) });
let apps;
function services() {
  if (apps) return apps;
  const raw = process.env.HIRING_FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  const admin = require('firebase-admin');
  let sa;
  try { sa = JSON.parse(raw); } catch (e) { return null; }
  const hiringApp = admin.apps.find(a => a && a.name === 'role-update-hiring') ||
    admin.initializeApp({ credential: admin.credential.cert(sa) }, 'role-update-hiring');
  let trainingAuth = null, trainingDb = null;
  if (process.env.TRAINING_FIREBASE_SERVICE_ACCOUNT) {
    try {
      const ta = JSON.parse(process.env.TRAINING_FIREBASE_SERVICE_ACCOUNT);
      const trainingApp = admin.apps.find(a => a && a.name === 'role-update-training') ||
        admin.initializeApp({ credential: admin.credential.cert(ta) }, 'role-update-training');
      trainingAuth = trainingApp.auth(); trainingDb = trainingApp.firestore();
    } catch (e) { /* Hiring must still work even if optional Training is unavailable. */ }
  }
  apps = { admin, auth: hiringApp.auth(), db: hiringApp.firestore(), trainingAuth, trainingDb };
  return apps;
}
const canonical = role => ({agent:'employee',employee:'employee',employer:'manager',manager:'manager'})[String(role||'').toLowerCase()] || '';
const stored = role => role === 'manager' ? 'employer' : 'agent';
function permitted(callerUid, targetUid, targetData, role) {
  if (!OWNER_UIDS.includes(callerUid)) return { ok:false, status:403, error:'Only the platform owner can change roles.' };
  if (!targetUid || callerUid === targetUid || OWNER_UIDS.includes(targetUid))
    return { ok:false, status:403, error:'The platform owner cannot change their own role here.' };
  if (role !== 'employee' && role !== 'manager') return { ok:false, status:400, error:'Choose Employee or Manager.' };
  if (!targetData) return { ok:false, status:404, error:'Account not found.' };
  if (String(targetData.role || '').toLowerCase() === 'admin')
    return { ok:false, status:403, error:'Administrator roles are protected.' };
  if (!String(targetData.teamId || '').trim())
    return { ok:false, status:409, error:'Assign this person to a business Team ID before changing their role.' };
  return { ok:true };
}

async function syncTraining(rec, role, s) {
  let included = rec.trainingAddon === true;
  try {
    const tid = String(rec.teamId || '').trim();
    if (tid && s.db) {
      const ts = await s.db.collection('teams').doc(tid).get();
      const t = ts && ts.exists ? ts.data() : null;
      if (t && typeof t.trainingAddon === 'boolean') included = t.trainingAddon;
    }
  } catch (e) { /* fall back to the per-user flag */ }
  if (!included) return { status:'not-linked' };
  if (!s.trainingAuth || !s.trainingDb)
    return { status:'pending', message:'TRAINING_FIREBASE_SERVICE_ACCOUNT is missing. The Hiring role changed; Training will sync when its integration is configured.' };
  const email = String(rec.email || '').trim().toLowerCase();
  if (!email) return { status:'pending', message:'This account needs an email address to link its Training login.' };
  let tUser;
  try { tUser = await s.trainingAuth.getUserByEmail(email); }
  catch (e) {
    if (/user-not-found/.test(String(e && (e.code || e.errorInfo && e.errorInfo.code) || '')))
      return { status:'not-created', message:'Training profile will be created with the new role on first add-on login.' };
    return { status:'failed', message:'Could not look up the linked Training account. The Hiring role is saved.' };
  }
  try {
    const ref = s.trainingDb.collection('users').doc(tUser.uid);
    const snap = await ref.get();
    if (!snap.exists) return { status:'not-created', message:'Training profile will be created on the next add-on login.' };
    const t = snap.data() || {};
    if (t.teamId && String(t.teamId) !== String(rec.teamId))
      return { status:'conflict', message:'Matching Training email belongs to another team. It was not modified.' };
    const changes = {};
    const want = stored(role) === 'employer' ? 'employer' : 'employee';
    if (t.role !== want) changes.role = want;
    if (!t.teamId) changes.teamId = rec.teamId;
    if (Object.keys(changes).length) await ref.update(changes);
    return { status:'synced' };
  } catch (e) { return { status:'failed', message:'Training was not updated; the Hiring role is saved. Retry after checking the integration.' }; }
}

async function handle(event, injected) {
  if (event.httpMethod !== 'POST') return response(405, { error:'Method not allowed' });
  const s = injected || services();
  if (!s) return response(503, { error:'Hiring Firebase is not configured on Netlify.' });
  const bearer = String((event.headers && (event.headers.authorization || event.headers.Authorization)) || '').replace(/^Bearer\s+/i,'').trim();
  if (!bearer) return response(401, { error:'Sign in as the platform owner first.' });
  let caller;
  try { caller = await s.auth.verifyIdToken(bearer, true); }
  catch (e) { return response(401, { error:'Your session expired. Sign in again.' }); }
  if (!OWNER_UIDS.includes(caller.uid)) return response(403, { error:'Only the platform owner can change roles.' });
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return response(400, { error:'Invalid request.' }); }
  const uid = String(body.uid || '').trim(), role = body.role;
  if (!uid || uid.length > 128 || uid.includes('/')) return response(400, { error:'Invalid account identifier.' });
  if (!['employee','manager'].includes(role)) return response(400, { error:'Choose Employee or Manager.' });

  let before;
  try {
    // Changes are committed atomically and only to the role/audit fields.
    // No Firebase Auth user is recreated, and the Team ID never changes.
    const ref = s.db.collection('users').doc(uid);
    if (typeof s.db.runTransaction === 'function') {
      before = await s.db.runTransaction(async tx => {
        const snap = await tx.get(ref), data = snap.exists ? snap.data() : null;
        const guard = permitted(caller.uid, uid, data, role);
        if (!guard.ok) { const e = new Error(guard.error); e.status = guard.status; throw e; }
        if (canonical(data.role) !== role)
          tx.update(ref, {role:stored(role), roleChangedAt:s.admin.firestore.FieldValue.serverTimestamp(), roleChangedBy:caller.uid});
        return data;
      });
    } else { // Injectable test backend; production always uses Firestore transactions.
      const snap = await ref.get(); before = snap.exists ? snap.data() : null;
      const guard = permitted(caller.uid, uid, before, role);
      if (!guard.ok) return response(guard.status, { error:guard.error });
      if (canonical(before.role) !== role)
        await ref.update({role:stored(role), roleChangedAt:s.admin.firestore.FieldValue.serverTimestamp(), roleChangedBy:caller.uid});
    }
  } catch (e) { return response(e.status || 500, { error:e.status ? e.message : 'Role could not be updated. Please try again.' }); }

  const train = await syncTraining(before, role, s);
  return response(200, {ok:true, uid, role, storedRole:stored(role), trainingSync:train.status, trainingMessage:train.message || ''});
}
exports.handler = event => handle(event);
exports._handle = handle;
exports._permitted = permitted;
exports._canonical = canonical;
exports._syncTraining = syncTraining;
