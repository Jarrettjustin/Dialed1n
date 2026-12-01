import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const withoutImports = source => source.replace(/^import[\s\S]*?;\s*$/gm, '');
let checks = 0;
function check(test) { test(); checks++; }

// Combined site: website first, Login enters training.
const entry = read('index.html');
check(() => assert.match(entry, /Clone<\/span>/));
check(() => assert.match(entry, /<a class="btn small" href="training\/login\.html">Login/));
check(() => assert.doesNotMatch(entry, /http-equiv="refresh"|location\.replace\(/));

function firebaseHarness(profile) {
  const state = {redirects: [], failures: [], resolutions: [], reads: 0, signedOut: 0};
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {style:{}, classList:{remove(){}}, firstChild:{textContent:''}, value:'', checked:true});
    return elements.get(id);
  };
  const sandbox = {
    console, FIREBASE_CONFIG:{}, FB:{},
    initializeApp: () => ({}), getApps: () => [], getApp: () => ({}),
    getAuth: () => ({}), getFirestore: () => ({}), getStorage: () => ({}),
    onAuthStateChanged: (auth, callback) => state.authChanged = callback,
    getDoc: async () => { state.reads++; return {exists: () => !!profile, data: () => profile}; },
    doc: () => ({}), signOut: async () => state.signedOut++,
    setTimeout: callback => {state.timeout = callback; return 1;}, clearTimeout: () => {},
    location: {replace: path => state.redirects.push(path)},
    document: {getElementById: element},
    window: {__tcReject: error => state.failures.push(error), __tcResolve: context => state.resolutions.push(context)}
  };
  vm.createContext(sandbox);
  return {sandbox, state, element};
}
const store = withoutImports(read('training/store.js'));
let h = firebaseHarness(null);
vm.runInContext(store, h.sandbox);
await h.state.authChanged(null);
check(() => assert.deepEqual(h.state.redirects, ['login.html']));
check(() => assert.equal(h.state.reads, 0));
check(() => assert.equal(h.state.failures.length, 0));

h = firebaseHarness({role:'Manager', teamId:'team-a', name:'Manager'});
vm.runInContext(store, h.sandbox);
await h.state.authChanged({uid:'manager', email:'manager@example.test'});
check(() => assert.equal(h.state.resolutions[0].isStaff, true));
check(() => assert.equal(h.state.redirects.length, 0));
await h.state.authChanged(null);
check(() => assert.equal(h.sandbox.window.Store.me(), null));
check(() => assert.deepEqual(h.state.redirects, ['login.html']));

// Permission/profile failures remain visible instead of redirecting in a loop.
h = firebaseHarness({role:'employee', teamId:'team-a', status:'disabled'});
vm.runInContext(store, h.sandbox);
await h.state.authChanged({uid:'disabled'});
check(() => assert.equal(h.state.failures[0].code, 'disabled'));
check(() => assert.equal(h.state.redirects.length, 0));

// Both portal error handlers redirect legacy signed-out failures immediately.
for (const file of ['training/index.html', 'training/manager.html']) {
  const html = read(file);
  const body = html.match(/\}, function \(err\) \{([\s\S]*?)\n\}\);/)[1];
  const redirects = [], app = {innerHTML:'loading'};
  vm.runInNewContext('(function(err){' + body + '})({code:"signedout"})', {
    location:{replace:path => redirects.push(path)}, app, esc:String
  });
  check(() => assert.deepEqual(redirects, ['login.html']));
  check(() => assert.equal(app.innerHTML, 'loading'));
}

// A saved Firebase session still skips the form and routes according to role.
const login = read('training/login.html');
const loginModule = withoutImports(login.match(/<script type="module">([\s\S]*?)<\/script>/)[1]);
for (const [role, expected] of [['manager','manager.html'], ['employee','index.html']]) {
  h = firebaseHarness({role, teamId:'team-a'});
  vm.runInContext(loginModule, h.sandbox);
  h.state.authChanged({uid:'saved-user'});
  await new Promise(resolve => setImmediate(resolve));
  check(() => assert.deepEqual(h.state.redirects, [expected]));
  check(() => assert.equal(h.state.signedOut, 0));
}
h = firebaseHarness(null);
vm.runInContext(loginModule, h.sandbox);
h.state.authChanged(null);
check(() => assert.equal(h.element('page').style.display, 'grid'));
check(() => assert.equal(h.element('gate').style.display, 'none'));
check(() => assert.equal(h.state.redirects.length, 0));
check(() => assert.match(login, /CLONE YOUR BEST\. FASTER MASTERY\./));
check(() => assert.match(login, /Word for word\. Winning mindset\. Predictable results\./));
check(() => assert.match(login, /width: 216px; max-width: 100%/));
console.log(`${checks} entry and authentication checks passed.`);
