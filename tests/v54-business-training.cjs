/* v54 — Training add-on is decided by the business (teams/{id}.trainingAddon). */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fn = require("../netlify/lib/legacy/training-addon.cjs");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
function col(store) { return name => ({ doc: id => ({
  get: async () => ({ exists: !!(store[name] || {})[id], data: () => store[name][id] }),
  set: async v => { (store[name] = store[name] || {})[id] = v; } }) }); }
function fake(hUsers, hTeams) {
  const hs = { users: hUsers, teams: hTeams }, ts = { users: {} }, tAuth = {}; let seq = 0;
  return { s: {
    hiringAuth: { verifyIdToken: async t => ({ uid: t, email: hUsers[t].email }) },
    hiringDb: { collection: col(hs) },
    trainingAuth: {
      getUserByEmail: async e => { const u = Object.values(tAuth).find(x => x.email === e); if (!u) { const er = new Error("nf"); er.code = "auth/user-not-found"; throw er; } return u; },
      createUser: async u => { const uid = "t" + (++seq); tAuth[uid] = Object.assign({ uid }, u); return tAuth[uid]; },
      createCustomToken: async uid => "ct:" + uid },
    trainingDb: { collection: col(ts) } } };
}
const call = (s, tok) => fn._handle({ httpMethod: "POST", headers: { authorization: "Bearer " + tok }, body: "{}" }, s)
  .then(r => ({ status: r.statusCode, body: JSON.parse(r.body) }));
(async () => {
  const f = fake({
    "h-yes":  { email: "a@x.test", role: "agent",    teamId: "WITH",   name: "A" },             /* business has it, user has no tick */
    "h-no":   { email: "b@x.test", role: "employer", teamId: "WITHOUT", name: "B", trainingAddon: true }, /* old user tick, business says no */
    "h-old":  { email: "c@x.test", role: "agent",    teamId: "LEGACY", name: "C", trainingAddon: true }, /* team has no setting yet */
    "h-old2": { email: "d@x.test", role: "agent",    teamId: "LEGACY", name: "D" } },
    { WITH: { trainingAddon: true }, WITHOUT: { trainingAddon: false }, LEGACY: { name: "old team" } });
  ok((await call(f.s, "h-yes")).status === 200, "business with Training: every member gets in, no per-user tick needed");
  const no = await call(f.s, "h-no");
  ok(no.status === 403 && no.body.code === "no-addon", "business without Training: refused even with an old per-user tick");
  ok((await call(f.s, "h-old")).status === 200, "team with no setting yet: old per-user tick still works");
  ok((await call(f.s, "h-old2")).status === 403, "team with no setting yet: no tick, no Training");
  ok(fn._eligible("u", { teamId: "T", trainingAddon: false }, true).ok, "pure check: team true wins over user false");
  ok(!fn._eligible("u", { teamId: "T", trainingAddon: true }, false).ok, "pure check: team false wins over user true");

  /* the admin form */
  const html = fs.readFileSync(__dirname + "/../hiring/index.html", "utf8");
  const biz = html.slice(html.indexOf('id="bTitle"'), html.indexOf('id="coList"'));
  ok(/id="bTraining"/.test(biz), "Create Business Account has the Training checkbox");
  ok(!/id="nTraining"/.test(html), "Create New User no longer has it");
  ok(/trainingAddon: \$\("bTraining"\)\.checked/.test(html), "the checkbox is saved on the team record");
  ok(!/addonSel/.test(html), "no per-user Training toggle left in the Users table");
  ok(!/trainingAddon: training/.test(html), "new users are not given a per-user tick");

  /* the rules */
  const rules = fs.readFileSync(__dirname + "/../hiring/firestore.rules", "utf8");
  ok(/hNZS2wE88qPnSohTa4BfWbEkDPv2/.test(rules) && /EQI1dWuLdoRsG4XUdLS9xHrM5wh1/.test(rules), "both owners in the rules");
  ok(/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)/.test(rules), "users lookups use the full document path");
  ok(/get\('trainingAddon', false\)/.test(rules), "users cannot grant themselves Training");
  console.log("v54: " + n + " checks passed.");
})().catch(e => { console.error(e); process.exit(1); });
