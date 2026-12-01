import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { performCall, CallError, iceServers } from '../lib/hiring-calls.mjs';

function hiringApp() {
  const name = 'hiring-manual-calls';
  const existing = getApps().find(app => app.name === name);
  if (existing) return existing;
  const raw = process.env.HIRING_FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  let account;
  try { account = JSON.parse(raw); } catch {}
  if (account?.project_id !== 'directme-d5216') throw new CallError(503, 'Configure the Hiring Firebase service account on this site to enable calls.');
  return initializeApp({ credential: cert(account), projectId: account.project_id }, name);
}
export default async function handler(req) {
  const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  try {
    if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json(401, { error: 'Sign in to Hiring to use calls.' });
    const app = hiringApp();
    let user;
    try { user = await getAuth(app).verifyIdToken(token, true); }
    catch { return json(401, { error: 'Sign in to Hiring again to use calls.' }); }
    const raw = await req.text();
    if (raw.length > 120000) return json(413, { error: 'Call request is too large.' });
    let b;
    try { b = JSON.parse(raw); } catch { return json(400, { error: 'Invalid call request.' }); }
    const call = await performCall(getFirestore(app), user.uid, b);
    if (b.op === 'ice') {
      if (!call || !['preparing', 'ringing'].includes(call.state)) throw new CallError(409, 'This call has ended.');
      return json(200, { iceServers: await iceServers(process.env) });
    }
    return json(200, { call });
  } catch (err) {
    return json(err.status || 500, { error: err instanceof CallError ? err.message : 'The calling service could not complete this request. Try again.' });
  }
}
