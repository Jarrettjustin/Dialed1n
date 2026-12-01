/* v51 — a new Team ID starts empty, and sample items are removed from teams
   that already picked them up (TrueCare's original team is left alone).
   Firebase is faked; the CRM runs on this browser's saved copy.
   Run: node tests/v51-new-team.cjs */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FAKE = path.join(__dirname, "fake-firebase-v49");
const T = {".html":"text/html",".js":"application/javascript",".css":"text/css",".json":"application/json"};
let passed = 0, failed = 0; const check = (c, m) => { if (c) { passed++; console.log("  ok  ", m); } else { failed++; console.log("  FAIL", m); } };
const KEY = "teamflow_crm_state_v1::mgr1";
const now = Date.now();
const contact = (f, l, npn) => ({ id: "c-" + f + l + npn, firstName: f, lastName: l, npn, phone: "", email: "", workEmail: "", hired: "yes", customFields: [], notes: [], progress: {}, createdAt: now });
const task = (title, assignee, assignedBy) => ({ id: "t-" + title, title, category: "newhires", assignee, assignedBy, priority: "medium", status: "notstarted", notif: "manager", comments: 0, completedAt: null, managerId: "", subtitle: "", note: "", createdAt: now, dueAt: now + 864e5 });
const q = (id, subject, src) => ({ id, cat: "managers", emp: "Someone", type: "question", topic: "ACA", subject, body: "x", at: now, assigned: "", status: "needsresponse", completedBy: "", completedAt: 0, reply: "", replies: [], activity: [], ...(src ? { src } : {}) });
const aim = (title, purpose) => ({ id: "a-" + title, title, status: "active", health: "ontrack", targetDate: "2026-12-31", purpose, keyResult: "", managers: [], metrics: null, objectives: [], createdAt: now });
const OLD = {
  contacts: [contact("Allen", "White", "11223344"), contact("Kimberlee", "Baker", "22334455"), contact("Eric", "Wright", "88990011"), contact("Allen", "White", "55501234"), contact("Maria", "Lopez", "77700011")],
  tasks: [task("Submit NPN", "John O'Rourke", "Olivia Carter"), task("Welcome call", "Barbara Martey", "Olivia Carter"), task("Submit NPN", "Maria Lopez", "Justin Jarrett")],
  inbox: [q("q1", "Carrier invitation missing"), q("m6", "Client CRM access"), q("q1", "Carrier invitation missing", "truecare"), q("zz9", "Real question from Maria")],
  chiefAim: { aims: [aim("Get More Funding", "Increase capital to fuel growth, scale operations, and invest in our team and technology."), aim("Get More Funding", "Our own funding goal"), aim("Hire 20 agents", "Ours")] },
  activity: [], docSubs: []
};
(async () => {
  const srv = http.createServer((qq, s) => { let p = decodeURIComponent(qq.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, {"Content-Type": T[path.extname(f)] || "application/octet-stream"}); fs.createReadStream(f).pipe(s); }).listen(0);
  const base = "http://127.0.0.1:" + srv.address().port, b = await chromium.launch();
  async function open(team, saved) {
    const c = await b.newContext({ viewport: { width: 1440, height: 1000 } });
    await c.addInitScript(([team, saved, KEY]) => {
      window.__USER = { uid: "mgr1", email: "justin@dialed1n.com", displayName: "Justin Jarrett" };
      window.__DB = { "users/mgr1": { role: "employer", teamId: team, name: "Justin Jarrett", status: "active" }, ["teams/" + team]: { name: "New Co" } };
      if (saved && !sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem(KEY, JSON.stringify(Object.assign({ teamId: team }, saved))); }
    }, [team, saved, KEY]);
    await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.request().resourceType() === "script" ? r.fulfill({ contentType: "application/javascript", body: "" }) : r.abort());
    await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/, r => { const m = r.request().url().match(/(firebase-[a-z]+\.js)/); r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(FAKE, m[1])) }); });
    await c.route(/d1-build\.json/, r => r.fulfill({ contentType: "application/json", body: '{"build":"t"}' }));
    const p = await c.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
    await p.addInitScript(() => { try { localStorage.setItem("d1_build", "t"); } catch (e) {} });
    await p.goto(base + "/hiring/employer/#dashboard"); await p.waitForTimeout(3500);
    const st = await p.evaluate(K => JSON.parse(localStorage.getItem(K) || "null"), KEY);
    return { c, p, st, errs };
  }
  const names = st => (st.contacts || []).map(x => x.firstName + " " + x.lastName + " " + x.npn);

  console.log("Brand-new team, nothing saved in this browser");
  let { c, p, st, errs } = await open("409D-37M-1W6A-A791", null);
  check(st && st.contacts.length === 0, "no sample people (" + (st && st.contacts.length) + ")");
  check(st && st.tasks.length === 0, "no sample tasks / calendar items (" + (st && st.tasks.length) + ")");
  check(st && st.inbox.length === 0, "no sample questions (" + (st && st.inbox.length) + ")");
  check(st && st.chiefAim && st.chiefAim.aims.length === 0, "no sample Chief Aim");
  check(st && st.workflow && st.workflow.steps.length > 0, "onboarding steps are still set up");
  for (const h of ["#onboarding", "#tasks", "#calendar"]) { await p.goto(base + "/hiring/employer/" + h); await p.waitForTimeout(1200); }
  const txt = await p.evaluate(() => document.body.innerText);
  check(!/Allen White|Kimberlee Baker|Jordan Wells|Get More Funding|Submit NPN/.test(txt), "none of the sample names show on the pages");
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs[0] : ""));
  await c.close();

  console.log("Team that already picked up the samples");
  ({ c, p, st, errs } = await open("409D-37M-1W6A-A791", OLD));
  const n = names(st);
  check(!n.includes("Allen White 11223344") && !n.includes("Kimberlee Baker 22334455") && !n.includes("Eric Wright 88990011"), "sample people removed");
  check(n.includes("Allen White 55501234") && n.includes("Maria Lopez 77700011"), "real people kept, even one named Allen White");
  const tk = st.tasks.map(x => x.title + "/" + x.assignee);
  check(tk.length === 1 && tk[0] === "Submit NPN/Maria Lopez", "sample tasks removed, real task with the same title kept (" + tk.join(", ") + ")");
  const ib = st.inbox.map(x => x.id + (x.src ? "*" : ""));
  check(ib.sort().join(",") === "q1*,zz9", "sample questions removed, employee questions kept (" + ib.join(",") + ")");
  const am = st.chiefAim.aims.map(x => x.title + "/" + x.purpose);
  check(am.length === 2 && am.includes("Get More Funding/Our own funding goal") && am.includes("Hire 20 agents/Ours"), "sample Chief Aim removed, real aims kept (" + am.length + ")");
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs[0] : ""));
  await c.close();

  console.log("TrueCare's original team is left alone");
  ({ c, p, st, errs } = await open("409D-37M-1W6A-A79", OLD));
  check(st.contacts.length === 5 && st.tasks.length === 3 && st.inbox.length === 4 && st.chiefAim.aims.length === 3, "nothing removed");
  await c.close();

  await b.close(); srv.close();
  console.log(passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
