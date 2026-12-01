/* v51 — sign-in safety: a new deploy signs everyone out; a browser signed in
   to Training and Hiring as two different people is signed out of both; the
   Unlock box refuses a second person; and none of it loops.
   Run: node tests/v51-session.cjs   (needs Playwright + Chromium) */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const FAKE = path.join(__dirname, "fake-firebase-v49");
const TK = "firebase:authUser:AIzaSyAKpe8-48NcyU3kdIXBTtTFcpoRGPfwHgo:[DEFAULT]", HK = "firebase:authUser:AIzaSyBgo05aEG-u1lhL14ruIUa2MZ-BMpnTa3E:[DEFAULT]";
const BUILD = JSON.parse(fs.readFileSync(path.join(ROOT, "d1-build.json"), "utf8")).build;
const T = {".html":"text/html",".js":"application/javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml",".webp":"image/webp",".json":"application/json"};
let passed = 0, failed = 0; const check = (c, m) => { if (c) { passed++; console.log("  ok  ", m); } else { failed++; console.log("  FAIL", m); } };
(async () => {
  const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, {"Content-Type": T[path.extname(f)] || "application/octet-stream"}); fs.createReadStream(f).pipe(s); }).listen(0);
  const base = "http://127.0.0.1:" + srv.address().port, b = await chromium.launch();
  async function ctx(user, db) {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 } });
    await c.addInitScript(([u, d]) => { window.__USER = u; window.__DB = d; }, [user, db]);
    await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.request().resourceType() === "script" ? r.fulfill({ contentType: "application/javascript", body: "window.marked={parse:s=>s};window.DOMPurify={sanitize:s=>s};" }) : r.abort());
    await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/, r => { const m = r.request().url().match(/(firebase-[a-z]+\.js)/); r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(FAKE, m[1])) }); });
    const p = await c.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
    const navs = []; p.on("framenavigated", f => { if (f === p.mainFrame()) navs.push(new URL(f.url()).pathname + new URL(f.url()).search); });
    await p.goto(base + "/privacy/"); // same origin, no guard: seed storage here
    return { c, p, errs, navs };
  }
  const seed = (p, o) => p.evaluate(([o, TK, HK]) => { localStorage.clear(); sessionStorage.clear();
    if (o.build) localStorage.setItem("d1_build", o.build);
    if (o.t) localStorage.setItem(TK, JSON.stringify({ uid: "t-" + o.t, email: o.t }));
    if (o.h) localStorage.setItem(HK, JSON.stringify({ uid: "h-" + o.h, email: o.h })); }, [o, TK, HK]);
  const emp = { uid: "emp1", email: "1example@gmail.com" }, empDb = { "users/emp1": { role: "agent", teamId: "409D-37M-1W6A-A79", name: "Example 1", status: "active" }, "teams/409D-37M-1W6A-A79": { name: "Dialed1n" } };

  console.log("Two different people (the bug you hit)");
  let { c, p, errs, navs } = await ctx({ uid: "h1", email: "justin@dialed1n.com" }, { "users/h1": { role: "employer", teamId: "409D-37M-1W6A-A791", name: "Justin Jarrett" } });
  await seed(p, { build: BUILD, t: "1example@gmail.com", h: "justin@dialed1n.com" });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(2500);
  check(new URL(p.url()).pathname === "/training/login.html", "sent to the sign-in page (" + new URL(p.url()).pathname + ")");
  check(await p.evaluate(() => /two different people/.test(document.getElementById("msg").textContent)), "explains why");
  check(await p.evaluate(([TK, HK]) => !localStorage.getItem(TK) && !localStorage.getItem(HK), [TK, HK]), "both sessions removed");
  check(!navs.some(n => n.indexOf("/hiring/employer/") === 0), "never opened the manager's CRM");
  const before = navs.length; await p.waitForTimeout(2000);
  check(navs.length === before, "no redirect loop on the sign-in page");
  await c.close();

  console.log("Same thing, sessions kept in IndexedDB");
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await seed(p, { build: BUILD });
  await p.evaluate(([TK, HK]) => new Promise(res => { const r = indexedDB.open("firebaseLocalStorageDb", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbase_key" });
    r.onsuccess = () => { const tx = r.result.transaction("firebaseLocalStorage", "readwrite"), st = tx.objectStore("firebaseLocalStorage");
      st.put({ fbase_key: TK, value: { uid: "t1", email: "1example@gmail.com" } }); st.put({ fbase_key: HK, value: { uid: "h1", email: "justin@dialed1n.com" } });
      tx.oncomplete = () => { r.result.close(); res(); }; }; }), [TK, HK]);
  await p.goto(base + "/training/index.html"); await p.waitForTimeout(2500);
  check(new URL(p.url()).pathname === "/training/login.html", "mismatch in IndexedDB also signs out");
  const left = await p.evaluate(([TK, HK]) => new Promise(res => { const r = indexedDB.open("firebaseLocalStorageDb");
    r.onsuccess = () => { const st = r.result.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage"); const a = st.get(TK), b2 = st.get(HK);
      b2.onsuccess = () => { res([!!a.result, !!b2.result]); r.result.close(); }; }; }), [TK, HK]);
  check(!left[0] && !left[1], "IndexedDB sessions removed");
  await c.close();

  console.log("New deploy");
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await seed(p, { build: "50.0.0-older-deploy", t: "1example@gmail.com", h: "1example@gmail.com" });
  await p.goto(base + "/training/index.html"); await p.waitForTimeout(2500);
  check(new URL(p.url()).pathname === "/training/login.html", "signed out after a redeploy");
  check(await p.evaluate(() => /just updated/.test(document.getElementById("msg").textContent)), "says Dialed1n was updated");
  check(await p.evaluate(b => localStorage.getItem("d1_build") === b, BUILD), "remembers the new deploy");
  check(await p.evaluate(([TK]) => !localStorage.getItem(TK), [TK]), "session removed");
  // next page load: same deploy, nobody signed in -> nothing happens
  const n0 = navs.length; await p.goto(base + "/training/login.html"); await p.waitForTimeout(2000);
  check(!navs.slice(n0).some(n => /signout=1/.test(n)), "second visit: no more sign-outs");
  await c.close();

  console.log("Nobody signed in, older deploy remembered");
  ({ c, p, errs, navs } = await ctx(null, {}));
  await seed(p, { build: "49-old" });
  await p.goto(base + "/training/login.html"); await p.waitForTimeout(2000);
  check(new URL(p.url()).search === "", "no sign-out redirect when nobody was signed in");
  check(await p.evaluate(b => localStorage.getItem("d1_build") === b, BUILD), "deploy remembered");
  await c.close();

  console.log("Normal case: one person in both");
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await seed(p, { build: BUILD, t: "1example@gmail.com", h: "1EXAMPLE@gmail.com " });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(2500);
  check(new URL(p.url()).pathname === "/hiring/employee/", "stays on the page");
  check(await p.evaluate(() => !document.documentElement.classList.contains("d1-checking")), "page shown");
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs[0] : ""));

  console.log("Unlock box refuses a second person");
  await p.evaluate(() => window.D1Access.unlock("training", "/training/index.html", "Training"));
  await p.fill("#d1u-email", "someone.else@gmail.com"); await p.fill("#d1u-pw", "x");
  await p.click(".d1u-go"); await p.waitForTimeout(600);
  check(await p.$eval(".d1u-msg", e => /same email you're signed in with \(1example@gmail.com\)/.test(e.textContent)), "asks for the same email");
  check(new URL(p.url()).pathname === "/hiring/employee/", "nothing signed in");
  await c.close();

  console.log("Training and Hiring signed in to two different companies");
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await c.addInitScript(() => { if (location.pathname === "/training/sso.html") window.__DB = Object.assign({}, window.__DB, { "users/emp1": { role: "agent", teamId: "OTHER-CO-1", status: "active" } }); });
  await seed(p, { build: BUILD, t: "1example@gmail.com", h: "1example@gmail.com" });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(3500);
  let ts = await p.evaluate(() => window.D1Access.status("training"));
  check(ts && ts.code === "othercompany", "Training from another company is signed out (" + JSON.stringify(ts).slice(0, 60) + ")");
  check(await p.evaluate(() => !!document.querySelector('.d1g[data-group="training"].locked')), "Training shows locked in the sidebar");
  await c.close();
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await seed(p, { build: BUILD, t: "1example@gmail.com", h: "1example@gmail.com" });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(3500);
  ts = await p.evaluate(() => window.D1Access.status("training"));
  check(ts && ts.ok === true, "same company: Training stays open");
  await c.close();
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await c.addInitScript(() => { window.__FAIL_PW = false; if (location.pathname === "/training/sso.html") window.__DB = Object.assign({}, window.__DB, { "users/emp1": { role: "agent", teamId: "OTHER-CO-1", status: "active" } }); });
  await seed(p, { build: BUILD, h: "1example@gmail.com" });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(2500);
  await p.evaluate(() => window.D1Access.unlock("training", "/training/index.html", "Training"));
  await p.fill("#d1u-email", "1example@gmail.com"); await p.fill("#d1u-pw", "Password123!");
  await p.click(".d1u-go"); await p.waitForTimeout(2000);
  const um = await p.$eval(".d1u-msg", e => e.textContent).catch(() => "");
  check(/different company/.test(um) && new URL(p.url()).pathname === "/hiring/employee/", "unlocking with another company's Training login is refused");
  await c.close();

  console.log("Hiring login with Training ticked: the box opens Training by itself");
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await c.route(/training-addon/, r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, token: "tok" }) }));
  await seed(p, { build: BUILD, h: "1example@gmail.com" });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(2500);
  await p.evaluate(() => window.D1Access.unlock("training", "/training/index.html", "Training")).catch(() => {});
  await p.waitForTimeout(2500);
  check(/\/training\//.test(p.url()) || navs.some(n => /\/training\/index\.html/.test(n)), "no Training password needed (" + new URL(p.url()).pathname + ")");
  await c.close();

  console.log("Unlock box starts with the signed-in person's email");
  ({ c, p, errs, navs } = await ctx(emp, empDb));
  await seed(p, { build: BUILD, h: "justin@dialed1n.com" });
  await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(1500);
  await p.evaluate(() => localStorage.setItem("d1_login_email_training", "1example@gmail.com"));
  await p.evaluate(() => window.D1Access.unlock("training", "/training/index.html", "Training"));
  await p.waitForTimeout(800);
  check(await p.$eval("#d1u-email", e => e.value) === "justin@dialed1n.com", "old remembered email replaced by the signed-in one");
  await c.close();

  console.log("Unlock Training with a Hiring login (Training add-on)");
  for (const [label, status, body, expect] of [
    ["add-on not ticked", 403, { code: "no-addon", error: "This account doesn't include the Training add-on." }, /tick Training for this account/],
    ["add-on not configured on Netlify", 503, { error: "The Training add-on isn't configured yet (TRAINING_FIREBASE_SERVICE_ACCOUNT is missing on Netlify)." }, /TRAINING_FIREBASE_SERVICE_ACCOUNT/]]) {
    ({ c, p, errs, navs } = await ctx(emp, empDb));
    await c.addInitScript(() => { window.__FAIL_PW = true; });
    let asked = 0;
    await c.route(/training-addon/, r => { asked++; r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }); });
    await seed(p, { build: BUILD, h: "1example@gmail.com" });
    await p.goto(base + "/hiring/employee/"); await p.waitForTimeout(2200);
    await p.evaluate(() => window.D1Access.unlock("training", "/training/index.html", "Training"));
    await p.waitForTimeout(1200);
    const early = await p.$eval(".d1u-msg", e => e.textContent);
    check(expect.test(early), label + ": the box says why as soon as it opens, before typing");
    await p.fill("#d1u-email", "1example@gmail.com"); await p.fill("#d1u-pw", "Password123!");
    await p.click(".d1u-go"); await p.waitForTimeout(1500);
    const m = await p.$eval(".d1u-msg", e => e.textContent);
    check(asked > 0 && expect.test(m), label + ": tries the add-on and says why (" + m.slice(0, 70) + ")");
    await c.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  await b.close(); srv.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
