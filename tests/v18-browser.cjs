const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {sdk,source}=require('./v18-save.cjs');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'[]')}:{})});
 try {
  const page=await browser.newPage(),errors=[],dialogs=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{dialogs.push(d.message());d.accept()});
  await page.route('**/*',route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.hostname!=='test.local')return route.abort();
   if(p==='/training/store.js')return route.fulfill({contentType:'application/javascript',body:
    `const {state,api}=(${sdk.toString()})();window.testDb=state;\n`+
    Object.keys(sdk().api).map(k=>`const ${k}=api.${k};`).join('\n')+'\n'+source});
   const file=path.join(root,p);
   if(!file.startsWith(root+'/')||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({contentType:p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':'application/javascript',body:fs.readFileSync(file)});
  });
  await page.goto('http://test.local/training/manager.html');await page.locator('.rail').waitFor();
  async function editor(){await page.evaluate(()=>{newScenario();ed.title='Test call';ed.openingScript='Hello';ed.steps[0].caption='Yes';ed.steps[0].script='Thanks';ed.steps[0].audioPath='training/A/clip.wav';edNew=['training/A/clip.wav'];render()});}
  await editor();await page.locator('#draft').click();await page.waitForFunction(()=>!ed);
  assert.equal(await page.evaluate(()=>testDb.reads.length),0);
  const id=await page.evaluate(()=>Object.keys(testDb.docs)[0]);
  await editor();await page.locator('#publish').click();await page.waitForFunction(()=>!ed);
  assert.equal(await page.evaluate(()=>Object.values(testDb.docs).filter(x=>x.status==='published').length),1);
  await page.evaluate(id=>{editScenario(id);ed.importDraft={units:[{text:'unfinished'}]};testDb.docs[id].importDraft=ed.importDraft;testDb.fail=true;testDb.delay=250},id);
  await page.locator('#publish').click();
  assert.equal(await page.locator('#draft').isDisabled(),true);
  await page.waitForFunction(()=>!edSaving);
  assert.ok(dialogs.some(x=>/permission-denied/.test(x)&&/Firestore/.test(x)));
  assert.equal(await page.evaluate(()=>!!ed),true);
  assert.equal(await page.evaluate(()=>ed.steps[0].audioPath),'training/A/clip.wav');
  assert.equal(await page.locator('#draft').isEnabled(),true);
  await page.locator('#publish').click();await page.waitForFunction(()=>!ed);
  assert.equal(await page.evaluate(id=>testDb.docs[id].importDraft,id),undefined);
  assert.deepEqual(errors,[]);
  console.log('v18 browser regression passed with real Store/editor and simulated Firebase: draft, publish, save locking, actionable error, preserved audio, retry and atomic cleanup.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
