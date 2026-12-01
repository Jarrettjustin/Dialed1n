/* v46: per-company usage metering, monthly limits and the owner dashboard backend.
   Run: node --test tests/v46-usage.mjs */
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { createRequire } from 'node:module';
import { fakeDb, fakeAuth } from './fake-firestore.mjs';
import * as usage from '../netlify/lib/usage.mjs';
import { adminUsage, AdminError } from '../netlify/lib/usage-admin.mjs';
import { handler, readCandidate } from '../netlify/lib/call-import.mjs';

const { recordUsage, setUsageDb, monthCost, mergeRates, assertCanSpend, monthKey, runScoped, setScopeTeam, guardScope, recordScoped, geminiTokens, geminiTier } = usage;
const M = monthKey();
let db;
beforeEach(() => { db = fakeDb(); setUsageDb(db); });

test('Gemini token parsing splits audio from text input and counts thinking as output', () => {
  assert.deepEqual(geminiTokens({ promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 50,
    promptTokensDetails: [{ modality: 'TEXT', tokenCount: 400 }, { modality: 'AUDIO', tokenCount: 600 }] }), { in: 400, audioIn: 600, out: 250 });
  assert.deepEqual(geminiTokens({ total_input_tokens: 10, total_output_tokens: 90 }), { in: 10, audioIn: 0, out: 90 });
  assert.equal(geminiTokens(null), null);
  assert.equal(geminiTier('gemini-3.8-flash'), 'flash');
  assert.equal(geminiTier('gemini-3.5-flash-lite'), 'flashLite');
  assert.equal(geminiTier('gemini-3.1-pro-preview'), 'pro');
  assert.equal(geminiTier('gemini-3.8-flash-tts'), 'tts');
});

test('Usage is recorded per company and month, and costs use the current prices', async () => {
  await recordUsage('TEAM-A', { feature: 'assistant-plan', workspace: 'hiring', gemini: { model: 'gemini-3.5-flash', in: 1_000_000, audioIn: 0, out: 100_000 } });
  await recordUsage('TEAM-A', { feature: 'assistant-plan', gemini: { model: 'gemini-3.5-flash', in: 1_000_000, audioIn: 0, out: 100_000 } });
  await recordUsage('TEAM-A', { feature: 'assistant-transcribe', openaiSeconds: 120 });
  await recordUsage('TEAM-A', { feature: 'full-jessica-tts', elevenChars: 2000 });
  const m = db.data.get('usage/TEAM-A/months/' + M);
  assert.equal(m.gemini.flash.in, 2_000_000);
  assert.equal(m.gemini.flash.calls, 2);
  assert.equal(m.features['assistant-plan'].calls, 2);
  assert.equal(m.openai.transcribeSeconds, 120);
  assert.equal(m.elevenlabs.chars, 2000);
  assert.deepEqual(db.data.get('usage/TEAM-A').workspaces, ['hiring']);
  const c = monthCost(m, mergeRates(null));
  // 2M in × $0.75 + 0.2M out × $3.75 = 1.50 + 0.75; 2 min × $0.003; 2k chars × $0.05/1k
  assert.equal(Math.round(c.gemini * 100), 225);
  assert.equal(Math.round(c.openai * 1000), 6);
  assert.equal(Math.round(c.elevenlabs * 100), 10);
  assert.equal(Math.round(monthCost(m, mergeRates({ gemini: { flash: { in: 1.5, audioIn: 3, out: 7.5 } } })).gemini * 100), 450);
  assert.equal(await recordUsage('bad/team', { feature: 'x' }), false, 'malformed team IDs are ignored');
});

