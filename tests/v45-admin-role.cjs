'use strict';
const assert = require('node:assert/strict');
const { _handle, _canonical, _permitted, _syncTraining } = require('../netlify/lib/legacy/admin-update-role.cjs');
const owner = 'EQI1dWuLdoRsG4XUdLS9xHrM5wh1';
const records = new Map([
  ['u-employee',{ email:'employee@example.test', role:'agent', teamId:'TEAM-1', trainingAddon:true, displayName:'Test Person', status:'active'}],
  ['u-manager',{ email:'manager@example.test', role:'employer', teamId:'TEAM-1', trainingAddon:false, status:'active'}],
  ['u-admin',{ email:'admin@example.test', role:'admin', teamId:'TEAM-1'}],
  ['u-no-team',{ email:'unknown@example.test', role:'agent', teamId:''}]
]);
const writes=[];
const mkRef = (id) => ({
  get:async()=>({exists:records.has(id),data:()=>records.get(id)}),
  update:async(up)=>{writes.push({id,up});Object.assign(records.get(id),up);}
});
const services={
 auth:{verifyIdToken:async(tok)=>({uid:tok})},
 admin:{firestore:{FieldValue:{serverTimestamp:()=> 'TIMESTAMP'}}},
 db:{collection:(s)=>({doc:mkRef}),runTransaction:async(fn)=>fn({get:async(ref)=>ref.get(),update:(ref,up)=>ref.update(up)})},
 trainingAuth:{getUserByEmail:async(email)=>({uid:'training-'+email})},
 trainingDb:{collection:()=>({doc:uid=>({get:async()=>({exists:true,data:()=>({role:'employee',teamId:'TEAM-1',name:'Test Person'})}),update:async(up)=>{writes.push({id:uid,up})}})})}
};
const ev=(uid,role,opts={})=>({httpMethod:opts.method||'POST',headers:{authorization:'Bearer '+(opts.who||owner)},body:JSON.stringify({uid,role})});
const run=async(e)=>{const r=await _handle(e,services);return {...r,json:JSON.parse(r.body)}};
(async()=>{
 assert.equal(_canonical('agent'),'employee');
 assert.equal(_canonical('employer'),'manager');
 assert.equal(_permitted('someone','u-employee',records.get('u-employee'),'manager').status,403);
 let r=await run(ev('u-employee','manager',{who:'other'}));assert.equal(r.statusCode,403);
 r=await run(ev('u-admin','employee'));assert.equal(r.statusCode,403);
 r=await run(ev(owner,'employee'));assert.equal(r.statusCode,403);
 r=await run(ev('u-no-team','manager'));assert.equal(r.statusCode,409);
 r=await run(ev('u-employee','admin'));assert.equal(r.statusCode,400);
 r=await run(ev('u-employee','manager'));
 assert.equal(r.statusCode,200);assert.equal(records.get('u-employee').role,'employer');
 assert.equal(r.json.trainingSync,'synced');
 assert.equal(records.get('u-employee').teamId,'TEAM-1');
 assert.equal(records.get('u-employee').displayName,'Test Person');
 assert.ok(writes.find(w=>w.id==='training-employee@example.test' && w.up.role==='employer'));
 r=await run(ev('u-manager','employee'));
 assert.equal(r.statusCode,200);assert.equal(records.get('u-manager').role,'agent');
 assert.equal(records.get('u-manager').email,'manager@example.test');
 assert.equal(r.json.trainingSync,'not-linked');
 console.log('v45 admin role: authorization, manager promotion, employee demotion, role mapping, training sync and record-preservation checks passed');
})().catch(e=>{console.error(e);process.exit(1)});
