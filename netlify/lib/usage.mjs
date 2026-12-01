/* ==========================================================================
   usage.mjs — per-company API usage, cost and monthly limits   (v46)
   ==========================================================================

   One Netlify site, one set of API keys (yours), many companies. Every
   paid request is attributed to the signed-in user's Team ID, so you always
   know which company spent what, and each company can have a monthly cap.

   WHERE IT IS STORED (Hiring Firebase project, directme-d5216)

     usage/{teamId}                    { teamId, workspaces[], lastUsedAt,
                                         limit: { capUsd, paused } }
     usage/{teamId}/months/{YYYY-MM}   raw counters for that month:
         gemini.{flash|flashLite|pro|tts}.{in,audioIn,out,calls}
         openai.{transcribeSeconds,calls}
         elevenlabs.{chars,calls}
         features.{feature}.calls
     usageSettings/rates               your prices (defaults below until
                                       you edit them in the admin console)

   Only the server writes these (Admin SDK). The browser never reads them
   directly — the admin console asks /api/admin/usage, which checks the
   platform-owner UID — so firestore.rules does not need to change.

   COST = raw counters × the CURRENT rates. Change a rate in the console and
   every month is recalculated with it; nothing is baked in at write time.

   limit.capUsd:  missing → use the default cap from usageSettings/rates
                  null    → no limit for this company
                  number  → this company's monthly cap in USD
   limit.paused:  true    → all paid AI features are off for this company

   Metering must never break a feature: if Firebase is unreachable or not
   configured, recording is skipped and limits are not enforced (fail open).
   ========================================================================== */
import { AsyncLocalStorage } from 'node:async_hooks';

export const HIRING_PROJECT = 'directme-d5216';
const APP_NAME = 'd1-usage';

export function env(name, fallback = '') {
  const v = (globalThis.Netlify && Netlify.env && Netlify.env.get(name)) || process.env[name];
  return v || fallback;
}

/* --------------------------------------------------------------------------
   prices — USD. Starting values researched Nov 2026; edit them in the admin
   console (Usage & limits → Prices) whenever your provider bills change.
   -------------------------------------------------------------------------- */
export const DEFAULT_RATES = Object.freeze({
  gemini: {                                   /* per 1M tokens */
    flash:     { in: 0.75, audioIn: 1.50, out: 3.75 },   /* Gemini 3.x Flash (intro price to Dec 31 2026) */
    flashLite: { in: 0.30, audioIn: 0.50, out: 1.50 },
    pro:       { in: 2.00, audioIn: 2.00, out: 12.00 },
    tts:       { in: 0.50, audioIn: 0.50, out: 10.00 }   /* text in, audio out */
  },
  openai: { transcribePerMin: 0.003 },        /* gpt-4o-mini-transcribe ≈ $0.003/min */
  elevenlabs: { per1kChars: 0.05 },           /* eleven_flash_v2_5 */
  defaultCapUsd: null                         /* null = companies have no cap unless you set one */
});
export const GEMINI_TIERS = ['flash', 'flashLite', 'pro', 'tts'];
export const TIER_LABEL = { flash: 'Gemini Flash', flashLite: 'Gemini Flash-Lite', pro: 'Gemini Pro', tts: 'Gemini voice (TTS)' };
export const FEATURE_LABEL = {
  'assistant-plan': 'AI assistant — understanding requests',
  'assistant-transcribe': 'AI assistant — voice to text',
  'chat': 'Onboarding chat assistant',
  'call-import-transcribe': 'Import Real Call — transcribe',
  'call-import-analyze': 'Import Real Call — analyze',
  'call-import-diagnose': 'Import Real Call — diagnostics',
  'call-import-upload': 'Import Real Call — upload',
  'call-import-tts': 'Training voices (Gemini)',
  'full-jessica-tts': 'Jessica voice (ElevenLabs)'
};

export function geminiTier(model) {
  const m = String(model || '').toLowerCase();
  if (/tts/.test(m)) return 'tts';
  if (/lite/.test(m)) return 'flashLite';
  if (/pro|argon|ultra/.test(m)) return 'pro';
  return 'flash';
}

const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const clampRate = v => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100000 ? v : null);

