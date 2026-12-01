/* Editor regression: real manager code, simulated DOM events and storage. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync(require('path').join(__dirname,'../training/manager.html'),'utf8');
const script=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].find(m=>m[2].includes('function deleteStep('))[2];
let checks=0;
const check=fn=>{fn();checks++};
function boot(){
 const state={listeners:{},removed:[],saved:[],renders:0,confirms:0,alerts:[]};
 const app={addEventListener:(name,fn)=>state.listeners[name]=fn,contains:b=>b.inside!==false,querySelectorAll:()=>[]};
 const nodes={app,draft:{disabled:false},publish:{disabled:false}};
 const Store={saveScenario:async(id,sc)=>{if(state.fail)throw new Error('save refused');state.saved.push(structuredClone(sc));},
  removeAudioMany:paths=>{state.removed.push(...paths);return Promise.resolve();}};
 const c=vm.createContext({console,document:{getElementById:id=>nodes[id]||null,addEventListener(){}},
  window:{TCReady:{then(){}},addEventListener(){}},Store,TCIcon:{},
  confirm:()=>{state.confirms++;return true},alert:m=>state.alerts.push(m)});
 vm.runInContext(script,c);
 c.render=()=>state.renders++;
 c.reload=()=>Promise.resolve();
 c.ed={id:'scenario',title:'Practice',steps:[step('a','saved-a.wav'),step('b','saved-b.wav'),step('c','saved-c.wav')],settings:{}};
 return {c,state};
}
function step(id,audioPath){return {id,caption:'Client '+id,script:'Agent '+id,audioPath,audioSource:'gemini',audioText:'Client '+id};}
function click(h,id,options={}){
 const button={disabled:!!options.disabled,inside:options.inside,getAttribute:()=>id};
 const target={closest:selector=>{assert.equal(selector,'button[data-del]');return button;}};
 const e={target,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}};
 h.state.listeners.click(e);return e;
}
const ids=h=>Array.from(h.c.ed.steps,s=>s.id);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 let h=boot();
 const event=click(h,'b');
 check(()=>assert.deepEqual(ids(h),['a','c']));
 check(()=>assert.equal(h.state.confirms,0,'one click must not open another prompt'));
 check(()=>assert.ok(event.prevented&&event.stopped));
 check(()=>assert.equal(h.state.renders,1));
 check(()=>assert.deepEqual(h.state.removed,[],'audio remains available for Undo'));
 click(h,'b');
 check(()=>assert.deepEqual(ids(h),['a','c'],'duplicate old event cannot delete the next response'));
 h.c.undoDeleteStep();
 check(()=>assert.deepEqual(ids(h),['a','b','c']));
 check(()=>assert.equal(h.c.ed.steps[1].audioPath,'saved-b.wav'));
 check(()=>assert.equal(h.c.ed.steps[1].caption,'Client b'));
 check(()=>assert.equal(h.c.ed.steps[1].audioText,'Client b'));

 h=boot();click(h,'b');click(h,'a');h.c.undoDeleteStep();h.c.undoDeleteStep();
 check(()=>assert.deepEqual(ids(h),['a','b','c'],'consecutive deletions undo in order'));
 h=boot();click(h,'a',{disabled:true});click(h,'a',{inside:false});
 check(()=>assert.deepEqual(ids(h),['a','b','c']));
 h.c.edSaving=true;click(h,'b');
 check(()=>assert.deepEqual(ids(h),['a','b','c']));
 h=boot();h.c.ed.steps=[step('only','only.wav')];click(h,'only');
 check(()=>assert.deepEqual(ids(h),['only']));

 h=boot();let cancelled=0;h.c.rec={cancel:()=>cancelled++};h.c.recStepId='b';click(h,'b');
 check(()=>assert.equal(cancelled,1));check(()=>assert.equal(h.c.rec,null));

 h=boot();h.c.edNew=['new.wav'];h.c.ed.steps[1].audioPath='new.wav';click(h,'b');
 h.state.fail=true;h.c.saveEditor('draft');await flush();
 check(()=>assert.deepEqual(h.state.removed,[],'failed save must preserve every clip'));
 check(()=>assert.equal(h.c.ed._deletedSteps[0].step.audioPath,'new.wav'));
 h.c.undoDeleteStep();
 check(()=>assert.equal(h.c.ed.steps[1].audioPath,'new.wav'));
 h.state.fail=false;h.c.saveEditor('draft');await flush();
 check(()=>assert.deepEqual(h.state.removed,[],'restored audio must not be deleted on save'));

 h=boot();h.c.edNew=['new.wav'];h.c.ed.steps[1].audioPath='new.wav';click(h,'b');
 h.c.saveEditor('draft');await flush();
 check(()=>assert.deepEqual(h.state.removed,['new.wav'],'deleted new audio is cleaned after save'));
 check(()=>assert.deepEqual(h.state.saved[0].steps.map(s=>s.id),['a','c']));
 check(()=>assert.equal(h.c.ed,null));

 h=boot();click(h,'b');h.c.saveEditor('draft');await flush();
 check(()=>assert.deepEqual(h.state.removed,['saved-b.wav'],'deleted saved audio is cleaned after save'));
 h=boot();h.c.ed.steps[1].audioPath='saved-a.wav';click(h,'b');h.c.saveEditor('draft');await flush();
 check(()=>assert.deepEqual(h.state.removed,[],'audio still used by another response stays intact'));

 h=boot();h.c.edNew=['new.wav'];click(h,'b');h.c.confirmLeaveEditor();
 check(()=>assert.deepEqual(h.state.removed,['new.wav'],'cancel keeps saved scenario audio intact'));
 console.log(`${checks} deletion, Undo, and audio lifecycle checks passed.`);
})().catch(e=>{console.error(e);process.exitCode=1});
