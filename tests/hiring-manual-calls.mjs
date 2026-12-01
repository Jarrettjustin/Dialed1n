import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { performCall, iceServers } from '../netlify/lib/hiring-calls.mjs';

function fixture() {
  const data = new Map();
  const profiles = { manager:'employer', second:'manager', hire:'agent', legacy:'employee', disabled:'agent', outside:'agent' };
  for (const [uid,role] of Object.entries(profiles)) {
    data.set('users/'+uid,{role,teamId:uid==='outside'?'B':'A',status:uid==='disabled'?'disabled':'active',name:uid});
  }
  // Serialize commits, stage writes and discard failed transactions like Firestore.
  let queue = Promise.resolve(), time=1000;
  const db = {collection: name=>({doc:id=>name+'/'+id}),runTransaction(fn){
    const result = queue.then(async()=>{
      const writes = new Map();
      const value = await fn({ get:async ref=>({data:()=>structuredClone(data.get(ref))}),
        set:(ref,v)=>writes.set(ref,structuredClone(v)),update:(ref,v)=>writes.set(ref,{...data.get(ref),...v}) });
      for(const [ref,row] of writes)data.set(ref,row);
      return value;
    });
    queue=result.catch(()=>{});return result;
  }};
  const devices=Object.fromEntries(Object.keys(profiles).map(k=>[k,randomUUID()]));
  const id=randomUUID(), sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
  return {id,data,devices,sdp,advance:ms=>{time+=ms;},call:(uid,op,fields={})=>performCall(db,uid,{device:devices[uid],id,op,...fields},()=>time)};
}

test('Only active managers can reserve a same-team employee. Both participants have one live slot.', async()=>{
  const f=fixture();
  for(const [who,target] of [['manager','outside'],['hire','legacy'],['manager','disabled'],['manager','second']])
    await assert.rejects(f.call(who,'prepare',{target}),{status:403});
  await assert.rejects(f.call('manager','prepare',{target:'manager'}),{status:400});
  const two=await Promise.allSettled([f.call('manager','prepare',{target:'legacy'}),f.call('second','prepare',{target:'legacy',id:randomUUID()})]);
  assert.equal(two.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(two.find(r=>r.status==='rejected').reason.status,409);
  await assert.rejects(f.call('manager','prepare',{target:'hire',id:randomUUID()}),{status:409});
});

test('Answer, device ownership and hang-up stay consistent across tabs and retries.', async()=>{
  const f=fixture();await f.call('manager','prepare',{target:'hire'});
  assert.equal((await f.call('manager','prepare',{target:'hire'})).state,'preparing');
  await f.call('manager','ring',{sdp:f.sdp});
  assert.equal((await f.call('hire','state')).offer,f.sdp);
  assert.equal(await f.call('outside','state'),null);
  await assert.rejects(f.call('manager','answer',{sdp:f.sdp}),{status:409});
  await f.call('hire','answer',{sdp:f.sdp});
  await assert.rejects(f.call('hire','answer',{device:randomUUID(),sdp:f.sdp}),{status:409});
  await assert.rejects(f.call('hire','end',{device:randomUUID()}),{status:409});
  assert.equal((await f.call('manager','state')).answer,f.sdp);
  assert.equal((await f.call('manager','state',{device:randomUUID()})).answer,undefined);
  await f.call('manager','end');
  assert.equal((await f.call('hire','end')).state,'ended');
  for(const uid of ['hire','manager']){
    const rec=f.data.get('hiringManualCallSlots/'+uid);assert.equal(rec.offer,undefined);assert.equal(rec.answer,undefined);
    assert.equal(typeof f.data.get('users/'+uid).d1CallWake,'string');
  }
});

test('Decline, unanswered rings, abandoned calls and team moves cannot trap a new call.',async()=>{
  const f=fixture();await f.call('manager','prepare',{target:'hire'});await f.call('manager','ring',{sdp:f.sdp});
  assert.equal((await f.call('hire','end',{reason:'declined'})).state,'declined');
  const next=randomUUID();await f.call('manager','prepare',{id:next,target:'hire'});await f.call('manager','ring',{id:next,sdp:f.sdp});
  f.advance(56000);assert.equal((await f.call('hire','state')).state,'missed');
  await assert.rejects(f.call('hire','answer',{id:next,sdp:f.sdp}),{status:409});
  const last=randomUUID();await f.call('manager','prepare',{id:last,target:'hire'});await f.call('manager','ring',{id:last,sdp:f.sdp});
  await f.call('hire','answer',{id:last,sdp:f.sdp});f.advance(106000);assert.equal((await f.call('manager','state')).state,'ended');
  await f.call('manager','prepare',{id:randomUUID(),target:'hire'});
  f.data.get('users/hire').teamId='B';assert.equal(await f.call('manager','state'),null);
});

test('Relay configuration keeps long-lived credentials on the server.', async()=>{
  assert.match((await iceServers({}))[0].urls,/^stun:/);
  const env={TWILIO_ACCOUNT_SID:'AC'+'2'.repeat(32),TWILIO_AUTH_TOKEN:'server-secret'};
  const servers=await iceServers(env,async(url,opts)=>{
    assert.match(url,/\/Tokens\.json$/);assert.match(opts.headers.Authorization,/^Basic /);
    return Response.json({ice_servers:[{url:'stun:example.test'},{urls:'turn:example.test',username:'short',credential:'lived'}]});
  });
  assert.equal(servers[1].username,'short');assert(!JSON.stringify(servers).includes('server-secret'));
  await assert.rejects(iceServers(env,async()=>new Response(null,{status:401})),{status:503});
});
