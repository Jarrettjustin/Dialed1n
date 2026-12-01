/* v29 — combined Training + Hiring portal, end to end in a real browser.

   Firebase is replaced by tests/fake-firebase/* (same module URLs, sessions
   kept in localStorage per apiKey+app name like the real SDK), so this checks
   the plumbing that ties the two projects together without network access:

     1. One sign-in on /training/login.html signs into BOTH projects.
     2. Manager lands on Training; the shared sidebar shows Training + Hiring.
     3. Sidebar Hiring → Tasks opens the TeamFlow CRM on its Tasks tab, inside
        the Dialed1n header, already signed in.
     4. Sidebar Training → Agent Submissions goes back to the manager hub tab.
     5. Log out from Hiring ends BOTH sessions.
     6. A Hiring page opened while signed out sends you to the Dialed1n login
        and comes straight back after sign-in.
     7. A Hiring-only account is routed to Hiring.
     8. Employee: Training page shows the Onboarding group; it opens the
        onboarding portal inside the Dialed1n shell.
     9. Phone width: no horizontal scroll on the hiring page.

   Run: node tests/v29-combined.cjs   (needs Playwright + its Chromium) */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const FAKE = path.join(__dirname, "fake-firebase");
const TRAIN_KEY = "AIzaSyAKpe8-48NcyU3kdIXBTtTFcpoRGPfwHgo";
const HIRE_KEY = "AIzaSyBgo05aEG-u1lhL14ruIUa2MZ-BMpnTa3E";
const FIXTURE = {
  [TRAIN_KEY]: {
    accounts: { "justin@x.test": { uid: "t-justin", password: "pw1" }, "amy@x.test": { uid: "t-amy", password: "pw3" }, "trainonly@x.test": { uid: "t-only", password: "pw4" } },
    profiles: { "t-justin": { role: "manager", teamId: "T1", name: "Justin Jarrett" }, "t-only": { role: "manager", teamId: "T1", name: "Tara Only" }, "t-addon": { role: "employer", teamId: "H1", name: "Addie Addon" }, "t-amy": { role: "employee", teamId: "T1", name: "Amy Agent" } }
  },
  [HIRE_KEY]: {
    accounts: { "justin@x.test": { uid: "h-justin", password: "pw1" }, "hireonly@x.test": { uid: "h-only", password: "pw2" }, "amy@x.test": { uid: "h-amy", password: "pw3" }, "addon@x.test": { uid: "h-addon", password: "pw5" }, "justin@truecarehealths.co": { uid: "h-admin", password: "pw6" } },
    profiles: { "h-justin": { role: "employer", teamId: "", name: "Justin Jarrett" }, "h-only": { role: "employer", teamId: "", name: "Hana Only" }, "h-amy": { role: "employee", teamId: "", name: "Amy Agent" }, "h-addon": { role: "employer", teamId: "H1", name: "Addie Addon", trainingAddon: true }, "h-admin": { role: "admin", name: "Admin" } }
  }
};
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };

