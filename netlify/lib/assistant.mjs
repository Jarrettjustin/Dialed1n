/* ==========================================================================
   assistant.mjs — the DirectMe "talk to AI" assistant for managers   (v46)
   ==========================================================================

   Flow:  voice → text (browser speech, or /transcribe) → plan → manager taps
          Send / Call → send (server re-checks every recipient) or the existing
          in-app call desk rings the person.

   The AI never sends anything by itself. "plan" only proposes actions; the
   manager confirms each one in the app. Every recipient is re-validated on
   the server against the manager's own Team ID before a message is written,
   so a tampered request cannot reach another company's people.

   Messages are ordinary DirectMe messages (Firestore `notifications`, the
   same document shape "Send a message" writes). They are not SMS.

   EMPLOYEE NUMBERS AND NEW-HIRE GROUPS
   The number beside each name is the last four digits of the phone today
   (same rule as the DirectMe app). The plan is a six-digit ID whose first two
   digits mark the new-hire group ("text everyone whose ID starts with 22").
   Store it as users/{uid}.employeeId and employeeNumber() below picks it up
   with no other change; the assistant already filters groups by ID prefix.
   ========================================================================== */
import { env, recordUsage, geminiTokens } from './usage.mjs';

export class AssistError extends Error { constructor(status, message) { super(message); this.status = status; } }

const STAFF = ['employer', 'manager', 'admin'];
const EMPLOYEE = ['agent', 'employee'];
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const MAX_RECIPIENTS = 500;
export const MAX_MESSAGE = 1000;
export const MAX_TITLE = 80;
export const MAX_REQUEST = 1500;
export const MAX_AUDIO_B64 = 4200000;   /* ~3 MB of audio; Netlify caps a request at 6 MB */
const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };

const role = p => String(p?.role || '').trim().toLowerCase();
const active = p => !!String(p?.teamId || '').trim() && p.status !== 'disabled';
export const label = p => String(p.name || p.displayName || [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email || 'Team member').trim().slice(0, 120);

/* The number shown beside a name — see the note at the top of this file. */
export function employeeNumber(p) {
  const explicit = String(p.employeeId ?? p.hireId ?? '').replace(/\D/g, '');
  if (explicit) return explicit.slice(0, 12);
  const phone = String(p.phone || '').replace(/\D/g, '');
  if (phone.length >= 4) return phone.slice(-4);
  return (String(p.id || '').replace(/\D/g, '').slice(-4) || '').padStart(4, '0') || '0000';
}

export async function caller(db, auth, token) {
  if (!token) throw new AssistError(401, 'Sign in to Hiring again to use the assistant.');
  let user;
  try { user = await auth.verifyIdToken(token, true); } catch { throw new AssistError(401, 'Your sign-in expired. Reload DirectMe and try again.'); }
  const snap = await db.collection('users').doc(user.uid).get();
  const p = snap.exists ? snap.data() : null;
  if (!p || !active(p)) throw new AssistError(403, 'An active Hiring team account is required.');
  if (!STAFF.includes(role(p))) throw new AssistError(403, 'Only managers can use the AI assistant.');
  return { uid: user.uid, teamId: String(p.teamId).trim(), name: label(p), email: p.email || '' };
}

export async function roster(db, teamId) {
  const snap = await db.collection('users').where('teamId', '==', teamId).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(p => active(p) && EMPLOYEE.includes(role(p)))
    .map(p => ({ id: p.id, name: label(p), num: employeeNumber(p) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/* ---------------------------------------------------------------- plan -- */
export const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'One or two short sentences back to the manager.' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['message', 'call'] },
          people: { type: 'array', items: { type: 'integer' }, description: 'Roster numbers (#) of specific people.' },
          idPrefix: { type: 'string', description: 'Digits an ID must start with, for a group. Empty if not a group.' },
          everyone: { type: 'boolean', description: 'True only when the manager clearly means the whole team.' },
          title: { type: 'string' },
          message: { type: 'string' }
        },
        required: ['type']
      }
    }
  },
  required: ['reply', 'actions']
};

