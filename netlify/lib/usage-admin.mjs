/* Platform-owner usage dashboard backend (v46). Pure logic — the Netlify
   function in netlify/functions/admin-usage.mjs supplies db/auth. */
import {
  getRates, validateRates, monthCost, resolveCap, monthKey, isMonthKey, isTeamId,
  keysConfigured, clearRatesCache, fieldValues, TIER_LABEL, FEATURE_LABEL, GEMINI_TIERS, DEFAULT_RATES
} from './usage.mjs';

export const OWNER_UIDS_DEFAULT = ['EQI1dWuLdoRsG4XUdLS9xHrM5wh1', 'hNZS2wE88qPnSohTa4BfWbEkDPv2'];
export function ownerUids(raw) {
  return raw ? String(raw).split(',').map(s => s.trim()).filter(Boolean) : OWNER_UIDS_DEFAULT;
}
export class AdminError extends Error { constructor(status, message) { super(message); this.status = status; } }

const ms = v => (v && typeof v.toMillis === 'function') ? v.toMillis() : (typeof v === 'number' ? v : (v && v.seconds ? v.seconds * 1000 : null));
const r2 = n => Math.round(n * 10000) / 10000;
const STAFF = ['employer', 'manager', 'admin'];
const EMPLOYEE = ['agent', 'employee'];

export function lastMonths(n, from = new Date()) {
  const out = [], d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  for (let i = 0; i < n; i++) { out.push(monthKey(d)); d.setUTCMonth(d.getUTCMonth() - 1); }
  return out;
}

function costView(c) {
  return { total: r2(c.total), gemini: r2(c.gemini), openai: r2(c.openai), elevenlabs: r2(c.elevenlabs),
    geminiTiers: Object.fromEntries(GEMINI_TIERS.map(t => [t, r2(c.geminiTiers[t])])) };
}
function unitsView(m) {
  const g = {};
  for (const t of GEMINI_TIERS) {
    const u = m?.gemini?.[t] || {};
    g[t] = { in: u.in || 0, audioIn: u.audioIn || 0, out: u.out || 0, calls: u.calls || 0 };
  }
  return {
    gemini: g,
    openai: { transcribeSeconds: m?.openai?.transcribeSeconds || 0, calls: m?.openai?.calls || 0 },
    elevenlabs: { chars: m?.elevenlabs?.chars || 0, calls: m?.elevenlabs?.calls || 0 },
    features: Object.entries(m?.features || {}).map(([k, v]) => ({ key: k, label: FEATURE_LABEL[k] || k, calls: v?.calls || 0 }))
      .sort((a, b) => b.calls - a.calls),
    models: Object.entries(m?.models || {}).map(([k, v]) => ({ model: k.replace(/_/g, '.'), calls: v || 0 })).sort((a, b) => b.calls - a.calls)
  };
}
function limitView(limit, rates, spent) {
  const cap = resolveCap(limit || {}, rates);
  return { mode: cap.mode, capUsd: cap.capUsd, paused: !!(limit && limit.paused),
    pct: cap.capUsd ? Math.min(999, Math.round(spent / cap.capUsd * 100)) : null };
}

async function overview(db, month) {
  const m = isMonthKey(month) ? month : monthKey();
  const [teamsSnap, usersSnap, usageSnap, rates] = await Promise.all([
    db.collection('teams').get(),
    db.collection('users').select('teamId', 'role', 'status').get(),
    db.collection('usage').get(),
    getRates(db, true)
  ]);
  const co = new Map();
  for (const d of teamsSnap.docs) {
    const t = d.data() || {};
    co.set(d.id, { teamId: d.id, name: String(t.name || t.ownerName || d.id), createdAt: ms(t.createdAt), managers: 0, employees: 0, onFile: true });
  }
  const usageById = new Map(usageSnap.docs.map(d => [d.id, d.data() || {}]));
  for (const id of usageById.keys()) {
    if (!co.has(id)) co.set(id, { teamId: id, name: 'Team ' + id, createdAt: null, managers: 0, employees: 0, onFile: false });
  }
  for (const d of usersSnap.docs) {
    const u = d.data() || {}, c = co.get(String(u.teamId || '').trim());
    if (!c || u.status === 'disabled') continue;
    const role = String(u.role || '').toLowerCase();
    if (STAFF.includes(role)) c.managers++; else if (EMPLOYEE.includes(role)) c.employees++;
  }
  const ids = [...co.keys()];
  const monthDocs = ids.length ? await db.getAll(...ids.map(id => db.collection('usage').doc(id).collection('months').doc(m))) : [];
  const totals = { total: 0, gemini: 0, openai: 0, elevenlabs: 0 };
  const companies = ids.map((id, i) => {
    const md = monthDocs[i] && monthDocs[i].exists ? monthDocs[i].data() : {};
    const c = monthCost(md, rates), u = usageById.get(id) || {};
    for (const k of Object.keys(totals)) totals[k] += c[k];
    const calls = Object.values(md.features || {}).reduce((a, f) => a + (f?.calls || 0), 0);
    return { ...co.get(id), lastUsedAt: ms(u.lastUsedAt), workspaces: u.workspaces || [], calls,
      cost: costView(c), limit: limitView(u.limit, rates, c.total) };
  }).sort((a, b) => b.cost.total - a.cost.total || a.name.localeCompare(b.name));
  return { ok: true, month: m, months: lastMonths(12), keys: keysConfigured(), rates, defaults: DEFAULT_RATES,
    labels: { tiers: TIER_LABEL, features: FEATURE_LABEL },
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r2(v)])), companies };
}

