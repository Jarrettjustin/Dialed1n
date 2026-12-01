/* Real Store persistence code, simulated Firebase SDK/network.
   Reproduces the v17 failure: reads of missing scenarios are denied.
   This does not replace validation against deployed Firebase rules. */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert/strict');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(root + '/training/store.js', 'utf8').replace(/^import[\s\S]*?;\s*$/gm, '');
function sdk() {
  const state = {docs: {}, reads: [], writes: [], fail: false, delay: 0, n: 0};
  const deny = () => Object.assign(new Error('Missing or insufficient permissions'), {code:'permission-denied'});
  const profile = {role:'manager',name:'Manager',teamId:'A'};
  const api = {
    FB:{}, initializeApp:()=>({}), getApps:()=>[], getApp:()=>({}),
    getAuth:()=>({currentUser:{getIdToken:async()=> 'fake'}}),
    onAuthStateChanged:(auth,cb)=>cb({uid:'manager',email:'test@example.test'}), signOut:async()=>{},
    getFirestore:()=>({}), getStorage:()=>({}),
    collection:(db,name)=>({name}), doc:(db,name,id)=>({name:id ? name : db.name,id:id || 'new-'+(++state.n)}),
    serverTimestamp:()=> 'SERVER_TIME', deleteField:()=> '__DELETE__',
    getDoc:async ref=> {
      if(ref.name==='users') return {exists:()=>true,data:()=>profile};
      state.reads.push(ref.id);
      const d=state.docs[ref.id];
      // The old rules deny missing-document reads as well as other teams.
      if(!d || d.teamId!=='A') throw deny();
      return {exists:()=>true,data:()=>structuredClone(d)};
    },
    setDoc:async(ref,body)=> {
      if(state.delay) await new Promise(r=>setTimeout(r,state.delay));
      if(state.fail) {state.fail=false;throw deny();}
      const old=state.docs[ref.id];
      if(old && old.teamId!=='A') throw deny();
      state.writes.push({id:ref.id,body:structuredClone(body)});
      const out={...old,...structuredClone(body)};
      if(out.importDraft==='__DELETE__') delete out.importDraft;
      state.docs[ref.id]=out;
    },
    where:()=>({}), query:(...args)=>args,
    getDocs:async q=>({forEach:cb=>{
      if(q[0].name==='trainingScenarios') Object.entries(state.docs).forEach(([id,d])=>{if(d.teamId==='A')cb({id,data:()=>structuredClone(d)})});
    }}),
    updateDoc:async()=>{throw new Error('Unexpected second write')}, deleteDoc:async()=>{},
    sRef:(storage,p)=>p,uploadBytes:async()=>{},getDownloadURL:async p=>p,deleteObject:async()=>{}
  };
  return {state,api};
}
module.exports={sdk,source};
async function main() {
  const {state,api}=sdk(); let ready;
  const boot = new Promise(r=>ready=r), window={__tcResolve:ready,__tcReject:e=>{throw e}};
  const c=vm.createContext({...api,window,console,setTimeout,clearTimeout});
  vm.runInContext(source,c);await boot;
  const store=window.Store;
  const sc={title:'Imported call',status:'draft',clientVoice:{enabled:true,voiceName:'Charon',voiceProfile:'male60s'},steps:[{id:'one',caption:'Yes',script:'Thank you',audioPath:'training/A/clip.wav',audioSource:'gemini'}]};
  const id=store.newScenarioId();
  await store.saveScenario(id,sc);
  assert.equal(state.reads.length,0,'new save must not read a missing document');
  assert.equal(state.docs[id].status,'draft');assert.equal(state.docs[id].steps[0].audioPath,'training/A/clip.wav');
  assert.equal(state.docs[id].clientVoice.voiceProfile,'male60s');
  for(const [profile,voice] of [['female50s','Aoede'],['female60s','Kore'],['female70s','Zephyr']]) {
    const femaleId=store.newScenarioId();
    await store.saveScenario(femaleId,{...sc,clientVoice:{enabled:true,voiceProfile:profile,voiceName:voice}});
    assert.equal(state.docs[femaleId].clientVoice.voiceProfile,profile);
    assert.equal(state.docs[femaleId].clientVoice.voiceName,voice);
  }
  const created=state.docs[id].createdAtMs;
  await store.saveScenario(id,{...sc,status:'published'});
  assert.equal(state.docs[id].status,'published');assert.equal(state.docs[id].createdAtMs,created);
  const retry=store.newScenarioId();state.fail=true;
  await assert.rejects(store.saveScenario(retry,sc),e=>e.code==='permission-denied');
  const reads=state.reads.length;await store.saveScenario(retry,sc);
  assert.equal(state.reads.length,reads,'failed new save can retry without a missing-document read');
  state.docs[id].importDraft={units:[{text:'unfinished'}]};
  const writes=state.writes.length;
  await store.saveScenario(id,{...sc,status:'published'},{clearImportDraft:true});
  assert.equal(state.writes.length,writes+1);assert.equal(state.docs[id].importDraft,undefined);
  state.docs.other={teamId:'B',title:'Private'};
  await assert.rejects(store.saveScenario('other',sc),e=>e.code==='permission-denied');
  await assert.rejects(store.saveScenario('unknown',sc),e=>e.code==='permission-denied');
  assert.equal(state.docs.other.title,'Private');
  console.log('v18 Store regression passed: new draft/publish, retry, creation history, audio/voice metadata, atomic import cleanup, permission failures. Firebase simulated.');
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1});
