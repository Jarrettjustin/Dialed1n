const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const base=path.join(__dirname,'../training');
const html=fs.readFileSync(path.join(base,'manager.html'),'utf8');
const script=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes('function deleteStep('))[1];
const nodes={app:{addEventListener(){}},'newsc':{},'hub-library':{innerHTML:'',querySelectorAll(){return[];}}};
const c=vm.createContext({console,document:{getElementById:id=>nodes[id]||null,addEventListener(){}},window:{TCReady:{then(){}},addEventListener(){},scrollTo(){}},localStorage:{getItem(){return null;}},Store:{me(){return{teamId:'test'};}},location:{search:'',hash:''},setTimeout,clearTimeout});
vm.runInContext(fs.readFileSync(path.join(base,'ui.js'),'utf8'),c);
c.TCIcon=c.window.TCIcon;c.TCWave=c.window.TCWave;
vm.runInContext(script,c);
vm.runInContext(fs.readFileSync(path.join(base,'import-call.js'),'utf8'),c);
vm.runInContext(fs.readFileSync(path.join(base,'manager-hub.js'),'utf8'),c);
assert.equal(c.tab,'content','manager enters the new training hub');
c.me={name:'Taylor Manager'};
c.scenarios=[{id:'full',title:'Whole call',category:'Full call',steps:[]},{id:'obj',title:'Not interested',category:'Objections',steps:[]},{id:'other',title:'Opening',category:'Openings',steps:[]}];
for(const [track,id] of [['full','full'],['objections','obj'],['scenarios','other']]) {c.hubTrack=track;assert.deepEqual(Array.from(c.scenarios.filter(c.hubScenarioMatch),s=>s.id),[id]);}
c.hubSearch='not interested';c.hubTrack='objections';assert.equal(c.scenarios.filter(c.hubScenarioMatch).length,1);c.hubSearch='absent';assert.equal(c.scenarios.filter(c.hubScenarioMatch).length,0);c.hubSearch='';
const buttons=Array.from({length:4},()=>({}));
const main={innerHTML:'',querySelectorAll(s){return s==='[data-workflow]'?buttons:[];}};
c.render=()=>{};c.renderContent(main);
assert.match(main.innerHTML,/Hi Taylor/);assert.match(main.innerHTML,/Clone a Top Employee/);assert.match(main.innerHTML,/Coach &amp; Critique a Call/);assert.equal((main.innerHTML.match(/data-workflow=/g)||[]).length,4);
for(const b of buttons){c.imp=null;b.onclick();assert.equal(c.imp.view,'form');assert.equal(c.imp.title,'');assert.equal(c.tab,'content');}
assert.match(c.managerHowItWorks(),/200 MB/);
console.log('Manager hub entry, all four workflow links, category filters and personalized greeting passed.');
