/* ==========================================================================
   Company usage & AI cost — platform-owner card in the admin console (v46)
   ==========================================================================
   Mounted by hiring/index.html when the console opens (event "d1:admin-ready").
   Everything comes from POST /api/admin/usage, which checks the owner UID on
   the server; this file holds no keys and reads no usage data directly. */

const API = '/api/admin/usage';
const PROVIDER = [
  { key: 'gemini', label: 'Google Gemini', env: 'GEMINI_API_KEY', color: 'var(--u-s1)' },
  { key: 'openai', label: 'OpenAI', env: 'OPENAI_API_KEY', color: 'var(--u-s2)' },
  { key: 'elevenlabs', label: 'ElevenLabs', env: 'ELEVENLABS_API_KEY', color: 'var(--u-s3)' }
];
const KEY_CHIPS = [
  ['gemini', 'Gemini'], ['openai', 'OpenAI'], ['elevenlabs', 'ElevenLabs'], ['twilio', 'Twilio'],
  ['hiringFirebase', 'Hiring Firebase'], ['trainingFirebase', 'Training Firebase']
];
const TIERS = ['flash', 'flashLite', 'pro', 'tts'];

let getToken = null, root = null, state = { month: '', overview: null, detail: null, open: '' };

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function money(v) {
  const n = Number(v) || 0;
  if (n > 0 && n < 0.005) return '<$0.01';
  return '$' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function compact(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}
function monthLabel(k, short) {
  const [y, m] = String(k).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: short ? 'short' : 'long', year: short ? undefined : 'numeric', timeZone: 'UTC' });
}
const when = ms => ms ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

async function post(op, body = {}) {
  const token = getToken ? await getToken() : '';
  const res = await fetch(API, { method: 'POST', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ op, ...body }) });
  let data = {};
  try { data = await res.json(); } catch { data = { error: res.status === 404 ? 'The usage service isn’t deployed yet. Deploy the whole ZIP (with netlify/functions).' : 'Usage service unavailable.' }; }
  if (!res.ok) throw new Error(data.error || 'Usage could not be loaded.');
  return data;
}

/* ------------------------------------------------------------- meters -- */
function meter(limit, spent) {
  if (limit.paused) return '<div class="u-limit"><span class="u-flag u-crit" title="AI features are paused for this company">&#9208; Paused</span></div>';
  if (limit.capUsd === null || limit.capUsd === undefined) {
    return '<div class="u-limit"><span class="u-none">No limit</span></div>';
  }
  const pct = limit.capUsd > 0 ? spent / limit.capUsd * 100 : (spent > 0 ? 100 : 0);
  const sev = pct >= 100 ? 'crit' : pct >= 80 ? 'warn' : 'ok';
  const icon = sev === 'crit' ? '&#9888; ' : sev === 'warn' ? '&#9650; ' : '';
  return '<div class="u-limit"><div class="u-meter u-' + sev + '" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(Math.min(pct, 100)) +
    '" aria-label="' + Math.round(pct) + '% of ' + esc(money(limit.capUsd)) + ' monthly limit"><i style="width:' + Math.min(100, pct).toFixed(1) + '%"></i></div>' +
    '<span class="u-ltxt">' + icon + (sev === 'crit' ? '<b>Over limit</b> · ' : '') + Math.round(pct) + '% of ' + money(limit.capUsd) + (limit.mode === 'default' ? ' <em>default</em>' : '') + '</span></div>';
}