let passed = 0;
const check = (cond, msg) => { assert.ok(cond, msg); passed++; };

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0].split("#")[0]);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end("nf"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  const base = "http://127.0.0.1:" + server.address().port;

  const browser = await chromium.launch();
  async function ctx(viewport) {
    const c = await browser.newContext({ viewport: viewport || { width: 1440, height: 900 } });
    await c.addInitScript(f => { window.__FAKE = f; window.__FAKE.google = { email: "justin@x.test" }; }, FIXTURE);
    /* Later routes win in Playwright: block the network first, then serve
       the fake Firebase modules. */
    await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    await c.route(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/, (r) => {
      const name = r.request().url().match(/(firebase-[a-z]+\.js)/)[1];
      r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(FAKE, name), "utf8") });
    });
    return c;
  }
  const keys = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("fakeAuthUser:")).sort());
  const settle = (page, ms) => page.waitForTimeout(ms || 900);

  /* ---- 1-5: manager ---- */
  let c = await ctx(), page = await c.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(base + "/");
  await page.click('a[href="training/login.html"]');
  await page.waitForURL(/training\/login\.html/);
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "justin@x.test"); await page.fill("#pw", "pw1");
  await page.click("#signin");
  await page.waitForURL(/training\/manager\.html/);
  await settle(page);
  const ks = await keys(page);
  check(ks.length === 2 && ks.some(k => k.includes(TRAIN_KEY)) && ks.some(k => k.includes(HIRE_KEY)), "one sign-in creates both sessions: " + ks);
  check(await page.locator(".d1g[data-group=training].open .d1i.on").innerText() === "Training", "Training > Training is current");
  check(await page.locator(".d1g[data-group=hiring] .d1g-head").innerText() === "Hiring", "Hiring group present");
  check(!(await page.locator("text=YOUR MANAGEMENT HUB").count()), "old 'Your management hub' label is gone");

  await page.click(".d1g[data-group=hiring] .d1g-head");
  check(await page.locator(".d1g[data-group=hiring]").evaluate(e => e.classList.contains("open")), "Hiring expands");
  await page.click('.d1g[data-group=hiring] .d1i[data-item="Tasks"]');
  await page.waitForURL(/hiring\/employer\/#tasks/);
  await page.waitForSelector(".tf-root .side-item.active", { state: "attached", timeout: 15000 });
  await settle(page, 1500);
  check(!(await page.locator("#dm-gate").count()), "Hiring gate passed with the shared sign-in");
  check(/^Tasks/.test((await page.locator(".tf-root .side-item.active").textContent()).trim()), "TeamFlow switched to Tasks");
  check(await page.locator(".d1-rail .d1i.on").innerText() === "Questions", "Dialed1n sidebar shows Questions (Tasks tab)");
  check(await page.locator(".topbar").getAttribute("data-d1-crumb") === "HIRING / QUESTIONS", "breadcrumb HIRING / QUESTIONS");
  check(await page.locator(".tf-root > .side").evaluate(e => getComputedStyle(e).display) === "none", "TeamFlow's own sidebar hidden");
  check((await page.locator(".d1-top .d1-who b").innerText()) === "Justin Jarrett", "header shows the signed-in name");

  await page.click('.d1-rail .d1i[data-item="Dashboard"]');
  await settle(page);
  check(await page.locator(".content .page-title").getAttribute("data-d1-title") === "Hi Justin 👋", "dashboard greets by name");
  check(page.url().endsWith("#dashboard"), "URL follows the tab");

  await page.click(".d1-rail .d1g[data-group=training] .d1g-head");
  await page.click('.d1-rail .d1i[data-item="subs"]');
  await page.waitForURL(/manager\.html#subs/);
  await settle(page);
  check(await page.locator(".d1g[data-group=training] .d1i.on").innerText() === "Agent Submissions", "deep link opens Agent Submissions");

  await page.goto(base + "/hiring/employer/#notes");
  await page.waitForSelector(".tf-root .side-item.active", { state: "attached", timeout: 15000 });
  await settle(page, 1200);
  check(/^Notes/.test((await page.locator(".tf-root .side-item.active").textContent()).trim()), "#notes deep link");
  await page.click("#d1-out");
  await page.waitForURL(/training\/login\.html/);
  await page.locator("#email").waitFor({ state: "visible" });
  await settle(page, 1200);
  check((await keys(page)).length === 0, "Log out ends both sessions");

  /* ---- 6: hiring page while signed out ---- */
  await page.goto(base + "/hiring/employer/#documents");
  await page.waitForURL(/login\.html\?connect=hiring/);
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "justin@x.test"); await page.fill("#pw", "pw1");
  await page.click("#signin");
  await page.waitForURL(/hiring\/employer\/#documents/);
  await page.waitForSelector(".tf-root .side-item.active", { state: "attached", timeout: 15000 });
  await settle(page, 1200);
  check(await page.locator(".d1-rail .d1i.on").innerText() === "Documents", "returns to the Hiring page asked for");
  check(errors.length === 0, "no page errors: " + errors.join(" | "));
  await c.close();

  /* ---- 7: hiring-only account ---- */
  c = await ctx(); page = await c.newPage();
  await page.goto(base + "/training/login.html");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "hireonly@x.test"); await page.fill("#pw", "pw2");
  await page.click("#signin");
  await page.waitForURL(/hiring\/employer\//);
  check(true, "Hiring-only account opens Hiring");
  /* v31: Training shows locked; unlock it in place with a Training login */
  await page.waitForSelector('.d1-rail .d1g[data-group=training].locked', { state: "attached", timeout: 15000 });
  check(true, "Hiring-only: Training group is locked");
  await page.click(".d1-rail .d1g[data-group=training] .d1g-head");
  await page.waitForSelector("#d1-unlock");
  check(/Unlock Training Workspace/.test(await page.locator("#d1u-title").innerText()), "unlock box names Training");
  await page.fill("#d1u-email", "trainonly@x.test"); await page.fill("#d1u-pw", "wrong");
  await page.click(".d1u-go");
  await page.waitForFunction(() => /didn't work for Training/.test(document.querySelector(".d1u-msg").textContent));
  check(true, "wrong Training password is reported in the box");
  await page.fill("#d1u-pw", "pw4");
  await page.click(".d1u-go");
  await page.waitForURL(/training\/manager\.html/, { waitUntil: "commit", timeout: 15000 });
  await settle(page, 1500);
  check(!(await page.locator(".d1g.locked").count()), "after unlocking, both workspaces are open");
  /* wrong password everywhere */
  await page.goto(base + "/training/login.html?signout=1");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "nobody@x.test"); await page.fill("#pw", "zzz");
  await page.click("#signin");
  await page.waitForSelector("#msg.show");
  check(/incorrect/.test(await page.locator("#msg").innerText()), "bad credentials still say so");
  await c.close();

  /* ---- v38: sent to login from a Hiring page, Training-only login still opens Training ---- */
  c = await ctx(); page = await c.newPage();
  await page.goto(base + "/training/login.html?connect=hiring&next=%2Fhiring%2Femployer%2F%23directme");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "trainonly@x.test"); await page.fill("#pw", "pw4");
  await page.click("#signin");
  await page.waitForURL(/training\/manager\.html/);
  await page.waitForSelector('.d1g[data-group=hiring].locked', { state: "attached", timeout: 15000 });
  check(true, "Training login from a Hiring redirect opens Training, Hiring locked");
  await c.close();

  /* ---- 7b: training-only account: Hiring locked, unlock in place ---- */
  c = await ctx(); page = await c.newPage();
  await page.goto(base + "/training/login.html");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "trainonly@x.test"); await page.fill("#pw", "pw4");
  await page.click("#signin");
  await page.waitForURL(/training\/manager\.html/);
  await page.waitForSelector('.d1g[data-group=hiring].locked', { state: "attached", timeout: 15000 });
  check(true, "Training-only: Hiring group is locked");
  await page.click(".d1g[data-group=hiring] .d1g-head");
  await page.waitForSelector("#d1-unlock");
  check(await page.locator(".d1g[data-group=hiring] .d1g-lock").isVisible(), "sidebar says Hiring needs a separate login");
  check(/Unlock Hiring Workspace/.test(await page.locator("#d1u-title").innerText()), "unlock box names Hiring");
  await page.keyboard.press("Escape");
  check(!(await page.locator("#d1-unlock").count()), "Escape closes the box");
  await page.click(".d1g[data-group=hiring] .d1g-lock");
  await page.fill("#d1u-email", "hireonly@x.test"); await page.fill("#d1u-pw", "pw2");
  await page.click(".d1u-go");
  await page.waitForURL(/hiring\/employer\//, { waitUntil: "commit", timeout: 15000 });
  check(await page.evaluate(() => localStorage.getItem("d1_login_email_hiring")) === "hireonly@x.test", "Hiring email remembered for next time");
  await page.waitForSelector(".tf-root .side-item.active", { state: "attached", timeout: 15000 });
  await settle(page, 1500);
  check(!(await page.locator("#dm-gate").count()) && !(await page.locator(".d1g.locked").count()), "Hiring opened with no second page");
  await c.close();

  /* ---- v33: platform admin login → DirectMe admin screen ---- */
  c = await ctx(); page = await c.newPage();
  await page.goto(base + "/training/login.html");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "justin@truecarehealths.co"); await page.fill("#pw", "pw6");
  await page.click("#signin");
  await page.waitForSelector("#adminScreen.show");
  check(/DirectMe/.test(await page.locator(".adm-name").innerText()) && await page.locator("#admWho").innerText() === "justin@truecarehealths.co", "admin login shows the DirectMe admin screen");
  await page.click("#admGo");
  await page.waitForURL(/\/hiring\/$/);
  check(true, "Open the admin portal goes to /hiring/");
  await c.close();

  /* ---- v33: Hiring account with the Training add-on opens Training with one login ---- */
  c = await ctx(); page = await c.newPage();
  const addonCalls = [];
  await c.route(/training-addon/, r => { addonCalls.push(r.request().headers().authorization); r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, token: "ct:t-addon:addon@x.test" }) }); });
  await page.goto(base + "/training/login.html");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "addon@x.test"); await page.fill("#pw", "pw5");
  await page.click("#signin");
  /* the sign-in listener and the form both route; either may win */
  await page.waitForURL(/training\/manager\.html/, { waitUntil: "commit" }).catch(() => page.waitForURL(/training\/manager\.html/));
  await page.waitForSelector(".d1nav", { timeout: 15000 });
  await settle(page, 1500);
  check(addonCalls.length === 1 && /^Bearer tok-h-addon$/.test(addonCalls[0]), "add-on asks the server with the Hiring session");
  check(!(await page.locator(".d1g.locked").count()), "add-on account: Training and Hiring both open");
  await c.close();

  /* ---- 8: employee ---- */
  c = await ctx(); page = await c.newPage();
  await page.goto(base + "/training/login.html");
  await page.locator("#email").waitFor({ state: "visible" });
  await page.fill("#email", "amy@x.test"); await page.fill("#pw", "pw3");
  await page.click("#signin");
  await page.waitForURL(/training\/index\.html/);
  await settle(page);
  check(await page.locator("#d1-emp-nav .d1g[data-group=hiring] .d1g-head").innerText() === "Onboarding", "employee sees Onboarding group");
  await page.click("#d1-emp-nav .d1g[data-group=hiring] .d1g-head");
  await page.click('#d1-emp-nav .d1i[data-item="step-3"]');
  await page.waitForURL(/hiring\/employee\/#step-3/);
  await page.waitForSelector(".tc-step.on", { state: "attached", timeout: 15000 });
  await settle(page, 1200);
  check(await page.locator(".tc-step").nth(2).evaluate(e => e.classList.contains("on")), "portal opened on step 3");
  check(await page.locator(".d1-rail .d1i.on .d1i-label").innerText() === "Contracting", "sidebar shows Contracting");

  /* ---- 9: phone width ---- */
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page, 500);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(over <= 1, "no sideways scroll on a phone (" + over + "px)");
  await c.close();

  await browser.close(); server.close();
  console.log(passed + " combined Training + Hiring checks passed.");
})().catch(e => { console.error(e); process.exit(1); });
