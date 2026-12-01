'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const fn = require('../netlify/lib/legacy/training-addon.cjs');
const team = 'TEST-TEAM';
const email = 'member@example.test';
const sandboxNav = {window:{}};
vm.runInNewContext(fs.readFileSync('portal/d1-nav.js','utf8'),sandboxNav);
const NAV = sandboxNav.window.D1Nav;
function groups(html) {return [...html.matchAll(/data-group="(training|hiring)"/g)].map(m=>m[1]).sort();}
const loginSource = fs.readFileSync('training/login.html','utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import[\s\S]*?;\s*$/gm,'');
async function login(role, onboarding, training, {existingTraining=false,next='',restore=false}={}) {
  const elements=new Map(), redirects=[];
  const element=id=>{if(!elements.has(id))elements.set(id,{style:{},classList:{remove(){},add(){}},firstChild:{},value:id==='email'?email:'test-password',checked:true,focus(){}});return elements.get(id);};
  const user={uid:'t1',email}, auth={currentUser:restore?user:null};let custom=0, boot;
  const ctx={console,FB:{},FIREBASE_CONFIG:{},initializeApp:()=>({}),getApps:()=>[],getApp:()=>({}),getAuth:()=>auth,getFirestore:()=>({}),onAuthStateChanged:(_,f)=>{boot=f},document:{getElementById:element},location:{search:next?'?next='+encodeURIComponent(next):'',replace:x=>redirects.push(x)},URLSearchParams,setPersistence:async()=>{},browserLocalPersistence:{},browserSessionPersistence:{},signOut:async()=>{auth.currentUser=null;},signInWithEmailAndPassword:async()=>{if(!existingTraining)throw Error('no separate password');auth.currentUser=user;return {user};},signInWithCustomToken:async()=>{custom++;auth.currentUser=user;return {user};},getDoc:async()=>({exists:()=>true,data:()=>({role:role==='employee'?'employee':'employer',teamId:team,status:'active'})}),doc:()=>({}),localStorage:{setItem(){}},fetch:async()=>({ok:true,status:200,json:async()=>({token:'token:t1'})})};
  vm.createContext(ctx);vm.runInContext(loginSource,ctx);
  ctx.testHiring={ok:true,role,teamId:team,email,trainingAddon:training,onboardingAddon:onboarding};
  vm.runInContext('safeHiring = async () => testHiring; hiringCall = async () => ({ok:true,token:"hiring-token"});',ctx);
  if(restore) await boot(user); else await vm.runInContext('doSignIn()',ctx);
  return {redirects,custom};
}
async function serverPolicy(teamDoc, {disabled=false,wrongToken=false}={}){
  const s={trainingAuth:{verifyIdToken:async(t,revoke)=>{assert.equal(revoke,true);if(wrongToken)throw Error('bad token');return {uid:'t1'};}},trainingDb:{collection:()=>({doc:id=>({get:async()=>({exists:true,data:()=>({teamId:team,status:disabled?'disabled':'active'})})})})},hiringDb:{collection:()=>({doc:id=>({get:async()=>{assert.equal(id,team);return {exists:!!teamDoc,data:()=>teamDoc};}})})}};
  const r=await fn._handle({httpMethod:'POST',headers:{authorization:'Bearer training-token'},body:JSON.stringify({op:'training-policy',teamId:'IGNORED'})},s);
  return {status:r.statusCode,...JSON.parse(r.body)};
}
(async()=>{
 for(const role of ['manager','employee']){
  for(const [onboarding,training] of [[true,true],[true,false],[false,true],[false,false]]){
   for(const current of ['hiring','training']) {
    const html=NAV.html({role,current,onboarding,training});
    assert.deepEqual(groups(html),[...(onboarding?['hiring']:[]),...(training?['training']:[])].sort());
    if(onboarding)assert.match(html,/class="d1g-label">Onboarding</);
   }
  }
  const hrole=role==='manager'?'employer':'employee';
  const trainPage=role==='manager'?'manager.html':'index.html';
  const onboardPage=role==='manager'?'/hiring/employer/':'/hiring/employee/#step-1';
  assert.deepEqual((await login(hrole,false,true)).redirects,[trainPage]);
  assert.deepEqual((await login(hrole,false,true,{next:onboardPage})).redirects,[trainPage]);
  assert.deepEqual((await login(hrole,false,true,{restore:true})).redirects,[trainPage]);
  assert.deepEqual((await login(hrole,true,false,{existingTraining:true})).redirects,[onboardPage]);
  assert.deepEqual((await login(hrole,true,true)).redirects,[role==='manager'?trainPage:onboardPage]);
  assert.deepEqual((await login(hrole,true,false)).redirects,[onboardPage]);
 }
 for(const [onboarding,training] of [[true,true],[true,false],[false,true],[false,false]]){
  const r=await serverPolicy({onboardingAddon:onboarding,trainingAddon:training});
  assert.deepEqual(r,{status:200,ok:true,onboarding,training});
 }
 assert.deepEqual(await serverPolicy({trainingAddon:true}),{status:200,ok:true,onboarding:true,training:true});
 assert.deepEqual(await serverPolicy(null),{status:200,ok:true,onboarding:false,training:true});
 assert.equal((await serverPolicy({}, {disabled:true})).status,403);
 assert.equal((await serverPolicy({}, {wrongToken:true})).status,401);
 const admin=fs.readFileSync('hiring/index.html','utf8');
 assert.ok(admin.indexOf('id="bOnboarding"')<admin.indexOf('id="bTraining"'));
 assert.match(admin,/onboardingAddon: \$\("bOnboarding"\)\.checked/);
 assert.match(admin,/\$\("bOnboarding"\)\.checked = t \? teamHasOnboarding\(t\) : false/);
 assert.match(admin,/t\.onboardingAddon !== false/);
 for(const role of ['employee','employer']) assert.match(fs.readFileSync(`hiring/${role}/index.html`,'utf8'),/if \(!onboardingAddon\) \{\s*if \(trainingAddon\) location\.replace/);
 console.log('v60: workspace menu matrix, employee/manager login and deep links, existing sessions, legacy defaults, authenticated cross-project policy, admin persistence and portal gates passed');
})().catch(e=>{console.error(e);process.exit(1)});
