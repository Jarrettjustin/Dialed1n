/* v32 — netlify/lib/legacy/hiring-accounts.cjs with an in-memory Firebase Admin. */
const assert = require("node:assert/strict");
const fn = require("../netlify/lib/legacy/hiring-accounts.cjs");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

function fake(users, teams) {
  const store = { users: Object.assign({}, users), teams: Object.assign({}, teams), crmState: {} };
  const authUsers = {}; let seq = 0;
  const FV = { serverTimestamp: () => "TS", arrayUnion: (...x) => ({ __union: x }) };
  const db = { collection: c => ({ doc: id => ({
    get: async () => ({ exists: !!store[c][id], data: () => store[c][id] }),
    set: async (v, o) => {
      const prev = (o && o.merge && store[c][id]) || {};
      const next = Object.assign({}, prev, v);
      if (v.contacts && v.contacts.__union) next.contacts = (prev.contacts || []).concat(v.contacts.__union);
      store[c][id] = next;
    } }) }) };
  const auth = {
    verifyIdToken: async t => { if (!t.startsWith("tok-")) throw new Error("bad"); return { uid: t.slice(4), email: t.slice(4) + "@x.test" }; },
    createUser: async u => { if (Object.values(authUsers).some(a => a.email === u.email)) { const e = new Error("dup"); e.code = "auth/email-already-exists"; throw e; } const uid = "new" + (++seq); authUsers[uid] = u; return { uid }; },
    deleteUser: async uid => { delete authUsers[uid]; }
  };
  return { services: { admin: { firestore: { FieldValue: FV } }, auth, db }, store, authUsers };
}
const call = (svc, tok, body) => fn._handle({ httpMethod: "POST", headers: { authorization: "Bearer " + tok }, body: JSON.stringify(body) }, svc)
  .then(r => ({ status: r.statusCode, body: JSON.parse(r.body) }));

(async () => {
  /* the live-sync case: employer whose team record is missing */
  let f = fake({ boss: { role: "employer", teamId: "6FC3-C6E3-430C-3FEF", name: "Justin Jarrett", company: "AffordaCare" } }, {});
  let r = await call(f.services, "tok-boss", { op: "repair-team" });
  ok(r.status === 200 && r.body.created === true, "missing team record is recreated");
  ok(f.store.teams["6FC3-C6E3-430C-3FEF"].ownerId === "boss" && f.store.teams["6FC3-C6E3-430C-3FEF"].name === "AffordaCare", "team record has owner and company");
  r = await call(f.services, "tok-boss", { op: "repair-team" });
  ok(r.body.created === false, "repair is a no-op when the team exists");

  /* create employee */
  r = await call(f.services, "tok-boss", { op: "create", firstName: "Amy", lastName: "Agent", email: "Amy@X.test", password: "secret1", role: "employee" });
  ok(r.status === 200 && r.body.ok, "employer creates an employee login");
  const u = f.store.users[r.body.uid];
  ok(u.role === "agent" && u.teamId === "6FC3-C6E3-430C-3FEF" && u.email === "amy@x.test", "employee stored like the admin console (role agent, caller's team)");
  ok(f.store.crmState["6FC3-C6E3-430C-3FEF"].contacts.length === 1, "employee added to New Hires");
  r = await call(f.services, "tok-boss", { op: "create", firstName: "Amy", lastName: "Again", email: "amy@x.test", password: "secret1" });
  ok(r.status === 409, "duplicate email refused");
  r = await call(f.services, "tok-boss", { op: "create", firstName: "Max", lastName: "Mgr", email: "max@x.test", password: "secret1", role: "manager", team: "OTHER-TEAM" });
  ok(r.status === 200 && f.store.users[r.body.uid].role === "employer" && f.store.users[r.body.uid].teamId === "6FC3-C6E3-430C-3FEF", "manager login lands on the caller's team, not a requested one");
  r = await call(f.services, "tok-boss", { op: "create", firstName: "A", lastName: "B", email: "a@x.test", password: "123" });
  ok(r.status === 400, "short password refused");

  /* who may call */
  f = fake({ emp: { role: "agent", teamId: "T1" }, off: { role: "employer", teamId: "T1", status: "disabled" }, lone: { role: "employer" } }, { T1: { name: "x" } });
  ok((await call(f.services, "tok-emp", { op: "create", firstName: "a", lastName: "b", email: "c@d.ee", password: "secret1" })).status === 403, "employees can't create logins");
  ok((await call(f.services, "tok-off", { op: "repair-team" })).status === 403, "disabled employer refused");
  ok((await call(f.services, "tok-lone", { op: "repair-team" })).status === 403, "employer without a team refused");
  ok((await call(f.services, "bogus", { op: "repair-team" })).status === 401, "bad token refused");
  ok(Object.keys(f.authUsers).length === 0, "nothing created by refused calls");
  console.log(n + " hiring account checks passed.");
})().catch(e => { console.error(e); process.exit(1); });