test('Monthly limits: default, custom, none and paused', async () => {
  await recordUsage('TEAM-A', { feature: 'chat', gemini: { model: 'gemini-3.5-flash', in: 4_000_000, out: 0 } }); // $3.00
  await assertCanSpend('TEAM-A');                                        // no cap anywhere
  db.data.set('usageSettings/rates', { defaultCapUsd: 2 }); usage.clearRatesCache();
  await assert.rejects(assertCanSpend('TEAM-A'), e => e.status === 402 && e.code === 'usage_limit' && e.extra.capUsd === 2);
  db.data.set('usage/TEAM-A', { teamId: 'TEAM-A', limit: { capUsd: null } });
  await assertCanSpend('TEAM-A');                                        // "no limit" beats the default
  db.data.set('usage/TEAM-A', { teamId: 'TEAM-A', limit: { capUsd: 10 } });
  await assertCanSpend('TEAM-A');
  db.data.set('usage/TEAM-A', { teamId: 'TEAM-A', limit: { capUsd: 10, paused: true } });
  await assert.rejects(assertCanSpend('TEAM-A'), /paused/);
  setUsageDb(null);
  await assertCanSpend('TEAM-A');                                        // not configured: fail open
});

test('A request scope bills deep helpers to the signed-in company and checks the limit once', async () => {
  db.data.set('usage/TM1', { limit: { capUsd: 0 } });
  await runScoped({ workspace: 'training', feature: 'call-import-analyze' }, async () => {
    setScopeTeam('TM2', 'u2');
    await guardScope(); await guardScope();
    await recordScoped({ gemini: { model: 'gemini-3.8-flash', in: 10, out: 5 } });
  });
  assert.equal(db.data.get('usage/TM2/months/' + M).features['call-import-analyze'].calls, 1);
  await assert.rejects(runScoped({ feature: 'x' }, async () => { setScopeTeam('TM1', 'u1'); await guardScope(); }), /monthly AI limit/);
  assert.equal(await recordScoped({ elevenChars: 5 }), false, 'outside a scope nothing is billed');
});

test('Training call-import requests return 402 over the limit, and Gemini answers are billed', async () => {
  db.data.set('usage/TM9', { limit: { capUsd: 0 } });
  const blocked = handler(async () => { setScopeTeam('TM9', 'm'); await guardScope(); return { ok: true }; });
  const res = await blocked(new Request('https://x.test/api/call-import/analyze', { method: 'POST' }));
  assert.equal(res.status, 402);
  assert.equal((await res.json()).code, 'usage_limit');
  const billed = handler(async () => {
    setScopeTeam('TM8', 'm');
    const fake = new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 20, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 200 }] } }));
    return readCandidate(fake, 'gemini-3.8-flash');
  });
  const ok = await billed(new Request('https://x.test/api/call-import/transcribe', { method: 'POST' }));
  assert.equal(ok.status, 200);
  const m = db.data.get('usage/TM8/months/' + M);
  assert.deepEqual([m.gemini.flash.in, m.gemini.flash.audioIn, m.gemini.flash.out], [100, 200, 20]);
  assert.equal(m.features['call-import-transcribe'].calls, 1);
});

test('Hiring chat assistant is billed to the company and refuses over the limit', async () => {
  const require = createRequire(import.meta.url);
  const chat = require('../netlify/lib/legacy/chat.cjs');
  chat.setUsage(usage);
  const services = {
    auth: { verifyIdToken: async () => ({ uid: 'emp' }) },
    db: { collection: n => ({ doc: id => ({ get: async () => n === 'users' ? { exists: true, data: () => ({ role: 'agent', teamId: 'AFF', status: 'active' }) } : { exists: false } }) }) },
    fetchImpl: async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Answer' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 50 } }))
  };
  process.env.GEMINI_API_KEY = 'test-key'; process.env.CHAT_ALLOWED_TEAMS = '*';
  const ev = { httpMethod: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ prompt: 'hello' }) };
  const r1 = await chat._handle(ev, services);
  assert.equal(r1.statusCode, 200, r1.body);
  assert.equal(db.data.get('usage/AFF/months/' + M).gemini.flash.in, 500);
  db.data.set('usage/AFF', { limit: { paused: true } });
  const r2 = await chat._handle(ev, services);
  assert.equal(r2.statusCode, 402);
  chat.setUsage(null);
  delete process.env.CHAT_ALLOWED_TEAMS;
});