/* Merges a stored rates doc over the defaults; anything malformed falls back. */
export function mergeRates(stored) {
  const s = stored || {};
  const out = { gemini: {}, openai: {}, elevenlabs: {}, defaultCapUsd: DEFAULT_RATES.defaultCapUsd };
  for (const t of GEMINI_TIERS) {
    out.gemini[t] = {};
    for (const k of ['in', 'audioIn', 'out']) {
      const v = clampRate(s.gemini?.[t]?.[k]);
      out.gemini[t][k] = v === null ? DEFAULT_RATES.gemini[t][k] : v;
    }
  }
  const tpm = clampRate(s.openai?.transcribePerMin);
  out.openai.transcribePerMin = tpm === null ? DEFAULT_RATES.openai.transcribePerMin : tpm;
  const ek = clampRate(s.elevenlabs?.per1kChars);
  out.elevenlabs.per1kChars = ek === null ? DEFAULT_RATES.elevenlabs.per1kChars : ek;
  if (s.defaultCapUsd === null) out.defaultCapUsd = null;
  else if (clampRate(s.defaultCapUsd) !== null) out.defaultCapUsd = s.defaultCapUsd;
  return out;
}

/* Validates a rates object coming from the admin console. Throws on bad input. */
export function validateRates(input) {
  const bad = msg => { const e = new Error(msg); e.status = 400; throw e; };
  if (!input || typeof input !== 'object') bad('Send the prices to save.');
  const out = { gemini: {}, openai: {}, elevenlabs: {} };
  for (const t of GEMINI_TIERS) {
    out.gemini[t] = {};
    for (const k of ['in', 'audioIn', 'out']) {
      const v = clampRate(Number(input.gemini?.[t]?.[k]));
      if (v === null) bad('Every Gemini price must be a number of dollars (0 or more).');
      out.gemini[t][k] = v;
    }
  }
  const tpm = clampRate(Number(input.openai?.transcribePerMin));
  const ek = clampRate(Number(input.elevenlabs?.per1kChars));
  if (tpm === null || ek === null) bad('OpenAI and ElevenLabs prices must be numbers (0 or more).');
  out.openai.transcribePerMin = tpm; out.elevenlabs.per1kChars = ek;
  if (input.defaultCapUsd === null || input.defaultCapUsd === '' || input.defaultCapUsd === undefined) out.defaultCapUsd = null;
  else {
    const c = clampRate(Number(input.defaultCapUsd));
    if (c === null) bad('The default monthly limit must be a dollar amount, or blank for no limit.');
    out.defaultCapUsd = c;
  }
  return out;
}

/* Raw month counters → dollars. Pure; used by the guard and the dashboard. */
export function monthCost(month, rates) {
  const m = month || {}, r = rates || mergeRates(null);
  const gemini = {};
  let gTotal = 0;
  for (const t of GEMINI_TIERS) {
    const u = m.gemini?.[t] || {};
    const c = (num(u.in) * r.gemini[t].in + num(u.audioIn) * r.gemini[t].audioIn + num(u.out) * r.gemini[t].out) / 1e6;
    gemini[t] = c; gTotal += c;
  }
  const openai = num(m.openai?.transcribeSeconds) / 60 * r.openai.transcribePerMin;
  const elevenlabs = num(m.elevenlabs?.chars) / 1000 * r.elevenlabs.per1kChars;
  return { total: gTotal + openai + elevenlabs, gemini: gTotal, geminiTiers: gemini, openai, elevenlabs };
}

/* Which cap applies to a company. */
export function resolveCap(limit, rates) {
  if (limit && Object.prototype.hasOwnProperty.call(limit, 'capUsd')) {
    if (limit.capUsd === null) return { capUsd: null, mode: 'none' };
    if (typeof limit.capUsd === 'number' && limit.capUsd >= 0) return { capUsd: limit.capUsd, mode: 'custom' };
  }
  const d = rates?.defaultCapUsd;
  return { capUsd: typeof d === 'number' ? d : null, mode: 'default' };
}

