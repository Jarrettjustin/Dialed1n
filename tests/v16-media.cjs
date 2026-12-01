/* Real Chromium Web Audio analyser + MediaRecorder; synthetic sine input replaces
   only the hardware microphone. No Firebase, Gemini or acoustic room test. */
const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright':'playwright');
const fs=require('fs'),assert=require('assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'[]')}:{})});
 try{
  const page=await browser.newPage();await page.route('http://test.local/**',r=>r.fulfill({contentType:'text/html',body:'<button id="begin">Begin</button>'}));await page.goto('http://test.local/');
  await page.addScriptTag({content:fs.readFileSync(__dirname+'/../training/recorder.js','utf8')});
  await page.evaluate(()=>{
   window._result=[];window._calls=0;
   document.getElementById('begin').onclick=async()=>{
    try{
     window._source=new AudioContext();await _source.resume();var osc=_source.createOscillator();window._gain=_source.createGain();_gain.gain.value=0;osc.frequency.value=220;osc.connect(_gain);var out=_source.createMediaStreamDestination();_gain.connect(out);osc.start();
     Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{_calls++;return out.stream}}});
     window._track=out.stream.getTracks()[0];window._session=TCRecorder.createSession();await _session.prepare();window._ready=true;
    }catch(e){window._err=e.message}
   };
  });
  await page.locator('#begin').click();await page.waitForFunction(()=>window._ready||window._err);assert.equal(await page.evaluate(()=>window._err),undefined);
  async function take(){
   await page.evaluate(()=>{window._rec=TCRecorder.create({session:_session,pauseMs:1500,onSilence(){_rec.stop()},onStop(blob,seconds){_result.push({size:blob.size,type:blob.type,seconds})},onError(msg){window._err=msg}});_rec.start()});
   await page.waitForFunction(()=>_rec.isRecording());await page.evaluate(()=>_gain.gain.value=.3);await page.waitForTimeout(240);await page.evaluate(()=>_gain.gain.value=0);
  }
  await take();await page.waitForFunction(()=>_result.length===1||window._err);assert.equal(await page.evaluate(()=>window._err),undefined);assert.ok(await page.evaluate(()=>_result[0].size>100));
  assert.equal(await page.evaluate(()=>_track.readyState),'live');await take();await page.waitForFunction(()=>_result.length===2);assert.equal(await page.evaluate(()=>_calls),1);
  await page.evaluate(()=>{_session.close();_source.close()});assert.equal(await page.evaluate(()=>_track.readyState),'ended');
  await page.evaluate(()=>{
   window._source2=new AudioContext();var out=_source2.createMediaStreamDestination();window._managerTrack=out.stream.getTracks()[0];
   navigator.mediaDevices.getUserMedia=async()=>out.stream;
   window._manager=TCRecorder.create({onStop(blob){window._managerBlob=blob.size},onError(msg){window._err=msg}});_manager.start();
  });
  await page.waitForFunction(()=>_manager.isRecording());await page.waitForTimeout(200);await page.evaluate(()=>_manager.stop());await page.waitForFunction(()=>window._managerBlob||window._err);assert.equal(await page.evaluate(()=>window._err),undefined);assert.ok(await page.evaluate(()=>_managerBlob>0));assert.equal(await page.evaluate(()=>_managerTrack.readyState),'ended');await page.evaluate(()=>_source2.close());
  console.log('PASS backward-compatible one-shot manager recording and automatic mic release.');
  console.log('PASS real Chromium analyser RMS, real MediaRecorder audio blobs, silence callback, shared stream across 2 turns, and track cleanup (synthetic input).');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
