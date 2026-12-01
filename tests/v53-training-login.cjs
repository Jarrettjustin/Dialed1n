'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const fn = require('../netlify/lib/legacy/training-addon.cjs');
const team = '409D-37M-1W6A-A791';
const email = 'manager@example.test';
const req = {httpMethod:'POST', headers:{authorization:'Bearer hiring-token'}, body:'{}'};
function fixture({profile, trainingUser, hiringPatch={}, failToken=false, concurrent=false}={}) {
  let p = profile, u = trainingUser, writes=0, lookups=0;
  const hiring = {email:email.toUpperCase(), role:'employer', teamId:team, status:'active', trainingAddon:true, ...hiringPatch};
  const s = {
    hiringAuth:{verifyIdToken:async(token,revoked)=>{assert.equal(token,'hiring-token');assert.equal(revoked,true);return {uid:'h1',email};}},
    hiringDb:{collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>hiring})})})},
    trainingAuth:{getUserByEmail:async e=>{assert.equal(e,email);lookups++;if(u)return u;throw Object.assign(Error('missing'),{code:'auth/user-not-found'});},createUser:async x=>{u={uid:'t1',...x};if(concurrent)throw Object.assign(Error('race'),{code:'auth/email-already-exists'});return u;},createCustomToken:async uid=>{if(failToken)throw Object.assign(Error('permission'),{code:'auth/insufficient-permission'});return 'token:'+uid;}},
    trainingDb:{collection:()=>({doc:()=>({get:async()=>({exists:!!p,data:()=>p}),set:async x=>{writes++;p=x;},update:async x=>{writes++;p={...p,...x};}})})}
  };return {s,get p(){return p;},get writes(){return writes;},get lookups(){return lookups;}};
}
const call=async f=>{const r=await fn._handle(req,f.s);return {status:r.statusCode,...JSON.parse(r.body)};};
async function loginHarness(response) {
 const source=fs.readFileSync('training/login.html','utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import[\s\S]*?;\s*$/gm,'');
 const elements=new Map(), redirects=[];const element=id=>{if(!elements.has(id))elements.set(id,{style:{},classList:{remove(){},add(){}},firstChild:{},value:id==='email'?email:'test-password',checked:true,focus(){}});return elements.get(id);};
 const auth={currentUser:null};let signedCustom=0;
 const sandbox={console,FB:{},FIREBASE_CONFIG:{},initializeApp:()=>({}),getApps:()=>[],getApp:()=>({}),getAuth:()=>auth,getFirestore:()=>({}),onAuthStateChanged:()=>{},document:{getElementById:element},location:{replace:x=>redirects.push(x)},setPersistence:async()=>{},browserLocalPersistence:{},browserSessionPersistence:{},signOut:async()=>{auth.currentUser=null;},signInWithEmailAndPassword:async()=>{throw Error('no separate password');},signInWithCustomToken:async(a,t)=>{signedCustom++;assert.equal(t,'token:t1');return {user:{uid:'t1',email}};},getDoc:async()=>({exists:()=>true,data:()=>({role:'employer',teamId:team,status:'active'})}),doc:()=>({}),localStorage:{setItem(){}},fetch:async()=>({ok:!!response.token,status:response.token?200:503,json:async()=>response})};
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 vm.runInContext(`safeHiring = async () => ({ok:true, role:'employer', trainingAddon:true, teamId:'${team}'}); hiringCall = async () => ({ok:true,token:'hiring-token'});`,sandbox);
 await vm.runInContext('doSignIn()',sandbox);
 return {redirects,element,signedCustom};
}
(async()=>{
 let f=fixture();let r=await call(f);assert.equal(r.status,200);assert.equal(f.p.role,'employer');assert.equal(f.p.teamId,team);assert.equal(f.p.email,email);assert.equal((await call(f)).token,r.token);assert.equal(f.writes,1);
 f=fixture({concurrent:true});assert.equal((await call(f)).status,200);assert.equal(f.lookups,2);
 f=fixture({profile:{teamId:team.slice(0,-1),role:'employer'},trainingUser:{uid:'t1'}});assert.equal((await call(f)).code,'othercompany');assert.equal(f.writes,0);
 f=fixture({profile:{teamId:team,role:'employee',name:'Existing'},trainingUser:{uid:'t1'}});assert.equal((await call(f)).status,200);assert.equal(f.p.role,'employer');assert.equal(f.p.name,'Existing');
 f=fixture({profile:{teamId:team,status:'disabled'},trainingUser:{uid:'t1'}});assert.equal((await call(f)).code,'disabled');assert.equal(f.writes,0);
 f=fixture({trainingUser:{uid:'t1',disabled:true}});assert.equal((await call(f)).code,'disabled');assert.equal(f.writes,0);
 assert.equal((await call(fixture({hiringPatch:{trainingAddon:false}}))).code,'no-addon');
 assert.equal((await call(fixture({hiringPatch:{email:'different@example.test'}}))).code,'email-mismatch');
 assert.equal((await call(fixture({failToken:true}))).code,'training-token');
 let h=await loginHarness({token:'token:t1'});assert.deepEqual(h.redirects,['manager.html']);assert.equal(h.signedCustom,1);
 h=await loginHarness({error:'Training service account is missing in Netlify (TRAINING_FIREBASE_SERVICE_ACCOUNT).'});assert.deepEqual(h.redirects,[]);assert.match(h.element('msg').textContent,/includes Training.*TRAINING_FIREBASE_SERVICE_ACCOUNT/);assert.equal(h.element('hiringFallback').hidden,false);
 console.log('v53: manager add-on, existing account, race, disabled account, exact team isolation, token failure, login success and visible configuration failure passed');
})().catch(e=>{console.error(e);process.exit(1);});
