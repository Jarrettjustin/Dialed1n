/* POST /api/admin/usage — platform owner only (v46).
   Body: { op: "overview", month? } | { op: "team", teamId, months? }
       | { op: "setLimit", teamId, mode: "default"|"none"|"custom", capUsd?, paused? }
       | { op: "setRates", rates }
   Auth: Authorization: Bearer <Hiring Firebase ID token of the platform owner>. */
import { usageDb, usageAuth, env } from '../lib/usage.mjs';
import { adminUsage, ownerUids, AdminError } from '../lib/usage-admin.mjs';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default async function handler(req) {
  try {
    if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
    const raw = await req.text();
    if (raw.length > 20000) return json(413, { error: 'Request too large.' });
    let body;
    try { body = JSON.parse(raw || '{}'); } catch { return json(400, { error: 'Invalid request.' }); }
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1] || '';
    const [db, auth] = [await usageDb(), await usageAuth()];
    return json(200, await adminUsage({ db, auth, token, body, owners: ownerUids(env('PLATFORM_OWNER_UIDS')) }));
  } catch (e) {
    if (e instanceof AdminError) return json(e.status, { error: e.message });
    console.error('[admin-usage] failed:', e?.code || e?.name || 'error');
    return json(500, { error: 'Usage could not be loaded. Try again.' });
  }
}

export const config = { path: '/api/admin/usage' };