function seedPlatform() {
  db.data.set('teams/AFF', { name: 'AffordaCare', createdAt: 1700000000000 });
  db.data.set('teams/TC', { name: 'TrueCare' });
  db.data.set('users/m1', { teamId: 'AFF', role: 'employer', status: 'active' });
  db.data.set('users/e1', { teamId: 'AFF', role: 'agent', status: 'active' });
  db.data.set('users/e2', { teamId: 'AFF', role: 'agent', status: 'disabled' });
  db.data.set('users/e3', { teamId: 'TC', role: 'employee', status: 'active' });
}
const call = (body, token = 'owner') => adminUsage({ db, auth: fakeAuth({ owner: 'OWNER', other: 'X' }), token, body, owners: ['OWNER'] });

test('Owner dashboard: companies, user counts, cost per provider, training-only teams', async () => {
  seedPlatform();
  await recordUsage('AFF', { feature: 'assistant-plan', gemini: { model: 'gemini-3.5-flash', in: 1_000_000, out: 0 } });
  await recordUsage('TRAIN-ONLY', { feature: 'full-jessica-tts', workspace: 'training', elevenChars: 10000 });
  await assert.rejects(call({ op: 'overview' }, 'other'), e => e instanceof AdminError && e.status === 403);
  await assert.rejects(call({ op: 'overview' }, 'nope'), e => e.status === 401);
  const o = await call({ op: 'overview' });
  assert.equal(o.month, M);
  const aff = o.companies.find(c => c.teamId === 'AFF');
  assert.equal(aff.name, 'AffordaCare');
  assert.deepEqual([aff.managers, aff.employees], [1, 1]);
  assert.equal(aff.cost.gemini, 0.75);
  const train = o.companies.find(c => c.teamId === 'TRAIN-ONLY');
  assert.equal(train.onFile, false);
  assert.equal(train.cost.elevenlabs, 0.5);
  assert.equal(o.totals.total, 1.25);
  assert.equal(o.companies[0].teamId, 'AFF', 'sorted by cost');
  assert.ok('gemini' in o.keys && 'openai' in o.keys);
});

test('Owner can set limits and prices; prices recalculate cost', async () => {
  seedPlatform();
  await recordUsage('AFF', { feature: 'chat', gemini: { model: 'gemini-3.5-flash', in: 1_000_000, out: 0 } });
  let d = await call({ op: 'setLimit', teamId: 'AFF', mode: 'custom', capUsd: 5 });
  assert.deepEqual([d.limit.mode, d.limit.capUsd, d.limit.pct], ['custom', 5, 15]);
  d = await call({ op: 'setLimit', teamId: 'AFF', mode: 'none', paused: true });
  assert.deepEqual([d.limit.mode, d.limit.paused], ['none', true]);
  d = await call({ op: 'setLimit', teamId: 'AFF', mode: 'default' });
  assert.equal(d.limit.mode, 'default');
  assert.ok(!('capUsd' in db.data.get('usage/AFF').limit));
  await assert.rejects(call({ op: 'setLimit', teamId: 'AFF', mode: 'custom', capUsd: -1 }), e => e.status === 400);
  const r = mergeRates(null); r.gemini.flash.in = 3; r.defaultCapUsd = 2;
  await call({ op: 'setRates', rates: r });
  d = await call({ op: 'team', teamId: 'AFF' });
  assert.equal(d.months[0].cost.gemini, 3);
  assert.deepEqual([d.limit.capUsd, d.limit.pct], [2, 150]);
  await assert.rejects(call({ op: 'setRates', rates: { gemini: {} } }), e => e.status === 400);
});
