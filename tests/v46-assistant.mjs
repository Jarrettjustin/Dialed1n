/* v46: DirectMe AI assistant backend. Run: node --test tests/v46-assistant.mjs */
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { fakeDb, fakeAuth, FieldValue } from './fake-firestore.mjs';
import { setUsageDb, monthKey } from '../netlify/lib/usage.mjs';
import { employeeNumber, caller, roster, resolveActions, plan, sendMessage, transcribe, parsePlanJson, systemPrompt } from '../netlify/lib/assistant.mjs';

let db;
const TEAM = '6FC3-C6E3-430C-3FEF';
beforeEach(() => {
  db = fakeDb({
    'teams/6FC3-C6E3-430C-3FEF': { name: 'TrueCare' },
    'users/mgr': { teamId: TEAM, role: 'employer', status: 'active', name: 'Justin Jarrett' },
    'users/a1': { teamId: TEAM, role: 'agent', status: 'active', name: 'Aaron Johnson', phone: '(555) 221-1024', email: 'a@x.com' },
    'users/a2': { teamId: TEAM, role: 'agent', status: 'active', name: 'Amanda Lewis', phone: '555-000-2213' },
    'users/a3': { teamId: TEAM, role: 'employee', status: 'active', name: 'Justen Moore', employeeId: '223613' },
    'users/a4': { teamId: TEAM, role: 'agent', status: 'disabled', name: 'Gone Person', phone: '5552222200' },
    'users/x1': { teamId: 'OTHER-TEAM', role: 'agent', status: 'active', name: 'Outside Olivia', phone: '5552222299' }
  });
  setUsageDb(db);
  process.env.GEMINI_API_KEY = 'k';
});
const me = { uid: 'mgr', teamId: TEAM, name: 'Justin Jarrett' };

test('Employee numbers: last four of the phone today, a stored six-digit ID when present', () => {
  assert.equal(employeeNumber({ phone: '(555) 221-1024' }), '1024');
  assert.equal(employeeNumber({ phone: '12', id: 'abc987654' }), '7654');
  assert.equal(employeeNumber({ phone: '5551231024', employeeId: '22-1024' }), '221024');
});

test('Only active managers may use the assistant, and the roster is their own active team', async () => {
  const auth = fakeAuth({ m: 'mgr', e: 'a1' });
  assert.equal((await caller(db, auth, 'm')).teamId, TEAM);
  await assert.rejects(caller(db, auth, 'e'), e => e.status === 403);
  await assert.rejects(caller(db, auth, 'zzz'), e => e.status === 401);
  const people = await roster(db, TEAM);
  assert.deepEqual(people.map(p => p.name + ' ' + p.num), ['Aaron Johnson 1024', 'Amanda Lewis 2213', 'Justen Moore 223613']);
  assert.match(systemPrompt('TrueCare', people), /#3 Justen Moore — ID 223613/);
});

test('AI output is resolved on the server: groups by ID prefix, everyone, people, calls; nothing invented', async () => {
  const people = await roster(db, TEAM);
  const out = resolveActions({ reply: 'Ready.', actions: [
    { type: 'message', idPrefix: '22', title: 'Group 22', message: 'Training starts at 9.' },
    { type: 'message', everyone: true, message: 'Welcome!' },
    { type: 'message', people: [1, 99], message: 'Upload your license.' },
    { type: 'call', people: [2] },
    { type: 'message', idPrefix: '77', message: 'Nobody' },
    { type: 'call', people: [42] },
    { type: 'message', people: [1], message: 'beyond the six-action cap' },
    { type: 'delete_everything' }
  ] }, people);
  assert.equal(out.actions.length, 4);
  assert.deepEqual(out.actions[0].recipients.map(p => p.name), ['Amanda Lewis', 'Justen Moore']);   // 2213 and 223613
  assert.equal(out.actions[0].group, 'IDs starting with 22');
  assert.equal(out.actions[1].recipients.length, 3);
  assert.deepEqual(out.actions[2].recipients.map(p => p.name), ['Aaron Johnson']);
  assert.equal(out.actions[2].title, 'DirectMe');
  assert.deepEqual(out.actions[3], { type: 'call', person: people[1] });
  assert.match(out.reply, /No one on your team has an ID starting with 77/);
  assert.deepEqual(parsePlanJson('```json\n{"reply":"x","actions":[]}\n```'), { reply: 'x', actions: [] });
});

test('plan() sends the roster to Gemini, bills the tokens and returns confirmable actions', async () => {
  let sent;
  const fetcher = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Message for group 22 is ready.', actions: [{ type: 'message', idPrefix: '22', title: 'Reminder', message: 'Please finish your documents today.' }] }) }] } }],
      usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 60 } }));
  };
  const out = await plan({ db, me, text: 'text the new hires whose ID starts with 22 to finish their documents today', history: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Hello' }], fetcher });
  assert.match(sent.url, /:generateContent$/);
  assert.match(sent.body.systemInstruction.parts[0].text, /Amanda Lewis — ID 2213/);
  assert.equal(sent.body.contents.length, 3);
  assert.equal(sent.body.contents[1].role, 'model');
  assert.equal(out.actions[0].recipients.length, 2);
  const m = db.data.get('usage/' + TEAM + '/months/' + monthKey());
  assert.equal(m.features['assistant-plan'].calls, 1);
  assert.equal(m.gemini.flash.in, 900);
});

