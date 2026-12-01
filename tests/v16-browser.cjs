/* Shipped practice UI + recorder, deterministic microphone/media/Firestore fakes.
   Exercises async completion races without a headset or paid provider. */
const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright':'playwright');
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),root=path.resolve(__dirname,'..');
(async()=>{
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'[]')}:{})});
try {
const page=await browser.newPage({viewport:{width:1280,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
await page.addInitScript(()=>{
 window._media={rms:.002,requests:0,stops:0,starts:0,contexts:0,closed:0,recorders:[],utterances:[],audio:[],micDelay:0,stopDelay:0,deny:false};
 const m=window._media;
 const track=()=>({readyState:'live',stop(){if(this.readyState==='live'){this.readyState='ended';m.stops++}}});
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{m.requests++;await new Promise(r=>setTimeout(r,m.micDelay));if(m.deny)throw new DOMException('denied','NotAllowedError');const t=track();return {getTracks:()=>[t]};}}});
 window.AudioContext=class {constructor(){m.contexts++;this.state='running'}resume(){this.state='running';return Promise.resolve()}close(){this.state='closed';m.closed++;return Promise.resolve()}createMediaStreamSource(){return {connect(){},disconnect(){}}}createAnalyser(){return {fftSize:1024,getFloatTimeDomainData(a){a.fill(m.rms)},disconnect(){}}}};
 window.MediaRecorder=class {static isTypeSupported(){return true}constructor(){this.state='inactive';this.mimeType='audio/webm';m.recorders.push(this)}start(){this.state='recording';m.starts++}stop(){if(this.state==='inactive')throw Error('double stop');this.state='inactive';setTimeout(()=>{this.ondataavailable?.({data:new Blob(['fake recorded audio'],{type:'audio/webm'})});this.onstop?.()},m.stopDelay)}};
 window.Audio=class {constructor(){this.paused=true;this.currentTime=0;m.audio.push(this)}play(){this.paused=false;return Promise.resolve()}pause(){this.paused=true}end(){this.paused=true;this.onended?.()}};
 Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[],cancel(){},speak(u){m.utterances.push(u)}}});window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}};
});
await page.route('**/*',route=>{
 const url=new URL(route.request().url());if(url.hostname!=='test.local')return route.abort();
 if(url.pathname==='/training/store.js')return route.fulfill({contentType:'application/javascript',body:`
 const sc={id:'s',title:'Practice timing test',openingScript:'Hello there. How can I help?',settings:{requireCompletion:true,allowRerecord:true,showScript:true},steps:[{id:'one',section:'Question',script:'No.',caption:'Can you help?',audioPath:'one.wav'},{id:'two',section:'Closing',script:'Okay.',caption:'Thank you.',audioPath:''}]};
 window.Store={listScenarios:async()=>[sc],listSubmissions:async()=>[],audioUrl:async()=>{if(window._urlDelay)await new Promise(r=>setTimeout(r,window._urlDelay));return 'http://test.local/audio.wav'},signOutNow(){},submitScenario:async()=>{}};window.__tcResolve({name:'Test Agent',isStaff:false});`});
 const file=path.join(root,url.pathname);if(!file.startsWith(root)||!fs.existsSync(file))return route.fulfill({status:404,body:'missing'});
 return route.fulfill({contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(file)});
});
const value=fn=>page.evaluate(fn),wait=fn=>page.waitForFunction(fn),sleep=n=>page.waitForTimeout(n);
async function fresh(){await page.goto('http://test.local/training/index.html');await page.locator('.exercise').click();await wait(()=>rec&&rec.isRecording());}
async function voice(ms=210){await value(()=>_media.rms=.1);await sleep(ms);await value(()=>_media.rms=.002);}
async function done(){await page.locator('#stoprec').click();}
async function endAudio(){await value(()=>custAudio.end());}

await fresh();assert.equal(await value(()=>_media.requests),1);
await sleep(1600);assert.equal(await value(()=>stepIx),0,'initial silence never finishes');
await voice();await wait(()=>document.getElementById('voiceStatus')?.textContent.includes('Finishing'));
await sleep(1000);await voice();await sleep(900);assert.equal(await value(()=>stepIx),0,'resumed speech resets deadline');
await wait(()=>stepIx===1&&phase==='customer');assert.equal(await value(()=>_media.starts),1,'does not record during customer');
await endAudio();await sleep(100);assert.equal(await value(()=>_media.starts),1,'250ms echo buffer');
await wait(()=>rec&&rec.isRecording());assert.equal(await value(()=>_media.requests),1);assert.equal(await value(()=>_media.contexts),1);
await voice(210);await wait(()=>stepIx===2&&phase==='customer');assert.equal(await value(()=>_media.utterances.length),1,'TTS fallback used');
const starts=await value(()=>_media.starts);await sleep(400);assert.equal(await value(()=>_media.starts),starts,'TTS must finish first');
await value(()=>_media.utterances.at(-1).onend());await wait(()=>rec&&rec.isRecording());
await voice();await wait(()=>view==='reflection');assert.equal(await value(()=>answers.filter(Boolean).length),3);assert.equal(await value(()=>_media.stops),1);assert.equal(await value(()=>_media.closed),1);
console.log('PASS hands-free sequence, No/Okay, reset timer, saved audio ended, TTS onend, echo buffer, shared mic, reflection cleanup');