export function systemPrompt(company, people) {
  const lines = people.slice(0, 800).map((p, i) => '#' + (i + 1) + ' ' + p.name + ' — ID ' + p.num).join('\n');
  return [
    'You are the Dialed1n assistant for a manager' + (company ? ' at ' + company : '') + '. Turn what the manager says into actions they will review and confirm before anything happens.',
    'You can propose only these actions:',
    '- message: a DirectMe in-app message (delivered inside the DirectMe app, not SMS) to specific people, to a group by ID prefix, or to everyone.',
    '- call: an in-app Wi-Fi call to exactly one person.',
    'Rules:',
    '- Use only people from the roster. Refer to them by their roster number (#) in "people". Never invent anyone.',
    '- Each person has an ID. When the manager says something like "IDs that start with 22", "the 22 group" or "new hires beginning with 22", set idPrefix to those digits and leave people empty. Spoken numbers become digits ("twenty-two" → "22").',
    '- Set everyone=true only for clear whole-team requests ("everyone", "all my new hires", "the whole team").',
    '- If a name matches more than one person, or nobody, ask a short question in reply and return no actions for that part.',
    '- Write "message" as the text the employee will read, in the manager\'s voice: fix grammar and drop filler words, keep the meaning, add no new facts, no greeting unless asked. "title" is 2-6 words.',
    '- Several requests in one sentence become several actions.',
    '- You cannot schedule for later, text phone numbers, email, or change accounts. If asked, say so in reply and offer what you can do now.',
    '- reply: one or two short, friendly sentences describing what you prepared (the manager will see Send/Call buttons) or your question.',
    'Return JSON only.',
    '',
    'ROSTER (' + people.length + ' active new hires):',
    lines || '(no active new hires yet)'
  ].join('\n');
}

export function parsePlanJson(text) {
  let t = String(text || '').trim().replace(/^```[a-z]*\s*|\s*```$/gi, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) t = t.slice(a, b + 1);
  try { const j = JSON.parse(t); return j && typeof j === 'object' ? j : null; } catch { return null; }
}

/* AI output → concrete, server-checked actions. Never trusts the model. */
export function resolveActions(raw, people) {
  const notes = [];
  const actions = [];
  const list = Array.isArray(raw?.actions) ? raw.actions.slice(0, 6) : [];
  const byIndex = i => (Number.isInteger(i) && i >= 1 && i <= people.length) ? people[i - 1] : null;
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    if (a.type === 'call') {
      const person = (Array.isArray(a.people) ? a.people : []).map(byIndex).find(Boolean);
      if (person) actions.push({ type: 'call', person });
      continue;
    }
    if (a.type !== 'message') continue;
    const body = String(a.message || '').trim().slice(0, MAX_MESSAGE);
    if (!body) continue;
    const title = (String(a.title || '').trim() || 'DirectMe').slice(0, MAX_TITLE);
    const picked = new Map();
    let group = '';
    if (a.everyone === true) { people.forEach(p => picked.set(p.id, p)); group = 'Everyone on your team'; }
    const prefix = String(a.idPrefix || '').replace(/\D/g, '').slice(0, 6);
    if (!a.everyone && prefix) {
      const hit = people.filter(p => p.num.startsWith(prefix));
      hit.forEach(p => picked.set(p.id, p));
      group = 'IDs starting with ' + prefix;
      if (!hit.length) notes.push('No one on your team has an ID starting with ' + prefix + '.');
    }
    for (const i of Array.isArray(a.people) ? a.people : []) { const p = byIndex(i); if (p) picked.set(p.id, p); }
    const recipients = [...picked.values()].slice(0, MAX_RECIPIENTS);
    if (!recipients.length) continue;
    actions.push({ type: 'message', title, body, group, recipients });
  }
  let reply = String(raw?.reply || '').trim().slice(0, 600);
  if (notes.length) reply = (reply ? reply + ' ' : '') + notes.join(' ');
  if (!reply) reply = actions.length ? 'Here’s what I prepared. Review it and tap to confirm.' : 'Sorry, I didn’t catch who or what. Try again with a name and a message.';
  return { reply, actions };
}