test('plan() retries without the JSON schema option if a model rejects it', async () => {
  let n = 0;
  const fetcher = async (url, init) => {
    n++;
    if (JSON.parse(init.body).generationConfig.responseJsonSchema) return new Response('{}', { status: 400 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reply":"Who is Bob?","actions":[]}' }] } }] }));
  };
  const out = await plan({ db, me, text: 'text bob', fetcher });
  assert.equal(n, 2);
  assert.equal(out.reply, 'Who is Bob?');
  assert.deepEqual(out.actions, []);
});

test('send writes DirectMe messages only to active employees on the manager’s team', async () => {
  const out = await sendMessage({ db, me, title: 'Reminder', body: 'Finish your docs', recipientIds: ['a1', 'a2', 'a4', 'x1', 'mgr', 'a1', '../evil'], serverTimestamp: () => FieldValue.serverTimestamp(), now: () => 5 });
  assert.deepEqual([out.sent, out.skipped], [2, 3]);
  const notes = [...db.data.entries()].filter(([k]) => k.startsWith('notifications/')).map(([, v]) => v);
  assert.deepEqual(notes.map(n => n.agentId).sort(), ['a1', 'a2']);
  const n = notes.find(x => x.agentId === 'a1');
  assert.deepEqual({ teamId: n.teamId, createdBy: n.createdBy, batchId: n.batchId, title: n.title, body: n.body, status: n.status, agentEmail: n.agentEmail, agentName: n.agentName, source: n.source, priority: n.priority },
    { teamId: TEAM, createdBy: 'mgr', batchId: 'mgr-5', title: 'Reminder', body: 'Finish your docs', status: 'pending', agentEmail: 'a@x.com', agentName: 'Aaron Johnson', source: 'ai-assistant', priority: 'normal' });
  await assert.rejects(sendMessage({ db, me, body: 'x', recipientIds: ['x1'], serverTimestamp: () => 0 }), e => e.status === 403);
  await assert.rejects(sendMessage({ db, me, body: '', recipientIds: ['a1'], serverTimestamp: () => 0 }), e => e.status === 400);
});

test('Voice-to-text uses OpenAI when its key is set and bills the minutes', async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  let got;
  const fetcher = async (url, init) => { got = { url, model: init.body.get('model'), file: init.body.get('file') }; return Response.json({ text: 'Call Amanda', usage: { type: 'duration', seconds: 4 } }); };
  const out = await transcribe({ me, audioBase64: Buffer.alloc(4000, 1).toString('base64'), mimeType: 'audio/webm;codecs=opus', seconds: 3, fetcher });
  assert.equal(out.text, 'Call Amanda');
  assert.equal(got.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(got.model, 'gpt-4o-mini-transcribe');
  assert.equal(got.file.name, 'request.webm');
  assert.equal(db.data.get('usage/' + TEAM + '/months/' + monthKey()).openai.transcribeSeconds, 4);
  await assert.rejects(transcribe({ me, audioBase64: 'AAAA', mimeType: 'video/mp4', fetcher }), e => e.status === 415);
  delete process.env.OPENAI_API_KEY;
});
