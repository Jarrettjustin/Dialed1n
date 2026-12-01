const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = {window:{}};
vm.runInNewContext(fs.readFileSync('portal/d1-nav.js','utf8'),ctx);
const NAV=ctx.window.D1Nav;
function groups(html){return [...html.matchAll(/<div class="d1g ([^"]+)" data-group="([^"]+)">/g)].map(m=>({id:m[2],open:m[1].split(' ').includes('open')}));}
const cfg={role:'employee',current:'hiring',active:'step-1',training:true,open:null};
assert.deepEqual(groups(NAV.html(cfg)),[{id:'hiring',open:false},{id:'training',open:false}]);
assert.match(NAV.html(cfg),/aria-current="page"/);
assert.deepEqual(groups(NAV.html({...cfg,training:false})),[{id:'hiring',open:false}]);
assert.deepEqual(groups(NAV.html({role:'employee',current:'training'})),[{id:'hiring',open:false},{id:'training',open:true}]);
assert.deepEqual(groups(NAV.html({role:'manager',current:'hiring'})),[{id:'training',open:false},{id:'hiring',open:true}]);
const shell=fs.readFileSync('hiring/d1-hiring-shell.js','utf8');
const paint=shell.slice(shell.indexOf('  function paintRail()'),shell.indexOf('  /* Switch the original app'));
let previous=null;let rail={innerHTML:''};
const mock={NAV:{...NAV,bind(){}},MODE:'employee',rail,origTabs:()=>['Onboarding','Messages'],tabLabel:x=>x,activeId:()=> 'step-1',hasTraining:()=>true,msgMgmt:()=>true,$:()=>previous&&({getAttribute:()=>previous})};
vm.runInNewContext(paint+'\npaintRail();',mock);
assert.deepEqual(groups(rail.innerHTML),[{id:'hiring',open:false},{id:'training',open:false}]);
for(const id of ['hiring','training',null]){previous=id;vm.runInNewContext('paintRail()',mock);assert.equal(groups(rail.innerHTML).find(x=>x.open)?.id??null,id);}
console.log('v59: employee ordering, initial collapsed state, active page, add-on visibility, manager defaults and repaint preservation passed');