export function monthKey(d = new Date()) {
  const t = new Date(d);
  return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0');
}
export const isMonthKey = s => typeof s === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(s);
export const isTeamId = s => typeof s === 'string' && /^[A-Za-z0-9-]{3,64}$/.test(s);
export function featureName(s) {
  return String(s || 'other').toLowerCase().replace(/^\/?(api|\.netlify\/functions)\//, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'other';
}

/* Gemini usageMetadata (generateContent) or Interactions-API usage → tokens. */
export function geminiTokens(meta) {
  if (!meta || typeof meta !== 'object') return null;
  if ('promptTokenCount' in meta || 'candidatesTokenCount' in meta || 'totalTokenCount' in meta) {
    let audio = 0;
    for (const d of meta.promptTokensDetails || []) if (String(d.modality).toUpperCase() === 'AUDIO') audio += num(d.tokenCount);
    const prompt = num(meta.promptTokenCount) + num(meta.toolUsePromptTokenCount);
    let out = num(meta.candidatesTokenCount) + num(meta.thoughtsTokenCount);
    if (!out && num(meta.totalTokenCount) > prompt) out = num(meta.totalTokenCount) - prompt;
    return { in: Math.max(0, prompt - audio), audioIn: audio, out };
  }
  const inT = num(meta.total_input_tokens, num(meta.input_tokens, num(meta.prompt_tokens)));
  const outT = num(meta.total_output_tokens, num(meta.output_tokens, num(meta.completion_tokens))) + num(meta.total_thought_tokens);
  if (!inT && !outT) return null;
  return { in: inT, audioIn: 0, out: outT };
}

/* --------------------------------------------------------------------------
   Firestore (Hiring project) — lazy so training functions don't pay the
   firebase-admin load time unless they actually meter something.
   -------------------------------------------------------------------------- */
let dbOverride;                 /* tests: setUsageDb(fakeDb) or setUsageDb(null) */
let dbPromise = null;
export function setUsageDb(db) { dbOverride = db; dbPromise = null; ratesCache = null; }

export async function usageDb() {
  if (dbOverride !== undefined) return dbOverride;
  if (!dbPromise) dbPromise = (async () => {
    const raw = env('HIRING_FIREBASE_SERVICE_ACCOUNT') || env('FIREBASE_SERVICE_ACCOUNT');
    let account;
    try { account = JSON.parse(raw); } catch { return null; }
    if (account?.project_id !== HIRING_PROJECT) return null;
    const { getApps, initializeApp, cert } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const app = getApps().find(a => a.name === APP_NAME) ||
      initializeApp({ credential: cert(account), projectId: account.project_id }, APP_NAME);
    return getFirestore(app);
  })().catch(e => { console.warn('[usage] firebase unavailable:', e?.name || 'error'); dbPromise = null; return null; });
  return dbPromise;
}
let authOverride;
export function setUsageAuth(a) { authOverride = a; }
/* Firebase Auth for the same Hiring project (admin console + assistant). */
export async function usageAuth() {
  if (authOverride !== undefined) return authOverride;
  const db = await usageDb();
  if (!db) return null;
  const { getApps } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const app = getApps().find(a => a.name === APP_NAME);
  return app ? getAuth(app) : null;
}
let fieldValue = null;
export async function fieldValues() { return FV(); }
async function FV() {
  if (dbOverride !== undefined && dbOverride?.FieldValue) return dbOverride.FieldValue;
  if (!fieldValue) fieldValue = (await import('firebase-admin/firestore')).FieldValue;
  return fieldValue;
}

let ratesCache = null;           /* { at, rates } — 60 s */
export async function getRates(db, fresh = false) {
  if (!fresh && ratesCache && Date.now() - ratesCache.at < 60000) return ratesCache.rates;
  let stored = null;
  try { if (db) { const s = await db.collection('usageSettings').doc('rates').get(); stored = s.exists ? s.data() : null; } }
  catch (e) { console.warn('[usage] rates read failed:', e?.code || e?.name || 'error'); }
  const rates = mergeRates(stored);
  ratesCache = { at: Date.now(), rates };
  return rates;
}
export function clearRatesCache() { ratesCache = null; }

/* --------------------------------------------------------------------------
   recording
   -------------------------------------------------------------------------- */
/* entry: { feature, workspace, gemini:{model,in,audioIn,out}, openaiSeconds, elevenChars } */
export async function recordUsage(teamId, entry = {}) {
  if (!isTeamId(teamId)) return false;
  try {
    const db = await usageDb();
    if (!db) return false;
    const F = await FV(), inc = n => F.increment(Math.max(0, Math.round(num(n) * 1000) / 1000));
    const month = monthKey();
    const feature = featureName(entry.feature);
    const data = { teamId, month, updatedAt: F.serverTimestamp(), features: { [feature]: { calls: inc(1) } } };
    if (entry.gemini) {
      const t = geminiTier(entry.gemini.model);
      data.gemini = { [t]: { in: inc(entry.gemini.in), audioIn: inc(entry.gemini.audioIn), out: inc(entry.gemini.out), calls: inc(1) } };
      const modelKey = String(entry.gemini.model || 'unknown').toLowerCase().replace(/[^a-z0-9-]+/g, '_').slice(0, 60);
      data.models = { [modelKey]: inc(1) };
    }
    if (entry.openaiSeconds) data.openai = { transcribeSeconds: inc(entry.openaiSeconds), calls: inc(1) };
    if (entry.elevenChars) data.elevenlabs = { chars: inc(entry.elevenChars), calls: inc(1) };
    const parent = db.collection('usage').doc(teamId);
    const batch = db.batch();
    batch.set(parent, { teamId, lastUsedAt: F.serverTimestamp(), ...(entry.workspace ? { workspaces: F.arrayUnion(String(entry.workspace)) } : {}) }, { merge: true });
    batch.set(parent.collection('months').doc(month), data, { merge: true });
    await batch.commit();
    return true;
  } catch (e) {
    console.warn('[usage] record failed:', e?.code || e?.name || 'error');
    return false;
  }
}

/* --------------------------------------------------------------------------
   limits
   -------------------------------------------------------------------------- */
export class LimitError extends Error {
  constructor(message, extra) { super(message); this.status = 402; this.code = 'usage_limit'; this.extra = extra || {}; }
}
export async function spendStatus(teamId) {
  const db = await usageDb();
  if (!db || !isTeamId(teamId)) return { ok: true, enforced: false };
  const parent = db.collection('usage').doc(teamId);
  const [p, m, rates] = await Promise.all([parent.get(), parent.collection('months').doc(monthKey()).get(), getRates(db)]);
  const limit = (p.exists && p.data().limit) || {};
  const cap = resolveCap(limit, rates);
  const spent = monthCost(m.exists ? m.data() : {}, rates).total;
  if (limit.paused === true) return { ok: false, paused: true, spent, ...cap, enforced: true };
  if (cap.capUsd !== null && spent >= cap.capUsd) return { ok: false, spent, ...cap, enforced: true };
  return { ok: true, spent, ...cap, enforced: true };
}
export async function assertCanSpend(teamId) {
  let s;
  try { s = await spendStatus(teamId); }
  catch (e) { console.warn('[usage] limit check skipped:', e?.code || e?.name || 'error'); return; }
  if (s.ok) return;
  throw new LimitError(s.paused
    ? 'AI features are paused for your company. Ask your Dialed1n administrator to turn them back on.'
    : 'Your company has reached its monthly AI limit. Ask your Dialed1n administrator to raise it.',
    { spentUsd: Math.round(s.spent * 100) / 100, capUsd: s.capUsd });
}

/* --------------------------------------------------------------------------
   request scope — so deep helpers (Gemini calls) know whose request it is
   without threading teamId through every function signature.
   -------------------------------------------------------------------------- */
const als = new AsyncLocalStorage();
export function runScoped(ctx, fn) { return als.run(Object.assign({ checked: false }, ctx), fn); }
export function scope() { return als.getStore() || null; }
export function setScopeTeam(teamId, uid) { const s = scope(); if (s) { s.teamId = teamId; s.uid = uid; } }
/* Once per request: refuse if the company is paused or over its cap. */
export async function guardScope() {
  const s = scope();
  if (!s || !s.teamId || s.checked) return;
  await assertCanSpend(s.teamId);
  s.checked = true;
}
export function recordScoped(entry) {
  const s = scope();
  if (!s || !s.teamId) return Promise.resolve(false);
  return recordUsage(s.teamId, { feature: s.feature, workspace: s.workspace, ...entry });
}

/* Which provider keys exist on this site — booleans only, never values. */
export function keysConfigured() {
  return {
    gemini: !!(env('GEMINI_API_KEY') || env('HIRING_GEMINI_API_KEY')),
    openai: !!env('OPENAI_API_KEY'),
    elevenlabs: !!env('ELEVENLABS_API_KEY'),
    twilio: !!(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN')),
    hiringFirebase: !!(env('HIRING_FIREBASE_SERVICE_ACCOUNT') || env('FIREBASE_SERVICE_ACCOUNT')),
    trainingFirebase: !!env('TRAINING_FIREBASE_SERVICE_ACCOUNT')
  };
}
