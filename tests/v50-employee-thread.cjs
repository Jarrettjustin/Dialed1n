/* v50 — employee side of a conversation: Message Management shows every
   manager reply (not only after "complete"), the employee can reply back,
   and the reply is a new helpRequests doc pointing at the original.
   Run: node tests/v50-employee-thread.cjs   (needs Playwright + Chromium) */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), OUT = process.argv[3] || path.join(require("node:os").tmpdir(), "v50-shots");
fs.mkdirSync(OUT, { recursive: true });
const FAKE = path.join(__dirname, "fake-firebase-v49");
const T = {".html":"text/html",".js":"application/javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml",".webp":"image/webp"};
let passed = 0, failed = 0; const check = (c, m) => { if (c) { passed++; console.log("  ok  ", m); } else { failed++; console.log("  FAIL", m); } };
(async () => {
  const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, {"Content-Type": T[path.extname(f)] || "application/octet-stream"}); fs.createReadStream(f).pipe(s); }).listen(0);
  const base = "http://127.0.0.1:" + srv.address().port, b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  await c.addInitScript(() => {
    const now = Date.now(), H = 3600e3, team = "409D-37M-1W6A-A79";
    window.__USER = { uid: "emp1", email: "example1@x.com", displayName: "Example 1" };
    window.__DB = { "users/emp1": { role: "agent", teamId: team, name: "Example 1", status: "active" }, ["teams/" + team]: { name: "Dialed1n" },
      "helpRequests/r1": { id: "r1", uid: "emp1", teamId: team, type: "question", topic: "Medicare", subject: "PDB form help", body: "How do I get my PDB report?", at: now - 3 * H,
        status: "inprogress", reply: "Use the NIPR tutorial on your Onboarding page.", replies: [{ by: "Justin Jarrett", text: "Use the NIPR tutorial on your Onboarding page.", at: now - 2 * H }], completedAt: 0 },
      "helpRequests/r2": { id: "r2", uid: "emp1", teamId: team, type: "message", topic: "Medicare", subject: "License uploaded", body: "I uploaded my license.", at: now - 5 * H,
        status: "completed", reply: "Got it, thanks!", completedBy: "Justin Jarrett", completedAt: now - 4 * H } };
  });
  await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.request().resourceType() === "script" ? r.fulfill({ contentType: "application/javascript", body: "window.marked={parse:s=>s};window.DOMPurify={sanitize:s=>s};" }) : r.abort());
  await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/, r => { const m = r.request().url().match(/(firebase-[a-z]+\.js)/); r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(FAKE, m[1])) }); });
  const p = await c.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto(base + "/hiring/employee/#help"); await p.waitForSelector(".tch-tbl tbody tr", { timeout: 20000 }); await p.waitForTimeout(800);
  const rows = await p.$$eval(".tch-tbl tbody tr", trs => trs.map(t => [t.querySelector(".tch-subj").textContent, t.querySelector(".tch-pill").textContent.trim()]));
  check(rows.length === 2, "two conversations listed");
  check(rows.some(r => r[0] === "PDB form help" && r[1] === "Answered"), "a reply shows as Answered even before it's marked complete");
  check(rows.some(r => r[0] === "License uploaded" && r[1] === "Answered"), "older completed reply still Answered");
  await p.click(".tch-tbl tbody tr:has(.tch-subj:text-is('PDB form help'))"); await p.waitForSelector(".tcd-bub.mgr"); await p.waitForTimeout(300);
  check(await p.$eval(".tcd-bub.mgr", e => /Manager's Response/.test(e.textContent) && /Justin Jarrett/.test(e.textContent) && /NIPR tutorial/.test(e.textContent)), "manager's reply shown with their name");
  check(await p.$(".tcd-reply textarea") !== null && /Reply to your manager/.test(await p.$eval(".tcd-reply-l", e => e.textContent)), "reply box under the conversation");
  await p.screenshot({ path: OUT + "/employee-thread.png", fullPage: false });
  await p.fill(".tcd-reply textarea", "Which button do I press after searching?");
  await p.click(".tcd-reply .tcd-b1"); await p.waitForTimeout(800);
  const kid = await p.evaluate(() => Object.values(window.__DB).find(v => v && v.parentId === "r1"));
  check(kid && kid.body === "Which button do I press after searching?" && kid.status === "needsresponse" && kid.reply === "" && kid.subject === "Re: PDB form help" && kid.teamId === "409D-37M-1W6A-A79", "reply saved as a follow-up doc pointing at the original");
  const yous = await p.$$eval(".tcd-bub.you .lbl", e => e.map(x => x.textContent));
  check(yous.length === 2 && yous[1] === "Your Reply", "the reply appears in the conversation: " + yous.join(" / "));
  check(await p.$eval(".tcd-reply-n", e => /Sent/.test(e.textContent)), "sent confirmation");
  check(await p.$(".tcd-wait") !== null, "now waiting for the manager");
  await p.screenshot({ path: OUT + "/employee-after-reply.png" });
  await p.click(".tcd-b2"); await p.waitForTimeout(300);
  const after = await p.$$eval(".tch-tbl tbody tr", trs => trs.map(t => [t.querySelector(".tch-subj").textContent, t.querySelector(".tch-pill").textContent.trim()]));
  check(after.length === 2 && after.some(r => r[0] === "PDB form help" && r[1] === "Waiting"), "still one row, now Waiting");
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.slice(0, 2).join(" | ") : ""));
  console.log(`\n${passed} passed, ${failed} failed`);
  await b.close(); srv.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
