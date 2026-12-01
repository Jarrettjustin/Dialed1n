/* DOM event regression tests. Test dependency is kept outside the deploy. */
const {parseHTML}=require(process.env.CALL_TEST_DOM || 'linkedom');
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const {File}=require('node:buffer');
const {window}=parseHTML('<html><body><main id="main"></main></body></html>');
window.HTMLElement.prototype.pause=function(){this.testPaused=true;};
window.HTMLElement.prototype.play=function(){this.testPaused=false;return Promise.resolve();};
window.HTMLElement.prototype.scrollIntoView=function(){};
const document=window.document;let n=0,calls=[];
const c=vm.createContext({window,document,console,Blob,File,URL,setTimeout,clearTimeout,Float32Array,Int16Array,Uint8Array,ArrayBuffer,DataView,
 navigator:{clipboard:{writeText:async()=>{}}},localStorage:{getItem:()=>null,setItem(){}},me:{name:'Manager'},
 uid:()=>`t${++n}`,el:id=>document.getElementById(id),esc:s=>String(s).replace(/[&<>\"]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[x])),
 head:(t,sub,act)=>`<h1>${t}</h1><p>${sub}</p>${act}`,TCIcon:{},TCWave:{stopAll(){}},Store:{me:()=>({uid:'test',teamId:'a'}),newScenarioId:()=> 'new'},
 find:(xs,id)=>xs.find(x=>x.id===id),blankStep:()=>({id:'step'+(++n),coach:''}),confirm:()=>true,location:{search:'',hash:''},
 render:()=>{if(c.imp)c.renderImport(document.getElementById('main'));},ed:null,edNew:[],edStale:[],edBlockers:null,tab:''
});
window.scrollTo=()=>{};
vm.runInContext(fs.readFileSync(__dirname+'/../training/import-call.js','utf8'),c);
let checks=0;const check=(x,msg)=>{assert.ok(x,msg);checks++;};
(async()=>{
 c.openImport();
 check(!!document.getElementById('imp-model'),'model dropdown rendered');
 check(document.querySelectorAll('#imp-model option').length===10,'curated choices plus default');
 c.impPost=async(path,body)=>{
  if(path==='/models')return {ok:true,defaultModel:'gemini-3.8-flash',models:[{id:'gemini-4-argon',label:'Argon',available:true},{id:'gemini-3.1-pro-preview',label:'Pro',available:false}]};
  if(path==='/upload'){calls.push({path,size:body.size});return{file:'files/'+calls.length};}
  const d=JSON.parse(body);calls.push({path,...d});
  if(path==='/transcribe')return{text:'Hello there yes',model:d.model};
  return{turns:[{speaker:'agent',text:'Hello there'},{speaker:'client',text:'Yes'},{speaker:'agent',text:'May I ask a question?'}],model:d.model};
 };
 await c.impRefreshModels();
 check(document.querySelector('option[value="gemini-3.1-pro-preview"]').hasAttribute('disabled'),'unlisted model disabled');
 c.impChangeModel('gemini-4-argon',false);
 c.imp.duration=600;
 document.getElementById('imp-range-start').value='0:00';document.getElementById('imp-range-end').value='1:00';document.getElementById('imp-range-add').onclick();
 document.getElementById('imp-range-start').value='2:00';document.getElementById('imp-range-end').value='4:00';document.getElementById('imp-range-add').onclick();
 check(c.imp.ranges==='0:00-1:00, 2:00-4:00','range builder appends both ranges');
 check(document.querySelectorAll('.imp-clip').length===2,'individual clips rendered');
 check(document.getElementById('imp-rsum').textContent.includes('3:00 of 10:00'),'selected duration displayed');
 c.imp.audio=new File(['dummy'],'test.wav',{type:'audio/wav'});c.imp.audioUrl='blob:test';
 c.impDecodeMono=async()=>({mono:new Float32Array(600*8000).fill(.1),rate:8000});
 await c.impAudioImport(false);
 check(c.imp.view==='review','selected clips open review');
 check(calls.filter(x=>x.path==='/transcribe').length===3,'only three selected pieces transcribed');
 check(calls.filter(x=>x.path==='/transcribe'||x.path==='/analyze').every(x=>x.model==='gemini-4-argon'&&x.allowFallback===false),'selected model forwarded on all AI requests');
 check(document.querySelectorAll('.imp-rangediv').length===2,'gaps marked in review');
 check(c.imp.turns.at(-1).startSeconds===120&&c.imp.turns.at(-1).endSeconds===240,'original clip bounds retained');
 document.querySelector('[data-feedback]').onclick();
 check(c.imp.view==='feedback'&&!!document.getElementById('fb-better'),'Agent feedback opens directly');
 const ta=document.getElementById('fb-better');ta.value='A better opening';ta.oninput();
 document.getElementById('fb-why').value='Be specific';document.getElementById('fb-why').oninput();
 document.querySelector('[data-listen]').onclick({stopPropagation(){}});
 const player=document.getElementById('imp-player');
 check(player.currentTime===0,'coaching playback starts at section start');
 player.currentTime=60;player.ontimeupdate();
 check(player.testPaused,'playback stops before skipped gap');
 document.getElementById('fb-save').onclick();
 check(c.imp.turns[0].fb.better==='A better opening','feedback kept');
 document.getElementById('fb-back').onclick();
 check(document.querySelector('[data-ttext]').value==='Hello there','feedback leaves original transcript intact');
 const text=document.querySelector('[data-ttext]');text.value='Corrected transcript';text.oninput();
 check(c.imp.turns[0].text==='Corrected transcript','review text editable');
 document.getElementById('imp-create').onclick();
 check(c.ed.openingScript==='A better opening','better opening goes to scenario editor');
 check(c.ed.steps[0].coach.includes('Corrected transcript'),'opening original retained as coaching note');
 console.log(checks+' DOM flow checks passed (simulated audio decode / API).');
})().catch(e=>{console.error(e);process.exit(1)});