function geminiKey() { return (env('HIRING_GEMINI_API_KEY') || env('GEMINI_API_KEY')).trim(); }
export function assistantModel() { return (env('ASSISTANT_GEMINI_MODEL') || env('HIRING_GEMINI_MODEL') || env('GEMINI_MODEL') || 'gemini-3.5-flash').trim(); }

async function gemini(model, body, fetcher, ms = 20000) {
  const key = geminiKey();
  if (!key) throw new AssistError(503, 'The assistant isn’t set up yet (GEMINI_API_KEY is missing in Netlify).');
  let r;
  try {
    r = await fetcher(GEMINI + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(ms)
    });
  } catch (e) {
    throw new AssistError(504, e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'The AI took too long. Try a shorter request.' : 'Couldn’t reach the AI. Try again.');
  }
  return r;
}

/* history: [{role:'user'|'assistant', text}] from this conversation, newest last. */
export async function plan({ db, me, text, history, fetcher = fetch, record = recordUsage }) {
  const request = String(text || '').trim().slice(0, MAX_REQUEST);
  if (!request) throw new AssistError(400, 'Say or type what you want me to do.');
  const people = await roster(db, me.teamId);
  let company = '';
  try { const t = await db.collection('teams').doc(me.teamId).get(); if (t.exists) company = String(t.data().name || ''); } catch {}
  const contents = [];
  for (const h of (Array.isArray(history) ? history : []).slice(-6)) {
    const t = String(h?.text || '').slice(0, 1000);
    if (t) contents.push({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: t }] });
  }
  contents.push({ role: 'user', parts: [{ text: request }] });
  const model = assistantModel();
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt(company, people) }] },
    contents,
    generationConfig: { temperature: 0.2, maxOutputTokens: 2048, responseMimeType: 'application/json', responseJsonSchema: PLAN_SCHEMA }
  };
  let r = await gemini(model, body, fetcher);
  if (r.status === 400) {               /* a model that rejects the schema option: ask for plain JSON */
    delete body.generationConfig.responseJsonSchema;
    r = await gemini(model, body, fetcher);
  }
  if (!r.ok) {
    console.warn('[assistant] gemini status', r.status);
    if (r.status === 429) throw new AssistError(429, 'The AI is busy right now. Wait a few seconds and try again.');
    if (r.status === 404) throw new AssistError(503, 'The assistant’s AI model (' + model + ') isn’t available. Set ASSISTANT_GEMINI_MODEL in Netlify.');
    throw new AssistError(502, 'The AI couldn’t process that. Try again.');
  }
  const data = await r.json().catch(() => null);
  const used = geminiTokens(data?.usageMetadata);
  if (used) await record(me.teamId, { feature: 'assistant-plan', workspace: 'hiring', gemini: { model, ...used } });
  const text2 = (data?.candidates?.[0]?.content?.parts || []).filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
  const raw = parsePlanJson(text2);
  if (!raw) throw new AssistError(502, 'The AI’s answer wasn’t readable. Try saying it another way.');
  return { ...resolveActions(raw, people), teamSize: people.length };
}

