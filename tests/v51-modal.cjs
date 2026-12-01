/* v51 — CRM pop-up windows open above the Dialed1n top bar and sidebar.
   Run: node tests/v51-modal.cjs */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FAKE = path.join(__dirname, "fake-firebase-v49");
const OUT = path.join(require("node:os").tmpdir(), "v51-shots"); fs.mkdirSync(OUT, { recursive: true });
const T = {".html":"text/html",".js":"application/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".png":"image/png"};
let passed = 0, failed = 0; const check = (c, m) => { if (c) { passed++; console.log("  ok  ", m); } else { failed++; console.log("  FAIL", m); } };
(async () => {
  const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, {"Content-Type": T[path.extname(f)] || "application/octet-stream"}); fs.createReadStream(f).pipe(s); }).listen(0);
  const base = "http://127.0.0.1:" + srv.address().port, b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.addInitScript(() => {
    window.__USER = { uid: "mgr1", email: "justin@dialed1n.com", displayName: "Justin Jarrett" };
    window.__DB = { "users/mgr1": { role: "employer", teamId: "409D-37M-1W6A-A791", name: "Justin Jarrett", status: "active" }, "teams/409D-37M-1W6A-A791": { name: "New Co" } };
    localStorage.setItem("d1_build", "t");
    if (!sessionStorage.getItem("s")) { sessionStorage.setItem("s", "1");
      localStorage.setItem("teamflow_crm_state_v1::mgr1", JSON.stringify({ teamId: "409D-37M-1W6A-A791", contacts: [], tasks: [], inbox: [], activity: [], docSubs: [],
        chiefAim: { aims: [{ id: "a1", title: "Grow Agent Headcount", status: "active", health: "ontrack", targetDate: "2026-10-31", purpose: "Build sales capacity.", keyResult: "100 agents", managers: ["David Wilson"], metrics: null, objectives: [], createdAt: Date.now() }] } })); }
  });
  await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.request().resourceType() === "script" ? r.fulfill({ contentType: "application/javascript", body: "" }) : r.abort());
  await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/, r => { const m = r.request().url().match(/(firebase-[a-z]+\.js)/); r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(FAKE, m[1])) }); });
  await c.route(/d1-build\.json/, r => r.fulfill({ contentType: "application/json", body: '{"build":"t"}' }));
  const p = await c.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto(base + "/hiring/employer/#notes"); await p.waitForTimeout(3500);
  const btn = await p.$("button:has-text('Edit Chief Aim')");
  check(!!btn, "Edit Chief Aim button is there");
  await btn.scrollIntoViewIfNeeded(); await btn.click(); await p.waitForTimeout(600);
  const r = await p.evaluate(() => {
    const m = document.querySelector(".overlay .modal"), h = m && m.querySelector(".modal-head h3"), lab = m && m.querySelector(".label");
    const box = m.getBoundingClientRect(), hb = h.getBoundingClientRect(), lb = lab.getBoundingClientRect();
    const top = document.elementFromPoint(hb.left + 5, hb.top + hb.height / 2), left = document.elementFromPoint(lb.left + 3, lb.top + lb.height / 2);
    return { left: box.left, right: box.right, title: h.textContent, titleOnTop: m.contains(top), labelOnTop: m.contains(left), label: lab.textContent };
  });
  check(r.title === "Edit Chief Aim" && r.titleOnTop, "the window's title is visible, not under the top bar");
  check(r.labelOnTop && r.label === "Chief Aim Title *", "the left edge (\"Chief Aim Title *\") is visible, not under the sidebar");
  check(r.left >= 0 && r.right <= 1440, "the whole window fits on screen (" + Math.round(r.left) + "–" + Math.round(r.right) + ")");
  await p.screenshot({ path: OUT + "/edit-chief-aim.png" });
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs[0] : ""));
  await b.close(); srv.close();
  console.log(passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