async function teamDetail(db, teamId, n) {
  if (!isTeamId(teamId)) throw new AdminError(400, 'Pick a company.');
  const count = Math.max(1, Math.min(12, Number(n) || 6));
  const keys = lastMonths(count);
  const parent = db.collection('usage').doc(teamId);
  const [team, p, rates, ...months] = await Promise.all([
    db.collection('teams').doc(teamId).get(), parent.get(), getRates(db, true),
    ...keys.map(k => parent.collection('months').doc(k).get())
  ]);
  const t = team.exists ? team.data() : {}, u = p.exists ? p.data() : {};
  const rows = keys.map((k, i) => {
    const md = months[i].exists ? months[i].data() : {};
    const c = monthCost(md, rates);
    return { month: k, cost: costView(c), units: unitsView(md) };
  });
  return { ok: true, teamId, name: String(t.name || t.ownerName || ('Team ' + teamId)), onFile: team.exists,
    lastUsedAt: ms(u.lastUsedAt), workspaces: u.workspaces || [],
    limit: limitView(u.limit, rates, rows[0].cost.total), rates, labels: { tiers: TIER_LABEL, features: FEATURE_LABEL }, months: rows };
}

async function setLimit(db, b, uid) {
  if (!isTeamId(b.teamId)) throw new AdminError(400, 'Pick a company.');
  const F = await fieldValues();
  const limit = { paused: b.paused === true, updatedBy: uid, updatedAt: F.serverTimestamp() };
  if (b.mode === 'none') limit.capUsd = null;
  else if (b.mode === 'custom') {
    const cap = Number(b.capUsd);
    if (!isFinite(cap) || cap < 0 || cap > 1000000) throw new AdminError(400, 'Enter the monthly limit in dollars, for example 50.');
    limit.capUsd = Math.round(cap * 100) / 100;
  } else if (b.mode === 'default') limit.capUsd = F.delete();
  else throw new AdminError(400, 'Choose a limit type.');
  await db.collection('usage').doc(b.teamId).set({ teamId: b.teamId, limit }, { merge: true });
  return teamDetail(db, b.teamId, 6);
}

async function setRates(db, b, uid) {
  let rates;
  try { rates = validateRates(b.rates); } catch (e) { throw new AdminError(400, e.message); }
  const F = await fieldValues();
  await db.collection('usageSettings').doc('rates').set({ ...rates, updatedBy: uid, updatedAt: F.serverTimestamp() });
  clearRatesCache();
  return { ok: true, rates: await getRates(db, true) };
}

export async function adminUsage({ db, auth, token, body, owners }) {
  if (!db || !auth) throw new AdminError(503, 'Usage tracking needs FIREBASE_SERVICE_ACCOUNT (the Hiring project service account) in Netlify environment variables.');
  if (!token) throw new AdminError(401, 'Sign in again.');
  let user;
  try { user = await auth.verifyIdToken(token, true); } catch { throw new AdminError(401, 'Your sign-in expired. Reload the page.'); }
  if (!owners.includes(user.uid)) throw new AdminError(403, 'Only the platform owner can see company usage.');
  const b = body || {};
  switch (b.op) {
    case 'overview': return overview(db, b.month);
    case 'team': return teamDetail(db, b.teamId, b.months);
    case 'setLimit': return setLimit(db, b, user.uid);
    case 'setRates': return setRates(db, b, user.uid);
    default: throw new AdminError(400, 'Unknown request.');
  }
}