/* ---------------------------------------------------------- transcribe -- */
export async function transcribe({ me, audioBase64, mimeType, seconds, fetcher = fetch, record = recordUsage }) {
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (!AUDIO_TYPES[mime]) throw new AssistError(415, 'That recording format isn’t supported. Type your request instead.');
  if (typeof audioBase64 !== 'string' || !audioBase64 || audioBase64.length > MAX_AUDIO_B64) throw new AssistError(413, 'That recording is too long. Keep voice requests under a minute.');
  const bytes = Buffer.from(audioBase64, 'base64');
  if (bytes.length < 200) throw new AssistError(400, 'I didn’t hear anything. Hold the phone closer and try again.');
  const secs = Math.max(1, Math.min(120, Number(seconds) || Math.ceil(bytes.length / 4000)));
  const openaiKey = env('OPENAI_API_KEY').trim();
  if (openaiKey) {
    const form = new FormData();
    form.append('model', env('ASSISTANT_TRANSCRIBE_MODEL') || 'gpt-4o-mini-transcribe');
    form.append('response_format', 'json');
    form.append('file', new Blob([bytes], { type: mime }), 'request.' + AUDIO_TYPES[mime]);
    let r;
    try {
      r = await fetcher('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + openaiKey }, body: form, signal: AbortSignal.timeout(20000)
      });
    } catch { throw new AssistError(504, 'Voice-to-text took too long. Try again or type it.'); }
    if (!r.ok) {
      console.warn('[assistant] openai transcribe status', r.status);
      throw new AssistError(r.status === 429 ? 429 : 502, 'Couldn’t turn that recording into text. Try again or type it.');
    }
    const data = await r.json().catch(() => ({}));
    const billed = data?.usage?.type === 'duration' && Number(data.usage.seconds) > 0 ? Number(data.usage.seconds) : secs;
    await record(me.teamId, { feature: 'assistant-transcribe', workspace: 'hiring', openaiSeconds: billed });
    return { text: String(data.text || '').trim().slice(0, MAX_REQUEST) };
  }
  /* No OpenAI key: let Gemini listen instead. */
  const model = assistantModel();
  const r = await gemini(model, {
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data: audioBase64 } },
      { text: 'Transcribe this short voice request word for word. Return only the words, no quotes. If there is no speech, return nothing.' }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 600 }
  }, fetcher);
  if (!r.ok) throw new AssistError(502, 'Couldn’t turn that recording into text. Type your request instead.');
  const data = await r.json().catch(() => null);
  const used = geminiTokens(data?.usageMetadata);
  if (used) await record(me.teamId, { feature: 'assistant-transcribe', workspace: 'hiring', gemini: { model, ...used } });
  return { text: (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim().slice(0, MAX_REQUEST) };
}

/* ---------------------------------------------------------------- send -- */
export async function sendMessage({ db, me, title, body, recipientIds, serverTimestamp, now = Date.now }) {
  const text = String(body || '').trim();
  const head = (String(title || '').trim() || 'DirectMe').slice(0, MAX_TITLE);
  if (!text) throw new AssistError(400, 'The message is empty.');
  if (text.length > MAX_MESSAGE) throw new AssistError(400, 'Keep the message under ' + MAX_MESSAGE + ' characters.');
  const ids = [...new Set((Array.isArray(recipientIds) ? recipientIds : []).filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x)))];
  if (!ids.length) throw new AssistError(400, 'Choose who should get this message.');
  if (ids.length > MAX_RECIPIENTS) throw new AssistError(400, 'Send to ' + MAX_RECIPIENTS + ' people or fewer at a time.');
  const docs = [];
  for (let i = 0; i < ids.length; i += 100) docs.push(...await db.getAll(...ids.slice(i, i + 100).map(id => db.collection('users').doc(id))));
  const ok = docs.filter(d => d.exists).map(d => ({ id: d.id, ...d.data() }))
    .filter(p => active(p) && String(p.teamId).trim() === me.teamId && EMPLOYEE.includes(role(p)));
  if (!ok.length) throw new AssistError(403, 'None of those people are active on your team.');
  const batchId = me.uid + '-' + now();
  for (let i = 0; i < ok.length; i += 400) {
    const batch = db.batch();
    for (const p of ok.slice(i, i + 400)) {
      batch.set(db.collection('notifications').doc(), {
        teamId: me.teamId, agentId: p.id, createdBy: me.uid, batchId, savedMessageId: '',
        title: head, body: text, buttonText: '', buttonUrl: '', priority: 'normal', hireCode: '',
        agentEmail: p.email || '', agentName: p.name || label(p), status: 'pending',
        completedAt: null, completedAtMs: null, createdAt: serverTimestamp(), source: 'ai-assistant'
      });
    }
    await batch.commit();
  }
  return { sent: ok.length, skipped: ids.length - ok.length, batchId };
}