// One-step advancement despite duplicate finish attempts and delayed data.
await fresh();await value(()=>_media.stopDelay=150);await value(()=>{finishRecording(true);finishRecording(true)});await wait(()=>stepIx===1);await sleep(250);assert.equal(await value(()=>stepIx),1);assert.equal(await value(()=>answers.filter(Boolean).length),1);
// Replay and captured late media callbacks cannot restart the microphone.
await value(()=>window._oldEnd=custAudio.onended);await page.locator('#play').click();await value(()=>_oldEnd());await sleep(400);assert.equal(await value(()=>rec),null);
await page.locator('#play').click();await endAudio();await sleep(400);assert.equal(await value(()=>rec),null,'manual replay never auto-records');
console.log('PASS single-advance lock and replay cancellation');

// Buffer cancellation, previous, next, and re-record cancel the old countdown.
await fresh();await done();await wait(()=>stepIx===1&&phase==='customer');await endAudio();await page.locator('#practicePause').click();await sleep(400);assert.equal(await value(()=>rec),null,'pause cancels auto-start buffer');
await page.locator('#practicePause').click();await endAudio();await wait(()=>rec&&rec.isRecording());await voice();await page.locator('#restartTake').click();await wait(()=>rec&&rec.isRecording());await sleep(1800);assert.equal(await value(()=>stepIx),1,'re-record cancels old quiet countdown');
await done();await wait(()=>!rec);assert.equal(await value(()=>stepIx),1,'re-record is manual');await page.locator('#prev').click();assert.equal(await value(()=>stepIx),0);await page.locator('#redo').click();await wait(()=>rec&&rec.isRecording());await done();await wait(()=>!rec);await page.locator('#next').click();await wait(()=>phase==='customer');
await endAudio();await page.locator('#prev').click();await sleep(400);assert.equal(await value(()=>stepIx),0);assert.equal(await value(()=>rec),null,'previous cancels queued next recording');
console.log('PASS pause/resume, re-record, previous/next cancellation');

// Exit while getUserMedia permission is pending; late stream must be closed.
await page.goto('http://test.local/training/index.html');await value(()=>_media.micDelay=600);await page.locator('.exercise').click();await page.locator('#back').click();await sleep(1000);assert.equal(await value(()=>view),'home');assert.equal(await value(()=>_media.stops),1);assert.equal(await value(()=>_media.starts),0);
// Exit during loading/audio/TTS, including callbacks already handed to browser.
await fresh();await done();await wait(()=>phase==='customer');await value(()=>window._late=custAudio.onended);await page.locator('#back').click();await value(()=>_late());await sleep(400);assert.equal(await value(()=>view),'home');assert.equal(await value(()=>rec),null);
await fresh();await done();await wait(()=>phase==='customer');await endAudio();await wait(()=>rec&&rec.isRecording());await done();await wait(()=>phase==='customer'&&stepIx===2);await value(()=>window._late=_media.utterances.at(-1).onend);await page.locator('#back').click();await value(()=>_late());await sleep(400);assert.equal(await value(()=>view),'home');assert.equal(await value(()=>rec),null);
console.log('PASS exit during permission, audio, and TTS');

// Replay during an agent's quiet countdown cancels that in-flight take.
await fresh();await done();await wait(()=>phase==='customer');await endAudio();await wait(()=>rec&&rec.isRecording());await voice();await page.locator('#play').click();await endAudio();await sleep(1800);assert.equal(await value(()=>stepIx),1);assert.equal(await value(()=>answers[1]),null);assert.equal(await value(()=>rec),null);
// Async audio URL resolution cannot resurrect an exited exercise.
await fresh();await value(()=>window._urlDelay=500);await done();await wait(()=>phase==='customer');await page.locator('#back').click();await sleep(800);assert.equal(await value(()=>view),'home');assert.equal(await value(()=>_media.starts),1);
console.log('PASS replay during speech countdown and late audio URL cancellation');

// Manual mode and relaxed mode really change behavior.
await fresh();await page.locator('#handsFree').selectOption('0');await voice();await sleep(1700);assert.equal(await value(()=>stepIx),0);assert.ok(await value(()=>rec.isRecording()));await done();await wait(()=>!rec);assert.equal(await value(()=>stepIx),0);await page.locator('#next').click();await wait(()=>phase==='customer');await endAudio();await sleep(400);assert.equal(await value(()=>rec),null);
await fresh();await page.locator('#handsFree').selectOption('2200');await voice();await sleep(1700);assert.equal(await value(()=>stepIx),0);await wait(()=>stepIx===1);
// Error handling: permission denied leaves controls usable, no auto-advance.
await page.goto('http://test.local/training/index.html');await value(()=>_media.deny=true);await page.locator('.exercise').click();await wait(()=>practicePaused&&!rec);assert.equal(await value(()=>stepIx),0);await value(()=>_media.deny=false);await page.locator('#practicePause').click();await wait(()=>rec&&rec.isRecording());
console.log('PASS manual/relaxed settings and microphone permission retry');
await page.screenshot({path:'/tmp/v16-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/v16-mobile.png',fullPage:true});assert.ok(await value(()=>document.documentElement.scrollWidth<=innerWidth),'mobile has no horizontal overflow');
assert.deepEqual(errors,[]);console.log('PASS desktop/mobile UI and no page errors');
} finally {await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
