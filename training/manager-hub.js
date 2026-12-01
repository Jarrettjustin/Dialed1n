/* Manager training hub. Uses the existing importer, editor and team store. */
TCIcon.search = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 7 7"/></svg>';
var hubTrack = 'full', hubSearch = '';
function managerTopbar() {
  var workspace = !!(imp || ed);
  return '<header class="manager-top"><img src="dialed1n-logo.svg?v=21" alt="Dialed1n" class="top-logo">' +
    (workspace ? '<div class="manager-search-wrap"><label class="manager-search">' + TCIcon.search + '<input id="hub-search" placeholder="Search training content, agents, or scenarios..." value="' + esc(hubSearch) + '" aria-label="Search training content"></label><div id="hub-search-results" hidden></div></div>' : '<span class="spacer"></span>') +
    '<span class="dashboard-badge">' + (workspace ? 'TRAINING' : 'MANAGER') + ' DASHBOARD</span>' +
    '<div class="manager-identity"><span class="av">' + esc(initials(me.name)) + '</span><div><b>' + esc(me.name) + '</b><small>Manager account</small></div></div><button id="top-signout">Log out</button></header>';
}
function managerRailCard() {
  return '<aside class="manager-rail-card"><div class="hub-eyebrow">' + (imp || ed ? 'THE DIALED1N METHOD' : 'STRONGER TEAMS<br>WIN TOMORROW') + '</div><h3>' +
    (imp || ed ? 'Train today.<br>Win tomorrow.' : 'Better practice.<br>Higher performance.') + '</h3><p>' +
    (imp || ed ? 'Real conversations. Stronger responses. Better every day.' : 'Help your team master conversations, build confidence, and drive real results.') + '</p></aside>';
}
function managerHowItWorks() {
  var steps = [['Upload a real call','MP3, WAV, or M4A files up to 200 MB.'],['AI transcribes & separates speakers','Identifies agent and customer lines using advanced AI.'],['Review & edit','Make any changes before creating your scenario.'],['Publish for training','Agents can practice and record their responses.']];
  return '<aside class="create-aside"><div class="how-it-works"><h2>How it works</h2><ol>' + steps.map(function(s,i){return '<li><span>' + (i+1) + '</span><div><b>' + s[0] + '</b><p>' + s[1] + '</p></div></li>';}).join('') + '</ol></div><div class="aside-blank" aria-hidden="true"></div></aside>';
}
function hubScenarioMatch(s) {
  var c = String(s.category || '').toLowerCase();
  var track = hubTrack === 'objections' ? c === 'objections' : hubTrack === 'full' ? c === 'full call' : c !== 'full call' && c !== 'objections';
  return track && (!hubSearch || (s.title + ' ' + s.description + ' ' + c).toLowerCase().includes(hubSearch.toLowerCase()));
}
function hubPaintLibrary() {
  var host = el('hub-library'); if (!host) return;
  var list = scenarios.filter(hubScenarioMatch);
  host.innerHTML = '<div class="library-tools"><h2>Saved practice sets</h2><button class="btn ghost" id="newsc">' + TCIcon.plus + 'Create New Scenario</button></div>' +
    (list.length ? list.map(scRow).join('') : '<div class="panel"><div class="empty">No practice sets in this category yet.</div></div>') +
    (!scenarios.length ? '<button class="btn ghost" id="starter">Add four starter scenarios</button>' : '');
  el('newsc').onclick = newScenario;
  if(el('starter')) el('starter').onclick = importStarter;
  host.querySelectorAll('[data-act]').forEach(function(b){b.onclick=function(){var id=b.getAttribute('data-sc'), act=b.getAttribute('data-act');if(act==='edit')editScenario(id);if(act==='pub')togglePublish(id);if(act==='del')removeScenario(id);if(act==='finish')openImportFinish(id);};});
}
function renderContent(main) {
  main.innerHTML = '<div class="training-hub"><div class="hub-eyebrow training-breadcrumb">TRAINING / MANAGER</div><h1>Hi ' + esc(String(me.name || 'there').split(' ')[0]) + ' 👋</h1><p class="hub-intro">Sharpen your team’s skills. Stronger conversations. Higher performance.</p>' +
    '<section class="training-hero"><div class="hero-copy"><div class="hub-eyebrow">● TEAM TRAINING HUB</div><h2>Training today.<br><span>A stronger tomorrow.</span></h2><p>Help your team master the conversations that matter and build<br class="desktop-break"> real confidence — one practice session at a time.</p></div><div class="hero-fallback" aria-hidden="true">' + TCIcon.head + '</div></section>' +
    '<div class="practice-label"><span class="hub-eyebrow">PRACTICE LIBRARY</span><span class="practice-count">' + scenarios.length + ' practice sets</span></div><div class="practice-tabs" role="tablist" aria-label="Practice category">' +
    [['full','Full Call','head'],['scenarios','Different Scenarios','speak'],['objections','Objections','circleCheck']].map(function(t){return '<button role="tab" aria-selected="' + (hubTrack===t[0]) + '" data-track="' + t[0] + '" class="' + (hubTrack===t[0]?'active':'') + '">' + TCIcon[t[2]] + t[1] + '</button>';}).join('') + '</div><div class="workflow-cards">' +
    hubWorkflowCard('clone','Clone a Top Employee','Upload a winning call recording to generate an interactive AI roleplay scenario for new hires.','Start practice','speak') +
    hubWorkflowCard('coach','Coach &amp; Critique a Call','Upload an employee’s call to log manager feedback, pinpoint missed opportunities, and write how to improve.','Start coaching','users') +
    '</div><section id="hub-library" class="hub-library"></section></div>';
  main.querySelectorAll('[data-track]').forEach(function(b){b.onclick=function(){hubTrack=b.getAttribute('data-track');render();};b.onkeydown=function(e){if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;e.preventDefault();var tracks=['full','scenarios','objections'];hubTrack=tracks[(tracks.indexOf(hubTrack)+(e.key==='ArrowRight'?1:2))%3];render();main.querySelector('[data-track="'+hubTrack+'"]').focus();};});
  main.querySelectorAll('[data-workflow]').forEach(function(b){b.onclick=function(){openImport();};});
  hubPaintLibrary();
}
function hubWorkflowCard(id,title,description,label,icon) {
  return '<article class="workflow-card"><span class="workflow-icon">' + TCIcon[icon] + '</span><h2>' + title + '</h2><p>' + description + '</p><div class="workflow-actions"><button class="upload-link" data-workflow="' + id + '">' + TCIcon.upload + 'Upload call recording</button><button class="btn" data-workflow="' + id + '">' + label + '<span>→</span></button></div></article>';
}
function hubSearchResults() {
  var q = hubSearch.trim().toLowerCase(), host = el('hub-search-results');
  if (!host) return;
  host.hidden = !q;
  if (!q) return;
  var matches = scenarios.filter(function(s){return (s.title + ' ' + (s.description || '')).toLowerCase().includes(q);}).map(function(s){return {id:s.id,type:'scenario',title:s.title};})
    .concat(subs.filter(function(s){return (s.name + ' ' + s.scenarioTitle).toLowerCase().includes(q);}).map(function(s){return {id:s.id,type:'submission',title:s.name + ' — ' + s.scenarioTitle};})).slice(0,6);
  host.innerHTML = matches.length ? matches.map(function(m){return '<button data-result="' + esc(m.id) + '" data-kind="' + m.type + '">' + esc(m.title) + '</button>';}).join('') : '<p>No training content or agents found.</p>';
  host.querySelectorAll('[data-result]').forEach(function(b){b.onclick=function(){
    if (ed && !confirmLeaveEditor()) return;
    if (imp && !confirmLeaveImport()) return;
    hubSearch = '';
    if (b.getAttribute('data-kind') === 'submission') {openSub=find(subs,b.getAttribute('data-result'));tab='subs';render();}
    else {tab='content';editScenario(b.getAttribute('data-result'));}
  };});
}