/* ----------------------------------------------------------- overview -- */
function renderOverview() {
  const o = state.overview;
  const keys = KEY_CHIPS.map(([k, label]) => '<span class="u-key ' + (o.keys[k] ? 'on' : 'off') + '">' + (o.keys[k] ? '&#10003;' : '&#8212;') + ' ' + label + (o.keys[k] ? '' : ' <small>not set</small>') + '</span>').join('');
  const kpi = (label, value, note) => '<div class="u-kpi"><div class="u-kl">' + label + '</div><div class="u-kv">' + value + '</div>' + (note ? '<div class="u-kn">' + note + '</div>' : '') + '</div>';
  const active = o.companies.filter(c => c.calls > 0).length;
  const rows = o.companies.map(c => {
    const people = c.onFile ? (c.managers + ' mgr · ' + c.employees + ' emp') : '<span class="u-tag">Training only</span>';
    return '<tr class="u-row' + (state.open === c.teamId ? ' on' : '') + '" tabindex="0" data-team="' + esc(c.teamId) + '" aria-label="Open usage for ' + esc(c.name) + '">' +
      '<td><b>' + esc(c.name) + '</b><span class="u-id">' + esc(c.teamId) + '</span></td>' +
      '<td>' + people + '</td><td class="num">' + compact(c.calls) + '</td>' +
      PROVIDER.map(p => '<td class="num">' + money(c.cost[p.key]) + '</td>').join('') +
      '<td class="num"><b>' + money(c.cost.total) + '</b></td><td>' + meter(c.limit, c.cost.total) + '</td></tr>';
  }).join('');
  root.querySelector('.u-body').innerHTML =
    '<div class="u-keys" aria-label="API keys on this site">' + keys + '</div>' +
    '<div class="u-kpis">' +
      kpi('AI cost — ' + esc(monthLabel(o.month)), money(o.totals.total), o.companies.length + ' compan' + (o.companies.length === 1 ? 'y' : 'ies') + ' · ' + active + ' used AI') +
      PROVIDER.map(p => kpi('<span class="u-sw" style="background:' + p.color + '"></span>' + p.label, money(o.totals[p.key]), '<code>' + p.env + '</code>')).join('') +
    '</div>' +
    '<div class="tbl-wrap"><div class="scroll"><table class="u-tbl"><thead><tr><th>Company</th><th>People</th><th class="num">AI requests</th>' +
      PROVIDER.map(p => '<th class="num">' + p.label.replace('Google ', '') + '</th>').join('') +
      '<th class="num">Total</th><th>Monthly limit</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8"><div class="empty">No companies yet. Create one below.</div></td></tr>') +
    '</tbody></table></div></div>' +
    '<p class="u-foot">Costs are estimates: usage counted by Dialed1n × the prices below. Firebase, Netlify and Twilio relay are shared site costs and aren’t split per company.</p>' +
    '<div class="u-detail" hidden></div>' + pricesForm(o.rates);
  root.querySelectorAll('.u-row').forEach(tr => {
    const open = () => openTeam(tr.dataset.team);
    tr.onclick = open;
    tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  });
  wirePrices();
  if (state.open) openTeam(state.open, true);
}

