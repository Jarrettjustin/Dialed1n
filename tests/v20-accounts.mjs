import assert from 'node:assert/strict';
import handler from '../netlify/functions/training-account-create.mjs';
import {accountInput} from '../netlify/lib/training-accounts.mjs';
import {firebaseFixture} from './account-fixture.mjs';
const f=firebaseFixture(),originalFetch=global.fetch,originalWarn=console.warn,logs=[];
global.fetch=f.fetch;console.warn=(...args)=>logs.push(args.join(' '));
const secret='Demo-only-Password-913!';
const good={firstName:' Ada ',lastName:'Lovelace',email:'ADA@TEST.EXAMPLE',password:secret,role:'employee'};
const req=(data,auth=true)=>new Request('https://test.local/api/training/accounts',{method:'POST',headers:{...(auth?{authorization:'Bearer '+f.token}:{}),'content-type':'application/json'},body:JSON.stringify(data)});
let checks=0;
async function call(data=good,status=200,auth=true){const r=await handler(req(data,auth));assert.equal(r.status,status);assert.equal(r.headers.get('cache-control'),'no-store');checks++;return r.json();}
try{
 let out=await call();assert.equal(out.user.name,'Ada Lovelace');assert.equal(out.user.role,'employee');assert.equal(out.user.email,'ada@test.example');
 assert.ok(!JSON.stringify(out).includes(secret));
 const uid=out.user.uid;assert.equal(f.state.users[uid].teamId,'A');assert.equal(f.state.users[uid].createdBy,'manager');assert.ok(!('password'in f.state.users[uid]));
 assert.equal(f.state.identities[uid].password,secret,'chosen password sent faithfully to Firebase Auth');
 out=await call({...good,email:'manager2@test.example',role:'manager',teamId:'B',uid:'takeover'});
 assert.equal(out.user.role,'employer');assert.equal(f.state.users[out.user.uid].teamId,'A');assert.notEqual(out.user.uid,'takeover');
 const writes=f.state.calls.filter(x=>x.method==='POST'&&x.url.includes('firestore')).length;
 await call(good,409);assert.equal(f.state.calls.filter(x=>x.method==='POST'&&x.url.includes('firestore')).length,writes,'duplicate does not edit existing profile/password');
 f.reset();await call(good,401,false);assert.equal(f.state.n,0);
 f.state.users.manager.role='employee';await call(good,403);assert.equal(f.state.n,0);
 f.state.users.manager.role='employer';f.state.users.manager.status='disabled';await call(good,403);assert.equal(f.state.n,0);
 f.reset();
 for(const patch of [{firstName:''},{lastName:''},{email:'bad'},{password:'short'},{role:'admin'},{role:'provider'},{role:'employer'}])await call({...good,...patch},400);
 assert.equal(f.state.n,0);
 f.state.preflightStatus=403;out=await call(good,403);assert.equal(out.code,'account_rules');assert.equal(f.state.n,0);
 f.reset();f.state.signupError='WEAK_PASSWORD : does not meet policy';out=await call(good,400);assert.equal(out.code,'account_password');
 f.reset();f.state.profileStatus=403;out=await call(good,403);assert.equal(out.code,'account_rules');assert.equal(Object.keys(f.state.identities).length,0,'rejected profile rolls back Auth');
 const cleanup=f.state.calls.find(x=>x.url.includes(':delete'));assert.ok(cleanup.body.idToken.startsWith('new-token-'));assert.notEqual(cleanup.body.idToken,f.token);
 f.reset();f.state.profileStatus=403;f.state.rollbackStatus=503;out=await call(good,503);assert.equal(out.code,'account_partial');assert.equal(Object.keys(f.state.identities).length,1);
 f.reset();f.state.profileMode='lost-committed';out=await call();assert.ok(out.user.uid);assert.ok(!f.state.calls.some(x=>x.url.includes(':delete')),'confirmed committed profile retains Auth');
 f.reset();f.state.profileMode='lost-missing';out=await call(good,502);assert.equal(out.code,'account_profile');assert.equal(Object.keys(f.state.identities).length,0);
 f.reset();f.state.profileMode='ambiguous';out=await call(good,503);assert.equal(out.code,'account_partial');assert.ok(!f.state.calls.some(x=>x.url.includes(':delete')),'uncertain profile must not delete Auth');
 f.reset();f.state.signupNetwork=true;out=await call(good,503);assert.equal(out.code,'account_uncertain');
 assert.ok(!logs.join('\n').includes(secret),'no passwords in server logs');
 assert.equal(accountInput({...good,password:'  six spaces safe  '}).password,'  six spaces safe  ','password whitespace preserved');
 console.log(checks+' v20 account endpoint cases passed: actual signed-token validation and function, simulated Firebase HTTP; roles, team binding, duplicates, rollback/reconciliation and password privacy.');
}finally{global.fetch=originalFetch;console.warn=originalWarn;}
