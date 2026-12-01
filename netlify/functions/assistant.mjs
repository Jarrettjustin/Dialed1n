/* POST /api/assistant — DirectMe AI assistant for managers (v46).
   Body: { op: "plan", text, history? }                   → { reply, actions }
       | { op: "transcribe", audioBase64, mimeType, seconds } → { text }
       | { op: "send", title, body, recipientIds }        → { sent, skipped }
   Auth: Authorization: Bearer <Hiring Firebase ID token of a manager>.
   AI steps count toward the company's monthly limit; sending is free. */
import { usageDb, usageAuth, assertCanSpend, fieldValues } from '../lib/usage.mjs';
import { caller, plan, transcribe, sendMessage, AssistError } from '../lib/assistant.mjs';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default async function handler(req) {
  try {
    if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
    if (Number(req.headers.get('content-length') || 0) > 4600000) return json(413, { error: 'That recording is too long. Keep it under a minute.' });
    const raw = await req.text();
    if (raw.length > 4600000) return json(413, { error: 'That recording is too long. Keep it under a minute.' });
    let b;
    try { b = JSON.parse(raw || '{}'); } catch { return json(400, { error: 'Invalid request.' }); }
    const db = await usageDb(), auth = await usageAuth();
    if (!db || !auth) return json(503, { error: 'The assistant needs FIREBASE_SERVICE_ACCOUNT (Hiring project) in Netlify.' });
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1] || '';
    const me = await caller(db, auth, token);
    if (b.op === 'plan') {
      await assertCanSpend(me.teamId);
      return json(200, { ok: true, ...await plan({ db, me, text: b.text, history: b.history }) });
    }
    if (b.op === 'transcribe') {
      await assertCanSpend(me.teamId);
      return json(200, { ok: true, ...await transcribe({ me, audioBase64: b.audioBase64, mimeType: b.mimeType, seconds: b.seconds }) });
    }
    if (b.op === 'send') {
      const F = await fieldValues();
      return json(200, { ok: true, ...await sendMessage({ db, me, title: b.title, body: b.body, recipientIds: b.recipientIds, serverTimestamp: () => F.serverTimestamp() }) });
    }
    return json(400, { error: 'Unknown assistant request.' });
  } catch (e) {
    if (e instanceof AssistError) return json(e.status, { error: e.message });
    if (e && e.code === 'usage_limit') return json(402, { error: e.message, ...(e.extra || {}) });
    console.error('[assistant] failed:', e?.code || e?.name || 'error');
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}

export const config = { path: '/api/assistant' };
