/* Full manager HTML + real editor, importer, Store serialization and audio UI.
   Firebase persistence and the TTS HTTP response are simulated. */
const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright':'playwright');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');const root=path.resolve(__dirname,'..');
function testWav(){const b=Buffer.alloc(44+9600);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(9600,40);return b;}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'[]')}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[],dialogs=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());d.accept()});
 const audio=testWav();let failSecond=true,initial=[],rateFailed=false;
 const storeSource=fs.readFileSync(root+'/training/store.js','utf8');const cleaner=storeSource.slice(storeSource.indexOf('function cleanStep'),storeSource.indexOf('/* --------------------------------------------------------------------------\n   audio',storeSource.indexOf('function cleanStep')));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;
  if(url.hostname!=='test.local')return route.abort();
  if(p==='/api/call-import/tts'){
   const body=JSON.parse(route.request().postData());requests.push(body);assert.match(route.request().headers().authorization,/Bearer fake-token/);assert.ok(!('apiKey' in body));
   if(body.deliveryStyle==='test-split'&&body.text.length>100)return route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,code:'tts_too_long',message:'Split test'})});
   if(body.deliveryStyle==='test-rate'&&!rateFailed){rateFailed=true;return route.fulfill({status:429,contentType:'application/json',body:JSON.stringify({ok:false,code:'tts_rate_limit',retryable:true,retryAfterMs:5,message:'Rate test'})})}
   if(failSecond&&body.text==='Second customer response.'){failSecond=false;return route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({ok:false,code:'tts_test_failure',message:'Simulated one-line failure'})});}
   return route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,audioBase64:audio.toString('base64'),mimeType:'audio/wav',seconds:.2,model:body.model,voiceName:body.voiceName})});
  }
  if(p==='/test-audio.wav')return route.fulfill({contentType:'audio/wav',body:audio});
  if(p==='/training/store.js')return route.fulfill({contentType:'application/javascript',body:`
   const ctx={uid:'manager',teamId:'A',name:'Test Manager',isStaff:true,role:'manager'};
   window._testData={scenarios:${JSON.stringify(initial)},uploads:[],removed:[],pending:0,uploadDelay:0,failSave:false,saveAttempts:0};
   function str(v){return typeof v==='string'?v:''}function num(v){return typeof v==='number'&&isFinite(v)?v:0}function stamp(){return Date.now()+Math.random().toString(36).slice(2)}
   ${cleaner}
   window.Store={me:()=>ctx,getIdToken:async()=> 'fake-token',newScenarioId:()=> 'scenario-'+stamp(),listScenarios:async(opts)=>structuredClone(_testData.scenarios.filter(x=>!opts||!opts.publishedOnly||x.status==='published')),listSubmissions:async()=>[],getScenario:async id=>structuredClone(_testData.scenarios.find(x=>x.id===id)),
    uploadScenarioAudio:async(id,step,blob)=>{_testData.pending++;if(_testData.uploadDelay)await new Promise(r=>setTimeout(r,_testData.uploadDelay));const path='training/A/scenarios/'+id+'/'+step+'-'+stamp()+'.wav';_testData.uploads.push({path,size:blob.size,type:blob.type});_testData.pending--;return path},
    removeAudio:async path=>{_testData.removed.push(path);return true},removeAudioMany:async paths=>{_testData.removed.push(...paths);return {ok:true}},audioUrl:async()=> 'http://test.local/test-audio.wav',
    saveScenario:async(id,sc)=>{_testData.saveAttempts++;if(_testData.failSave){_testData.failSave=false;throw new Error('simulated save failure')}const saved={...structuredClone(sc),id,teamId:'A',steps:sc.steps.map(cleanStep)};const at=_testData.scenarios.findIndex(x=>x.id===id);if(at>=0)_testData.scenarios[at]=saved;else _testData.scenarios.push(saved);return id},saveImportDraft:async()=>{},signOutNow:async()=>{},deleteScenario:async()=>{}
   };window.__tcResolve(ctx);
  `});
  const file=path.join(root,p.replace(/^\//,''));if(!file.startsWith(root)||!fs.existsSync(file))return route.fulfill({status:404,body:'missing'});
  return route.fulfill({contentType:p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':'application/javascript',body:fs.readFileSync(file)});
 });
 await page.goto('http://test.local/training/manager.html');await page.locator('.rail').waitFor();
 await page.evaluate(()=>{
  openImport();imp.title='Automatic client voice scenario';imp.view='review';imp.fromAi=true;
  imp.clientVoice={enabled:true,voiceName:'Puck',model:'gemini-3.8-flash-tts'};
  imp.turns=[{id:'a',speaker:'agent',text:'Hello, how can I help?'},{id:'c1',speaker:'client',text:'First customer response.',deliveryStyle:'Hesitant and questioning'},{id:'a1',speaker:'agent',text:'I can explain.'},{id:'c2',speaker:'client',text:'Second customer response.',deliveryStyle:'Confident and conversational'},{id:'a2',speaker:'agent',text:'Thank you.'},{id:'c3',speaker:'client',text:'First customer response.',deliveryStyle:'Hesitant and questioning'},{id:'a3',speaker:'agent',text:'Absolutely.'}];render();
 });
 assert.equal(await page.locator('[data-voice-style]').count(),3);
 assert.equal(await page.locator('#imp-client-voice').inputValue(),'Puck');
 await page.screenshot({path:'/tmp/v15-review.png',fullPage:true});
 await page.locator('[data-voice-preview]').first().click();
 await page.waitForFunction(()=>document.querySelector('[data-voice-preview]').textContent==='Play AI voice');
 assert.equal(requests.length,1,'optional preview uses the same cached voice path');
 await page.locator('#imp-create-top').click();await page.waitForFunction(()=>ed&&!TCClientVoice.busy(ed));
 assert.equal(await page.evaluate(()=>ed.steps.filter(x=>x.audioPath).length),2);
 assert.equal(requests.length,2,'duplicate client line reused generated audio');
 assert.equal(await page.evaluate(()=>edNew.length),2);
 assert.ok(requests.every(x=>x.voiceName==='Puck'&&x.model==='gemini-3.8-flash-tts'&&x.deliveryStyle.length));
 await page.locator('#publish').click();assert.ok((await page.locator('.blocker').innerText()).includes('customer audio'));
 await page.locator('#cv-generate').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(requests.length,3,'retry requests only the missing line');
 assert.equal(await page.evaluate(()=>ed.steps.filter(x=>x.audioSource==='gemini').length),3);
 const beforeSave=await page.evaluate(()=>ed.steps[0].audioPath);
 await page.locator('#draft').click();await page.waitForFunction(()=>!ed&&_testData.scenarios.length===1);
 const id=await page.evaluate(()=>_testData.scenarios[0].id);
 await page.evaluate(id=>editScenario(id),id);
 assert.equal(await page.locator('#cv-voice').inputValue(),'Puck');assert.equal(await page.evaluate(()=>ed.steps[0].deliveryStyle),'Hesitant and questioning');
 assert.equal(await page.evaluate(()=>ed.steps[0].audioText),'First customer response.');
 await page.locator('[data-f="caption"]').first().fill('Updated customer words.');
 assert.ok((await page.locator('[data-cv-status]').first().innerText()).includes('regenerate'));
 await page.locator('#publish').click();assert.ok((await page.locator('.blocker').innerText()).includes('regenerated'));
 await page.locator('[data-cv-generate]').first().click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(requests.length,4);
 assert.equal(await page.evaluate(path=>_testData.removed.includes(path),beforeSave),false,'saved audio retained until save succeeds');
 await page.evaluate(()=>_testData.failSave=true);const dcount=dialogs.length;
 await page.locator('#draft').click();await page.waitForFunction(()=>_testData.saveAttempts>=2);await page.waitForTimeout(100);
 assert.ok(dialogs.slice(dcount).some(x=>x.includes("Couldn't save")));assert.equal(await page.evaluate(path=>_testData.removed.includes(path),beforeSave),false);
 await page.locator('#draft').click();await page.waitForFunction(()=>!ed);
 assert.equal(await page.evaluate(path=>_testData.removed.includes(path),beforeSave),true,'old audio retired after successful save');
 // Cancel while an upload is in flight: new file is removed, saved file survives.
 await page.evaluate(id=>editScenario(id),id);const savedPath=await page.evaluate(()=>ed.steps[0].audioPath);
 await page.locator('[data-f="caption"]').first().fill('A line generated then cancelled.');await page.evaluate(()=>_testData.uploadDelay=500);
 await page.locator('[data-cv-generate]').first().click();await page.waitForFunction(()=>_testData.pending>0);
 await page.locator('#cancel').click();await page.waitForFunction(()=>!ed&&_testData.pending===0);await page.waitForTimeout(150);
 assert.equal(await page.evaluate(p=>_testData.removed.includes(p),savedPath),false,'cancel never deletes saved audio');
 assert.equal(await page.evaluate(()=>_testData.removed.includes(_testData.uploads.at(-1).path)),true,'cancel removes late orphan upload');
 // Explicit browser fallback removes stale AI audio before saving changed text.
 await page.evaluate(id=>{_testData.uploadDelay=0;editScenario(id)},id);
 await page.locator('[data-f="caption"]').first().fill('Use the browser voice for these new words.');await page.locator('#cv-require').uncheck();
 await page.locator('#publish').click();await page.waitForFunction(()=>!ed&&_testData.scenarios[0].status==='published');
 assert.equal(await page.evaluate(()=>_testData.scenarios[0].steps[0].audioPath),'');
 assert.equal(await page.evaluate(()=>_testData.scenarios[0].steps[1].audioSource),'gemini');
 await page.evaluate(id=>editScenario(id),id);
 await page.screenshot({path:'/tmp/v15-editor.png',fullPage:true});
 // A late AI upload must not overwrite a manager's manual audio replacement.
 await page.locator('[data-f="caption"]').nth(1).fill('Manual replacement during generation.');
 await page.evaluate(()=>_testData.uploadDelay=500);
 await page.locator('[data-cv-generate]').nth(1).click();await page.waitForFunction(()=>_testData.pending>0);
 await page.evaluate(()=>{var st=ed.steps[1];afterUpload(st,'manual/custom.wav',1,st.audioPath)});
 await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(await page.evaluate(()=>ed.steps[1].audioPath),'manual/custom.wav');
 assert.equal(await page.evaluate(()=>ed.steps[1].audioSource),'');
 assert.equal(await page.evaluate(()=>_testData.removed.includes(_testData.uploads.at(-1).path)),true);
 // Long lines join real WAV pieces and exact cache entries avoid repeat requests.
 const prior=requests.length;
 const long=await page.evaluate(async()=>{var text='This is a longer customer question about payment options. '.repeat(24);var value=await TCClientVoice.generate(text,'test-long','Orus','gemini-3.8-flash-tts');var data=TCClientVoice.readWav(await value.blob.arrayBuffer());window._longText=text;return {seconds:data.seconds,size:value.blob.size,chunks:TCClientVoice.splitText(text).length}});
 const parts=requests.length-prior;assert.ok(parts>1);assert.ok(Math.abs(long.seconds-long.chunks*.2)<.0001);
 await page.evaluate(()=>TCClientVoice.generate(_longText,'test-long','Orus','gemini-3.8-flash-tts'));assert.equal(requests.length,prior+parts);
 const splitAt=requests.length;
 await page.evaluate(()=>TCClientVoice.generate('A short sentence with enough words to trigger adaptive splitting into smaller voice requests. Another sentence here with a few more words.','test-split','Kore','gemini-3.8-flash-tts'));
 assert.ok(requests.length-splitAt>=3);
 const rateAt=requests.length;await page.evaluate(()=>TCClientVoice.generate('Rate limited line.','test-rate','Kore','gemini-3.8-flash-tts'));assert.equal(requests.length-rateAt,2);
 // v17: migrate an existing scenario without replacing manual customer audio.
 await page.evaluate(()=>_testData.uploadDelay=0);
 const oldRequests=requests.length;
 await page.locator('#cv-older-male').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(await page.locator('#cv-voice').inputValue(),'Charon');
 assert.equal(await page.locator('#cv-profile').inputValue(),'male60s');
 assert.equal(await page.evaluate(()=>ed.steps[1].audioPath),'manual/custom.wav');
 assert.equal(requests.length-oldRequests,2,'older male migration regenerates AI clips and preserves manual recordings');
 for(const r of requests.slice(oldRequests)){assert.equal(r.voiceName,'Charon');assert.ok(r.deliveryStyle.includes('man in his 60s'));assert.ok(r.deliveryStyle.includes('lower register'));}
 assert.ok(await page.evaluate(()=>ed.steps[2].audioDeliveryStyle.includes('Hesitant and questioning')),'line emotion retained alongside age direction');
 await page.locator('#cv-generate').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(requests.length,oldRequests+2,'unchanged aged voice is reused');
 await page.locator('#cv-profile').selectOption('male70s');
 assert.ok(await page.evaluate(()=>TCClientVoice.blockers(ed).length===2),'age change invalidates AI clips only');
 await page.locator('#cv-generate').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.ok(requests.at(-1).deliveryStyle.includes('man in his 70s'));
 // Changing age during an upload must reject that late result.
 await page.locator('#cv-profile').selectOption('male50s');
 await page.evaluate(()=>_testData.uploadDelay=300);
 await page.locator('#cv-generate').click();await page.waitForFunction(()=>_testData.pending>0);
 await page.locator('#cv-profile').selectOption('male60s');
 await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(await page.evaluate(()=>_testData.removed.includes(_testData.uploads.at(-1).path)),true,'discard late audio when customer age changes');
 await page.evaluate(()=>_testData.uploadDelay=0);
 await page.locator('#cv-generate').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 await page.locator('#draft').click();await page.waitForFunction(()=>!ed);
 await page.evaluate(id=>editScenario(id),id);
 assert.equal(await page.locator('#cv-profile').inputValue(),'male60s','saved age profile restored');
 assert.equal(await page.evaluate(()=>TCClientVoice.blockers(ed).length),0,'saved generated voice remains current after reopen');
 await page.locator('#cv-voice').selectOption('Kore');
 assert.equal(await page.locator('#cv-profile').inputValue(),'natural','female voice is not combined with a male age preset');
 await page.locator('#cv-profile').selectOption('male70s');
 assert.equal(await page.locator('#cv-voice').inputValue(),'Charon','choosing a male age restores a male base voice');
 // v19: three female presets choose distinct stock voices, preserve exact
 // text/emotion, invalidate old AI clips, retain manual clips, save/reopen.
 for(const [profile,voice,age] of [['female50s','Aoede','50s'],['female60s','Kore','60s'],['female70s','Zephyr','70s']]) {
  const manual=await page.evaluate(()=>ed.steps.filter(x=>x.audioPath&&x.audioSource!=='gemini').map(x=>x.audioPath));
  await page.locator('#cv-profile').selectOption(profile);
  assert.equal(await page.locator('#cv-voice').inputValue(),voice);
  assert.ok(await page.evaluate(()=>TCClientVoice.blockers(ed).length>0));
  const at=requests.length;
  await page.locator('#cv-generate').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
  const generated=requests.slice(at);assert.ok(generated.length);
  assert.ok(generated.every(r=>r.voiceName===voice&&r.deliveryStyle.includes('woman in her '+age)&&!r.deliveryStyle.includes('masculine')));
  assert.deepEqual(await page.evaluate(()=>ed.steps.filter(x=>x.audioPath&&x.audioSource!=='gemini').map(x=>x.audioPath)),manual);
  await page.locator('#draft').click();await page.waitForFunction(()=>!ed);
  await page.evaluate(id=>editScenario(id),id);
  assert.equal(await page.locator('#cv-profile').inputValue(),profile);
  assert.equal(await page.locator('#cv-voice').inputValue(),voice);
  assert.equal(await page.evaluate(()=>TCClientVoice.blockers(ed).length),0);
 }
 await page.locator('#cv-voice').selectOption('Aoede');
 assert.equal(await page.locator('#cv-profile').inputValue(),'female70s','female voice customization keeps female age');
 await page.locator('#cv-voice').selectOption('Charon');
 assert.equal(await page.locator('#cv-profile').inputValue(),'natural','male stock voice clears female age direction');
 await page.locator('#cv-older-female').click();await page.waitForFunction(()=>!TCClientVoice.busy(ed));
 assert.equal(await page.locator('#cv-profile').inputValue(),'female60s');
 assert.equal(await page.locator('#cv-voice').inputValue(),'Kore');
 await page.setViewportSize({width:390,height:844});
 await page.waitForTimeout(100);
 await page.screenshot({path:'/tmp/v15-mobile.png',fullPage:false});
 const overflow=await page.evaluate(()=>({width:innerWidth,total:document.documentElement.scrollWidth,nodes:[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cls:e.className,x:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})).filter(e=>e.right>innerWidth+1).slice(-20)}));
 assert.equal(overflow.total<=overflow.width,true,JSON.stringify(overflow));
 // New imports keep the male default even when analysis suggests a female voice.
 await page.evaluate(()=>{TCClientVoice.cancel();ed=null;openImport();TCClientVoice.suggestion(imp,'Kore');imp.view='review';imp.turns=[{id:'g',speaker:'agent',text:'Hello.'},{id:'c',speaker:'client',text:'Yes, I have a question.',deliveryStyle:'Slightly hesitant'}];render();});
 assert.equal(await page.locator('#imp-client-voice').inputValue(),'Charon');
 assert.equal(await page.locator('#imp-client-profile').inputValue(),'male60s');
 await page.locator('#imp-client-profile').selectOption('male50s');
 const previewAt=requests.length;
 await page.locator('[data-voice-preview]').click();await page.waitForFunction(()=>document.querySelector('[data-voice-preview]').textContent==='Play AI voice');
 assert.equal(requests.length,previewAt+1);assert.equal(requests.at(-1).text,'Yes, I have a question.');assert.ok(requests.at(-1).deliveryStyle.includes('man in his 50s'));assert.ok(requests.at(-1).deliveryStyle.includes('Slightly hesitant'));
 for(const [profile,voice,age] of [['female50s','Aoede','50s'],['female60s','Kore','60s'],['female70s','Zephyr','70s']]) {
  await page.locator('#imp-client-profile').selectOption(profile);
  assert.equal(await page.locator('#imp-client-voice').inputValue(),voice);
  await page.evaluate(()=>TCClientVoice.suggestion(imp,'Charon'));
  assert.equal(await page.evaluate(()=>imp.clientVoice.voiceName),voice);
  await page.locator('[data-voice-preview]').click();await page.waitForFunction(()=>document.querySelector('[data-voice-preview]').textContent==='Play AI voice');
  assert.equal(requests.at(-1).voiceName,voice);assert.equal(requests.at(-1).text,'Yes, I have a question.');
  assert.ok(requests.at(-1).deliveryStyle.includes('woman in her '+age)&&requests.at(-1).deliveryStyle.includes('Slightly hesitant'));
 }
 assert.deepEqual(errors,[]);
 console.log('Browser passed: v17 male age presets, existing-clip migration, manual-audio protection, age-change races, profile save/reopen, defaults/suggestion protection, exact transcript + emotion; real manager/import/editor UI; automatic client generation; consistent voice; duplicate reuse; partial failure/retry; stale-audio publish guard; persistence/reopen; failed-save safety; late-upload cancellation cleanup; explicit browser fallback; manual replacement safety; long-line WAV joining; cache reuse; adaptive splitting; rate-limit recovery. Google/Firebase simulated.');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
