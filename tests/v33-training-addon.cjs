/* v33 — netlify/lib/legacy/training-addon.cjs with in-memory Firebase Admin. */
const assert = require("node:assert/strict");
const fn = require("../netlify/lib/legacy/training-addon.cjs");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
function col(store) { return name => ({ doc: id => ({
  get: async () => ({ exists: !!(store[name] || {})[id], data: () => store[name][id] }),
  set: async v => { (store[name] = store[name] || {})[id] = v; } }) }); }
function fake(hUsers, tAuthUsers, tProfiles) {
  const hs = { users: hUsers }, ts = { users: Object.assign({}, tProfiles) }, tAuth = Object.assign({}, tAuthUsers);
  let seq = 0;
  return { ts, tAuth, s: {
    hiringAuth: { verifyIdToken: async t => { if (!t.startsWith("h-")) throw new Error("bad"); return { uid: t, email: hUsers[t] && hUsers[t].email }; } },
    hiringDb: { collection: col(hs) },
    trainingAuth: {
      getUserByEmail: async e => { const u = Object.values(tAuth).find(x => x.email === e); if (!u) { const er = new Error("nf"); er.code = "auth/user-not-found"; throw er; } return u; },
      createUser: async u => { const uid = "t" + (++seq); tAuth[uid] = Object.assign({ uid }, u); return tAuth[uid]; },
      createCustomToken: async uid => "ct:" + uid
    },
    trainingDb: { collection: col(ts) } } };
}
const call = (s, tok) => fn._handle({ httpMethod: "POST", headers: { authorization: "Bearer " + tok }, body: "{}" }, s)
  .then(r => ({ status: r.statusCode, body: JSON.parse(r.body) }));
(async () => {
  let f = fake({ "h-a": { email: "a@x.test", role: "employer", teamId: "H1", name: "Ann Boss", trainingAddon: true },
                 "h-b": { email: "b@x.test", role: "agent", teamId: "H1", name: "Bo Rep" },
                 "h-c": { email: "c@x.test", role: "agent", teamId: "H1", trainingAddon: true, status: "disabled" },
                 "h-d": { email: "d@x.test", role: "agent", teamId: "H1", name: "Di", trainingAddon: true } },
               { old: { uid: "old", email: "d@x.test" } }, { old: { role: "employee", teamId: "OTHER" } });
  let r = await call(f.s, "h-a");
  ok(r.status === 200 && /^ct:t\d/.test(r.body.token), "add-on account gets a Training token");
  const p = f.ts.users[r.body.token.slice(3)];
  ok(p.role === "employer" && p.teamId === "H1" && p.email === "a@x.test", "Training profile: manager on the same company");
  const again = await call(f.s, "h-a");
  ok(again.body.token === r.body.token, "same Training login reused next time");
  ok((await call(f.s, "h-b")).status === 403, "no add-on → refused");
  ok((await call(f.s, "h-c")).status === 403, "disabled → refused");
  ok((await call(f.s, "h-d")).status === 409, "won't link a Training login from another company");
  ok((await call(f.s, "nope")).status === 401, "bad token refused");
  ok(fn._trainingRole("agent") === "employee" && fn._trainingRole("employer") === "employer", "role mapping");
  console.log(n + " Training add-on checks passed.");
})().catch(e => { console.error(e); process.exit(1); });
