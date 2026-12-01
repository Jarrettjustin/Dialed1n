import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const page = fs.readFileSync(new URL('../training/index.html', import.meta.url), 'utf8');
const ui = fs.readFileSync(new URL('../training/ui.js', import.meta.url), 'utf8');
const scripts = Array.from(page.matchAll(/<script(?:[^>]*)>([\s\S]*?)<\/script>/g), m => m[1]);
const appScript = scripts.find(script => script.includes('Agent-first call rehearsal'));
assert.ok(appScript, 'employee practice script is present');

const appNode = {innerHTML: ''};
const whoNode = {textContent: ''};
const nodes = {app: appNode, who: whoNode};
const sandbox = {
  console,
  location: {hash:'#calling',search:''},
  history: {replaceState(){}},
  window: {TCReady: {then(){}}, addEventListener(){}, speechSynthesis: {getVoices(){}}},
  document: {getElementById: id => nodes[id] || {}, querySelectorAll: () => []},
  Audio: function Audio(){},
  setTimeout, clearTimeout
};
vm.createContext(sandbox);
vm.runInContext(ui, sandbox, {filename:'ui.js'});
sandbox.TCIcon = sandbox.window.TCIcon;
sandbox.TCWave = sandbox.window.TCWave;
vm.runInContext(appScript, sandbox, {filename:'training/index.html'});

sandbox.me = {name:'Justin Jarrett'};
sandbox.scenarios = [
  {id:'full-one',title:'1',category:'Full call',description:'Original full-call drill',steps:Array.from({length:11},()=>({}))},
  {id:'mario',title:'Mario OTP / 6MIP / Finance',category:'Full call',description:'Finance conversation practice',steps:Array.from({length:9},()=>({}))},
  {id:'objection',title:'I need to think about it',category:'Objections',description:'Handling hesitation',steps:[{},{}]},
  {id:'closing',title:'Booking the follow-up',category:'Closing',description:'Real-world follow-up',steps:[{}]}
];
sandbox.doneIds = ['mario'];

function home(track) {
  sandbox.activeTrack = track;
  vm.runInContext('renderHome()', sandbox);
  return appNode.innerHTML;
}

let output = home('calling');
assert.match(output, /Training today\./);
assert.match(output, /Mario OTP \/ 6MIP \/ Finance/);
assert.match(output, /12 agent responses/);
assert.match(output, /Completed/);
assert.doesNotMatch(output, /Handling hesitation/);

output = home('objections');
assert.match(output, /Answer Their Objection with a Conversation/);
assert.match(output, /I need to think about it/);
assert.doesNotMatch(output, /Mario OTP/);

output = home('scenarios');
assert.match(output, /Choose Your Scenario/);
assert.match(output, /Booking the follow-up/);
assert.doesNotMatch(output, /I need to think about it/);

assert.match(page, /id="signout"/);
assert.match(page, /id="hubAvatar"/);
assert.match(page, /data-track="objections"/);
assert.match(page, /data-track="scenarios"/);

if (process.argv.includes('--preview')) {
  const dashboard = home('calling');
  const head = page.slice(0, page.indexOf('</head>') + '</head>'.length);
  const body = page.slice(page.indexOf('<body'), page.indexOf('<script src="ui.js"'));
  const previewBody = body.replace(/(<main id="app" class="employee-content">)[\s\S]*?(<\/main>)/, (_,open,close) => open + dashboard + close);
  fs.writeFileSync(new URL('../training/hub-preview.html', import.meta.url), head + '\n' + previewBody + '\n</body></html>');
  console.log('Wrote static employee dashboard preview.');
}

console.log('17 employee dashboard and category checks passed.');