/* ------------------------------------------------------------- detail -- */
async function openTeam(teamId, quiet) {
  state.open = teamId;
  root.querySelectorAll('.u-row').forEach(r => r.classList.toggle('on', r.dataset.team === teamId));
  const box = root.querySelector('.u-detail');
  box.hidden = false;
  if (!quiet) box.innerHTML = '<div class="u-load">Loading usage…</div>';
  try {
    state.detail = await post('team', { teamId, months: 6 });
    renderDetail();
    if (!quiet) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { box.innerHTML = '<div class="u-err">' + esc(e.message) + '</div>'; }
}

function renderDetail() {
  const d = state.detail, box = root.querySelector('.u-detail');
  const sel = d.months.find(m => m.month === state.month) || d.months[0];
  const max = Math.max(...d.months.map(m => m.cost.total), 0.0001);
  const hist = d.months.slice().reverse();
  const peak = hist.reduce((a, m) => (m.cost.total > a.cost.total ? m : a), hist[0]);
  const bars = hist.map(m => {
    const h = m.cost.total > 0 ? Math.max(3, m.cost.total / max * 100) : 0;
    const labelIt = m === peak && m.cost.total > 0 || m.month === sel.month;
    return '<button type="button" class="u-col' + (m.month === sel.month ? ' cur' : '') + '" data-m="' + m.month + '" data-tip="' + esc(monthLabel(m.month) + ': ' + money(m.cost.total)) + '" aria-label="' + esc(monthLabel(m.month) + ', ' + money(m.cost.total)) + '">' +
      '<span class="u-cv">' + (labelIt ? money(m.cost.total) : '') + '</span><span class="u-bar" style="height:' + h.toFixed(1) + '%"></span><span class="u-cl">' + monthLabel(m.month, true) + '</span></button>';
  }).join('');
  const u = sel.units, c = sel.cost;
  const tierRows = TIERS.filter(t => u.gemini[t].calls || u.gemini[t].in || u.gemini[t].out).map(t =>
    '<div class="u-sub"><span>' + esc(d.labels.tiers[t]) + '</span><span>' + compact(u.gemini[t].in) + ' text in · ' + compact(u.gemini[t].audioIn) + ' audio in · ' + compact(u.gemini[t].out) + ' out tokens · ' + compact(u.gemini[t].calls) + ' calls</span><span class="num">' + money(c.geminiTiers[t]) + '</span></div>').join('');
  const provRows =
    '<div class="u-prow"><span><span class="u-sw" style="background:var(--u-s1)"></span><b>Google Gemini</b></span><span>Tokens (AI thinking, transcripts, voices)</span><span class="num"><b>' + money(c.gemini) + '</b></span></div>' + tierRows +
    '<div class="u-prow"><span><span class="u-sw" style="background:var(--u-s2)"></span><b>OpenAI</b></span><span>' + (u.openai.transcribeSeconds / 60).toFixed(1) + ' min voice-to-text · ' + compact(u.openai.calls) + ' calls</span><span class="num"><b>' + money(c.openai) + '</b></span></div>' +
    '<div class="u-prow"><span><span class="u-sw" style="background:var(--u-s3)"></span><b>ElevenLabs</b></span><span>' + Number(u.elevenlabs.chars).toLocaleString() + ' characters · ' + compact(u.elevenlabs.calls) + ' calls</span><span class="num"><b>' + money(c.elevenlabs) + '</b></span></div>';
  const split = c.total > 0 ? '<div class="u-split" role="img" aria-label="' + esc(PROVIDER.map(p => p.label + ' ' + money(c[p.key])).join(', ')) + '">' +
    PROVIDER.filter(p => c[p.key] > 0).map(p => '<i style="flex:' + c[p.key] + ';background:' + p.color + '" title="' + esc(p.label + ' ' + money(c[p.key])) + '"></i>').join('') + '</div>' : '';
  const feats = u.features.length ? u.features.map(f => '<li><span>' + esc(f.label) + '</span><b>' + compact(f.calls) + '</b></li>').join('') : '<li class="u-none">No AI use this month.</li>';
  const L = d.limit;
  const defCap = state.overview?.rates?.defaultCapUsd;
  box.innerHTML =
    '<div class="u-dh"><div><h3>' + esc(d.name) + '</h3><span class="u-id">' + esc(d.teamId) + '</span>' + (d.onFile ? '' : ' <span class="u-tag">Training only</span>') +
      '<span class="u-last">Last AI use: ' + esc(when(d.lastUsedAt)) + '</span></div><button type="button" class="btn btn-sm u-close">Close</button></div>' +
    '<div class="u-grid">' +
      '<section><h4>Last 6 months</h4><div class="u-cols" role="group" aria-label="Monthly AI cost">' + bars + '</div><div class="u-tip" hidden></div>' +
        '<table class="u-sr"><caption>Monthly AI cost for ' + esc(d.name) + '</caption>' + hist.map(m => '<tr><th>' + esc(monthLabel(m.month)) + '</th><td>' + money(m.cost.total) + '</td></tr>').join('') + '</table></section>' +
      '<section><h4>' + esc(monthLabel(sel.month)) + ' by provider <span class="u-tot">' + money(c.total) + '</span></h4>' + split + '<div class="u-prov">' + provRows + '</div></section>' +
      '<section><h4>What used it</h4><ul class="u-feats">' + feats + '</ul></section>' +
      '<section><h4>Monthly limit</h4>' +
        '<p class="u-lnote">' + (L.paused ? '<b class="u-crit-t">&#9208; AI is paused for this company.</b> ' : '') +
          (L.capUsd === null ? 'No limit. ' : 'Limit ' + money(L.capUsd) + (L.mode === 'default' ? ' (default)' : '') + ' — ' + (L.pct ?? 0) + '% used this month. ') +
          'When a company reaches its limit, its AI features stop until next month or until you raise it. Sending DirectMe messages and calls keep working.</p>' +
        '<div class="u-lform"><select class="u-mode" aria-label="Limit type">' +
          '<option value="default"' + (L.mode === 'default' ? ' selected' : '') + '>Use default (' + (typeof defCap === 'number' ? money(defCap) : 'no limit') + ')</option>' +
          '<option value="custom"' + (L.mode === 'custom' ? ' selected' : '') + '>Custom limit</option>' +
          '<option value="none"' + (L.mode === 'none' ? ' selected' : '') + '>No limit</option></select>' +
          '<label class="u-cap">$<input type="number" min="0" step="1" inputmode="decimal" value="' + (L.mode === 'custom' ? L.capUsd : '') + '" placeholder="50" aria-label="Monthly limit in dollars"/> / month</label>' +
          '<label class="u-pause"><input type="checkbox"' + (L.paused ? ' checked' : '') + '/> Pause AI</label>' +
          '<button type="button" class="btn btn-pri btn-sm u-save">Save limit</button><span class="u-lmsg" role="status"></span></div>' +
      '</section>' +
    '</div>';
  box.querySelector('.u-close').onclick = () => { state.open = ''; box.hidden = true; root.querySelectorAll('.u-row').forEach(r => r.classList.remove('on')); };
  const tip = box.querySelector('.u-tip'), cols = box.querySelector('.u-cols');
  box.querySelectorAll('.u-col').forEach(b => {
    const showTip = () => {
      tip.textContent = b.dataset.tip; tip.hidden = false;
      const r = b.getBoundingClientRect(), p = cols.getBoundingClientRect();
      tip.style.left = (r.left - p.left + r.width / 2) + 'px';
    };
    b.onmouseenter = showTip; b.onfocus = showTip;
    b.onmouseleave = b.onblur = () => { tip.hidden = true; };
    b.onclick = () => { state.month = b.dataset.m; const s = root.querySelector('.u-month'); if (s) s.value = state.month; renderDetail(); load(true); };
  });
  const mode = box.querySelector('.u-mode'), cap = box.querySelector('.u-cap input'), msg = box.querySelector('.u-lmsg');
  const sync = () => { cap.disabled = mode.value !== 'custom'; box.querySelector('.u-cap').classList.toggle('dim', cap.disabled); };
  mode.onchange = () => { sync(); if (mode.value === 'custom') cap.focus(); }; sync();
  box.querySelector('.u-save').onclick = async e => {
    const btn = e.currentTarget; btn.disabled = true; msg.className = 'u-lmsg'; msg.textContent = 'Saving…';
    try {
      if (mode.value === 'custom' && (cap.value === '' || Number(cap.value) < 0)) throw new Error('Enter the monthly limit in dollars.');
      state.detail = await post('setLimit', { teamId: d.teamId, mode: mode.value, capUsd: Number(cap.value), paused: box.querySelector('.u-pause input').checked });
      renderDetail();
      const m2 = root.querySelector('.u-lmsg'); m2.className = 'u-lmsg ok'; m2.textContent = 'Saved.';
      load(true);
    } catch (err) { msg.className = 'u-lmsg err'; msg.textContent = err.message; btn.disabled = false; }
  };
}

/* ------------------------------------------------------------- prices -- */
function pricesForm(r) {
  const cell = (path, v) => '<input type="number" min="0" step="0.001" inputmode="decimal" data-path="' + path + '" value="' + v + '"/>';
  const labels = { flash: 'Gemini Flash', flashLite: 'Gemini Flash-Lite', pro: 'Gemini Pro', tts: 'Gemini voice (TTS)' };
  return '<details class="u-prices"><summary>Prices used for these estimates</summary>' +
    '<p class="u-pnote">Starting values were set from the providers’ published prices in November 2026. Check them against your Google, OpenAI and ElevenLabs bills and adjust; every month recalculates with the prices saved here.</p>' +
    '<table class="u-ptbl"><thead><tr><th>Gemini (per 1M tokens)</th><th>Text input</th><th>Audio input</th><th>Output</th></tr></thead><tbody>' +
    TIERS.map(t => '<tr><th>' + labels[t] + '</th><td>$' + cell('gemini.' + t + '.in', r.gemini[t].in) + '</td><td>$' + cell('gemini.' + t + '.audioIn', r.gemini[t].audioIn) + '</td><td>$' + cell('gemini.' + t + '.out', r.gemini[t].out) + '</td></tr>').join('') +
    '</tbody></table>' +
    '<div class="u-pgrid">' +
      '<label>OpenAI voice-to-text <span>$' + cell('openai.transcribePerMin', r.openai.transcribePerMin) + ' per minute</span></label>' +
      '<label>ElevenLabs voices <span>$' + cell('elevenlabs.per1kChars', r.elevenlabs.per1kChars) + ' per 1,000 characters</span></label>' +
      '<label>Default monthly limit for every company <span>$<input type="number" min="0" step="1" data-path="defaultCapUsd" value="' + (typeof r.defaultCapUsd === 'number' ? r.defaultCapUsd : '') + '" placeholder="none"/> blank = no limit</span></label>' +
    '</div><div class="row-actions"><button type="button" class="btn btn-pri u-psave">Save prices</button><button type="button" class="btn u-preset">Fill suggested prices</button><span class="u-pmsg msg"></span></div></details>';
}
function wirePrices() {
  const box = root.querySelector('.u-prices');
  if (!box) return;
  const msg = box.querySelector('.u-pmsg');
  box.querySelector('.u-preset').onclick = () => {
    const defs = state.overview.defaults;
    box.querySelectorAll('input[data-path]').forEach(i => {
      if (i.dataset.path === 'defaultCapUsd') return;
      i.value = i.dataset.path.split('.').reduce((o, k) => o?.[k], defs);
    });
    msg.className = 'u-pmsg msg'; msg.textContent = 'Suggested prices filled in — press Save prices to use them.';
  };
  box.querySelector('.u-psave').onclick = async e => {
    const rates = { gemini: {}, openai: {}, elevenlabs: {} };
    box.querySelectorAll('input[data-path]').forEach(i => {
      const parts = i.dataset.path.split('.');
      let o = rates;
      while (parts.length > 1) { const k = parts.shift(); o = o[k] = o[k] || {}; }
      o[parts[0]] = i.dataset.path === 'defaultCapUsd' && i.value === '' ? null : Number(i.value);
    });
    const btn = e.currentTarget; btn.disabled = true; msg.className = 'u-pmsg msg'; msg.textContent = 'Saving…';
    try {
      await post('setRates', { rates });
      msg.className = 'u-pmsg msg ok'; msg.textContent = 'Prices saved. Costs recalculated.';
      await load(true);
      const again = root.querySelector('.u-prices'); if (again) again.open = true;
    } catch (err) { msg.className = 'u-pmsg msg err'; msg.textContent = err.message; }
    finally { btn.disabled = false; }
  };
}

/* --------------------------------------------------------------- load -- */
async function load(keepOpen) {
  const body = root.querySelector('.u-body');
  const pricesOpen = root.querySelector('.u-prices')?.open;
  if (!keepOpen) body.innerHTML = '<div class="u-load">Loading company usage…</div>';
  try {
    state.overview = await post('overview', { month: state.month || undefined });
    state.month = state.overview.month;
    const sel = root.querySelector('.u-month');
    sel.innerHTML = state.overview.months.map(m => '<option value="' + m + '"' + (m === state.month ? ' selected' : '') + '>' + esc(monthLabel(m)) + '</option>').join('');
    renderOverview();
    if (pricesOpen) root.querySelector('.u-prices').open = true;
  } catch (e) {
    body.innerHTML = '<div class="u-err">' + esc(e.message) + '</div>';
  }
}

function mount(detail) {
  if (root || !detail || !detail.owner) return;
  root = document.getElementById('usageCard');
  if (!root) return;
  getToken = detail.getToken;
  root.classList.remove('hide');
  root.innerHTML = '<div class="u-head"><div><h2>Company usage &amp; AI cost</h2>' +
    '<p class="sub">Every AI request is billed to the company of the person who made it. Click a company to see its breakdown and set its monthly limit.</p></div>' +
    '<div class="u-tools"><select class="u-month" aria-label="Month"></select><button type="button" class="btn u-refresh">Refresh</button></div></div><div class="u-body"></div>';
  root.querySelector('.u-month').onchange = e => { state.month = e.target.value; load(); };
  root.querySelector('.u-refresh').onclick = () => load(true);
  load();
}

window.addEventListener('d1:admin-ready', e => mount(e.detail));
if (window.__d1AdminReady) mount(window.__d1AdminReady);
