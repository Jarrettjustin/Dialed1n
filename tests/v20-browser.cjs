/* Actual manager + Store + account endpoint + unchanged login routing.
   Firebase Auth/Firestore HTTP and the browser SDK transport are simulated. */
const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..');
function browserSdk(token,login){
 const stored=JSON.parse(sessionStorage.getItem('test-login')||'null');
 const identity=stored||(login?null:{uid:'manager',email:'manager@test.example'});
 const auth={currentUser:identity&&{...identity,getIdToken:async()=>token}};
 const api={FB:{},initializeApp:()=>({}),getApps:()=>[],getApp:()=>({}),getAuth:()=>auth,
  onAuthStateChanged:(a,cb)=>{Promise.resolve().then(()=>cb(a.currentUser));return ()=>{}},
  signOut:async()=>{auth.currentUser=null;sessionStorage.removeItem('test-login')},
  setPersistence:async()=>{},browserLocalPersistence:{},browserSessionPersistence:{},
  signInWithEmailAndPassword:async(a,email,password)=>{
   const r=await fetch('/test/signin',{method:'POST',body:JSON.stringify({email,password})});if(!r.ok)throw new Error('invalid login');
   const user=await r.json();a.currentUser={...user,getIdToken:async()=>token};sessionStorage.setItem('test-login',JSON.stringify(user));return {user:a.currentUser};
  },signInWithPopup:async()=>{throw new Error('not used')},GoogleAuthProvider:class{},sendPasswordResetEmail:async()=>{},
  getFirestore:()=>({}),getStorage:()=>({}),collection:(db,name)=>({name}),doc:(db,name,id)=>({name,id}),
  getDoc:async ref=>{const r=await fetch('/test/profile/'+ref.id);const data=await r.json();return {exists:()=>r.ok,data:()=>data}},
  where:(field,op,value)=>({field,value}),query:(...items)=>items,
  getDocs:async q=>{
   let values=[];
   if(q[0].name==='users')values=await (await fetch('/test/roster')).json();
   if(q[0].name==='trainingScenarios')values=[{id:'exercise',title:'Published exercise',status:'published',steps:[],updatedAtMs:1}];
   if(q[0].name==='trainingSubmissions')values=[{id:'historic',uid:'historic',name:'Earlier Hire',email:'earlier@test.example',scenarioId:'exercise',submittedAtMs:Date.now(),reviewed:false}];
   return {forEach:cb=>values.forEach(x=>cb({id:x.uid||x.id,data:()=>x}))};
  },serverTimestamp:()=>0,deleteField:()=>null,setDoc:async()=>{},updateDoc:async()=>{},deleteDoc:async()=>{},sRef:()=>({}),uploadBytes:async()=>{},getDownloadURL:async()=>'',deleteObject:async()=>{}
 };
 return api;
}
(async()=>{
 const {firebaseFixture}=await import('./account-fixture.mjs');
 const {default:handler}=await import('../netlify/functions/training-account-create.mjs');
 const fixture=firebaseFixture(),originalFetch=global.fetch;global.fetch=fixture.fetch;
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'[]')}:{})});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1050}}),errors=[];
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  function prelude(login){return 'const __sdk=('+browserSdk.toString()+')('+JSON.stringify(fixture.token)+','+login+');\n'+Object.keys(browserSdkKeys).map(k=>'const '+k+'=__sdk.'+k+';').join('\n');}
  // The browser SDK's exported names are fixed and do not depend on secrets.
  const browserSdkKeys={FB:1,initializeApp:1,getApps:1,getApp:1,getAuth:1,onAuthStateChanged:1,signOut:1,setPersistence:1,browserLocalPersistence:1,browserSessionPersistence:1,signInWithEmailAndPassword:1,signInWithPopup:1,GoogleAuthProvider:1,sendPasswordResetEmail:1,getFirestore:1,getStorage:1,collection:1,doc:1,getDoc:1,where:1,query:1,getDocs:1,serverTimestamp:1,deleteField:1,setDoc:1,updateDoc:1,deleteDoc:1,sRef:1,uploadBytes:1,getDownloadURL:1,deleteObject:1};
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.hostname!=='test.local')return route.abort();
   if(p==='/api/training/accounts'){
    const r=await handler(new Request(url,{method:'POST',headers:req.headers(),body:req.postData()}));
    return route.fulfill({status:r.status,contentType:'application/json',body:await r.text()});
   }
   if(p==='/test/roster')return route.fulfill({contentType:'application/json',body:JSON.stringify(Object.entries(fixture.state.users).map(([uid,p])=>({...p,uid})))});
   if(p.startsWith('/test/profile/')){
    const user=fixture.state.users[p.split('/').at(-1)];return route.fulfill({status:user?200:404,contentType:'application/json',body:JSON.stringify(user||{})});
   }
   if(p==='/test/signin'){
    const input=JSON.parse(req.postData());const row=Object.entries(fixture.state.identities).find(([uid,p])=>p.email===input.email&&p.password===input.password);
    return route.fulfill({status:row?200:400,contentType:'application/json',body:JSON.stringify(row?{uid:row[0],email:row[1].email}:{})});
   }
   const file=path.join(root,p);if(!file.startsWith(root+'/')||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   let source=fs.readFileSync(file,'utf8');
   if(p==='/training/store.js')source=prelude(false)+'\n'+source.replace(/^import[\s\S]*?;\s*$/gm,'');
   if(p==='/training/login.html')source=source.replace(/^import[\s\S]*?;\s*$/gm,'').replace('<script type="module">','<script type="module">\n'+prelude(true));
   return route.fulfill({contentType:p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':'application/javascript',body:source});
  });
  const page=await context.newPage();await page.goto('http://test.local/training/manager.html');await page.locator('.rail').waitFor();
  await page.locator('[data-tab="hires"]').click();await page.locator('#accounts-roster').getByText('Test Manager',{exact:true}).waitFor();
  assert.ok((await page.locator('#accounts-roster').innerText()).includes('Earlier Hire'),'historic progress retained');
  assert.equal(await page.locator('#account-role').inputValue(),'employee');
  await page.locator('#account-create').click();assert.equal(fixture.state.n,0,'empty form cannot provision');
  const secret='Demo-only-Password-913!';
  async function fill(first,last,email,role){
   await page.locator('#account-first').fill(first);await page.locator('#account-last').fill(last);await page.locator('#account-email').fill(email);await page.locator('#account-password').fill(secret);await page.locator('#account-role').selectOption(role);
  }
  for(const [first,last,email,role,target] of [['Alex','Employee','alex@test.example','employee','index.html'],['Jordan','Manager','jordan@test.example','manager','manager.html']]){
   await fill(first,last,email,role);
   await page.locator('#account-show').click();assert.equal(await page.locator('#account-password').getAttribute('type'),'text');
   const before=fixture.state.n;
   await page.evaluate(()=>{document.querySelector('#account-form').requestSubmit();document.querySelector('#account-form').requestSubmit()});
   await page.locator('#account-result.success').waitFor();assert.equal(fixture.state.n,before+1,'duplicate submits create only one account');
   assert.equal(await page.locator('#account-password').inputValue(),'');
   assert.equal(await page.locator('#account-password').getAttribute('type'),'password');
   assert.ok(!(await page.locator('#account-result').innerText()).includes(secret));
   await page.locator('#accounts-roster').getByText(first+' '+last,{exact:true}).waitFor();
   const uid=Object.keys(fixture.state.identities).find(k=>fixture.state.identities[k].email===email);
   assert.equal(fixture.state.users[uid].role,role==='manager'?'employer':'employee');
   assert.equal(await page.evaluate(()=>Store.me().uid),'manager','creator stays signed in');
   const login=await context.newPage();await login.goto('http://test.local/training/login.html');await login.locator('#email').waitFor({state:'visible'});
   await login.locator('#email').fill(email);await login.locator('#pw').fill(secret);await login.locator('#signin').click();
   await login.waitForURL('**/training/'+target);await login.waitForFunction(()=>window.Store&&Store.me());
   assert.equal(await login.evaluate(()=>Store.me().uid),uid);await login.close();
  }
  await fill('Alex','Employee','alex@test.example','employee');await page.locator('#account-create').click();await page.locator('#account-result.error').waitFor();
  assert.ok((await page.locator('#account-result').innerText()).includes('already has an account'));assert.equal(await page.locator('#account-password').inputValue(),'');
  fixture.state.preflightStatus=403;const count=fixture.state.n;
  await fill('Blocked','Setup','blocked@test.example','employee');await page.locator('#account-create').click();
  await page.waitForFunction(()=>document.querySelector('#account-result').textContent.includes('firestore.rules'));
  assert.equal(fixture.state.n,count,'old rules cannot leave a new Auth account');fixture.state.preflightStatus=404;
  await page.locator('#accounts-refresh').click();await page.locator('#accounts-roster').getByText('Alex Employee',{exact:true}).waitFor();
  assert.ok(!await page.evaluate(s=>JSON.stringify({...localStorage,...sessionStorage}).includes(s),secret));
  await page.locator('#account-password').fill('');
  await page.screenshot({path:'/tmp/directme-v20-accounts-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile page stays within viewport');
  await page.screenshot({path:'/tmp/directme-v20-accounts-mobile.png',fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('v20 Chromium passed: actual form, Store, authenticated function and unchanged login routes; employee/manager creation and sign-in, session retention, roster/progress, duplicates, rules errors, password clearing, mobile layout. Firebase simulated.');
 }finally{global.fetch=originalFetch;await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
