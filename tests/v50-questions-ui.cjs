/* v50 — Questions page in a real browser: scoreboard roster, dropdown toolbar,
   column order, conversation panel, replies, Mark Complete and the Q&A download.
   Firebase is faked (tests/fake-firebase-v49); TeamFlow runs on its saved
   local state, seeded below with a real conversation and a follow-up.
   Run: node tests/v50-questions-ui.cjs   (needs Playwright + Chromium) */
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
  const c = await b.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await c.addInitScript(() => { window.__USER = { uid: "mgr1", email: "justin@dialed1n.com", displayName: "Justin Jarrett" };
    window.__DB = { "users/mgr1": { role: "employer", teamId: "409D-37M-1W6A-A79", name: "Justin Jarrett", status: "active" }, "teams/409D-37M-1W6A-A79": { name: "Dialed1n" } }; });
  await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.request().resourceType() === "script" ? r.fulfill({ contentType: "application/javascript", body: "" }) : r.abort());
  await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/, r => { const m = r.request().url().match(/(firebase-[a-z]+\.js)/); r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(FAKE, m[1])) }); });
  const p = await c.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto(base + "/hiring/employer/#tasks"); await p.waitForSelector(".tq-table", { timeout: 20000 }).catch(async e => { console.log("ERRS", errs); await p.screenshot({path: OUT + "/fail.png"}); throw e; }); await p.waitForTimeout(800);
  // seed a real conversation (question + follow-up) and a completed message
  await p.evaluate(() => {
    const k = "teamflow_crm_state_v1::mgr1", st = JSON.parse(localStorage.getItem(k)), now = Date.now(), H = 3600e3;
    st.inbox = [
      { id: "r1", cat: "managers", emp: "Example 1", type: "question", topic: "Medicare", subject: "PDB form help", body: "How do I get my PDB report?", at: now - 3 * H, assigned: "Justin Jarrett", status: "inprogress", completedBy: "", completedAt: 0, reply: "Use the NIPR tutorial on your Onboarding page.", replies: [{ by: "Justin Jarrett", text: "Use the NIPR tutorial on your Onboarding page.", at: now - 2 * H }], src: "truecare", uid: "emp1", activity: [] },
      { id: "k1", parentId: "r1", cat: "managers", emp: "Example 1", type: "question", topic: "Medicare", subject: "Re: PDB form help", body: "Which button do I press after searching?", at: now - 1 * H, assigned: "Ellard Brown", status: "needsresponse", completedBy: "", completedAt: 0, reply: "", replies: [], src: "truecare", uid: "emp1", activity: [] },
      { id: "r2", cat: "fornewhires", emp: "Example 1", type: "message", topic: "Medicare", subject: "License uploaded", body: "I uploaded my insurance license.", at: now - 5 * H, assigned: "Justin Jarrett", status: "completed", completedBy: "Justin Jarrett", completedAt: now - 4 * H, reply: "Got it, thanks!", src: "truecare", uid: "emp1", activity: [] }
    ].concat(st.inbox);
    localStorage.setItem(k, JSON.stringify(st));
  });
  await p.reload(); await p.waitForSelector(".tq-table", { timeout: 20000 }); await p.waitForTimeout(900);

  console.log("Scoreboard");
  check(!(await p.evaluate(() => document.body.innerText.includes("Roberto Gutierrez"))), "no Roberto Gutierrez anywhere");
  check(await p.evaluate(() => /No managers on this team yet/.test(document.querySelector(".sb-wrap").innerText)), "with no team managers loaded, the board says so instead of showing sample names");

  console.log("Toolbar");
  check(await p.$(".tq-bar .view-toggle") !== null, "Calendar / List toggle sits in the toolbar");
  check(await p.$(".cat-tabs") === null, "old filter chips are gone from the list view");
  await p.click(".tq-menu-btn >> text=Show:"); await p.waitForTimeout(150);
  const showOpts = await p.$$eval(".tq-menu-pop .tq-mi .tq-mi-l", e => e.map(x => x.textContent));
  check(JSON.stringify(showOpts) === JSON.stringify(["All", "Questions", "Messages"]), "Show menu: " + showOpts.join(", ") + " (no Managers / DirectMe)");
  await p.screenshot({ path: OUT + "/show-menu.png", clip: { x: 326, y: 640, width: 1114, height: 360 } }).catch(() => {});
  await p.click(".tq-menu-pop .tq-mi >> text=Questions"); await p.waitForTimeout(250);
  check(await p.$eval(".tq-menu-btn b", e => e.textContent) === "Questions", "Show: Questions selected");
  const types = await p.$$eval(".tq-table tbody tr .tq-type span", e => e.map(x => x.textContent));
  check(types.length > 0 && types.every(t => t === "Question"), "only questions listed");
  await p.click(".tq-menu-btn >> text=Show:"); await p.click(".tq-menu-pop .tq-mi >> text=All"); await p.waitForTimeout(200);
  await p.click(".tq-menu-btn >> text=Filters"); await p.waitForTimeout(150);
  check(await p.$$eval(".tq-fpanel .tq-fl label", e => e.map(x => x.textContent).join(",")) === "Status,Manager", "Filters dropdown holds Status and Manager");
  await p.screenshot({ path: OUT + "/filters-open.png" });
  await p.selectOption(".tq-fpanel select >> nth=0", "completed"); await p.click(".tq-fpanel-f .btn-primary"); await p.waitForTimeout(200);
  check(await p.$eval(".tq-active", e => /Status: Completed/.test(e.textContent)), "active filter shows as a removable chip");
  check(await p.$eval(".tq-menu-btn.active .tq-badge", e => e.textContent) === "1", "Filters button shows 1 active");
  const st = await p.$$eval(".tq-table tbody .tq-pill", e => e.map(x => x.textContent.trim()));
  check(st.length && st.every(x => x === "Completed"), "status filter applied");
  await p.click(".tq-clear"); await p.waitForTimeout(200);

  console.log("Table");
  const heads = await p.$$eval(".tq-table thead th", e => e.map(x => x.textContent.trim()).filter(Boolean));
  check(heads.join("|") === "Employee|Type|Status|Received|Completed On|Completed By|Subject / Message|Assigned To|Actions", "columns: " + heads.join(", "));
  const subjects = await p.$$eval(".tq-table tbody .tq-subj-t", e => e.map(x => x.textContent));
  check(subjects.includes("PDB form help") && !subjects.includes("Re: PDB form help"), "follow-up folded into its question (one row)");
  const r1 = await p.$(".tq-table tbody tr:has(.tq-subj-t:text-is('PDB form help'))");
  check(await r1.$eval(".tq-pill", e => e.textContent.trim()) === "Needs Response", "employee replied last -> Needs Response");
  check(await r1.$eval(".tq-subj-r", e => /Justin:/.test(e.textContent)), "last manager reply previewed under the subject");
  check(await r1.$(".tq-subj-new") !== null, "'New reply from employee' tag");
  await p.screenshot({ path: OUT + "/questions-list.png" });

  console.log("Conversation panel");
  await r1.click(); await p.waitForSelector(".tq-drawer .tq-thread"); await p.waitForTimeout(300);
  check(await p.$$eval(".tq-drawer .tq-msg", e => e.length) === 3, "3 messages: question, reply, follow-up");
  check(await p.$eval(".tq-drawer .tq-msg.mgr", e => /Manager reply/.test(e.textContent) && /Justin Jarrett/.test(e.textContent)), "manager reply is labelled with who said it");
  check(await p.$eval(".tq-drawer .tq-waiting", e => /Example is waiting/.test(e.textContent)), "shows the employee is waiting");
  await p.screenshot({ path: OUT + "/conversation.png" });
  await p.fill(".tq-drawer textarea", "Press Verify existing licenses, then Individual.");
  await p.click(".tq-drawer .tq-btn-sec"); await p.waitForTimeout(500);
  check(await p.$$eval(".tq-drawer .tq-msg.mgr", e => e.length) === 2, "second reply added to the thread");
  check(await p.$eval(".tq-drawer textarea", e => e.value) === "", "composer cleared");
  check(await p.$(".tq-drawer .tq-waiting") === null, "no longer waiting");
  const saved = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("teamflow_crm_state_v1::mgr1")); return s.inbox.find(x => x.id === "r1"); });
  check(saved && saved.replies.length === 2 && saved.reply === "Press Verify existing licenses, then Individual.", "both replies saved (not overwritten)");
  check(await p.$eval(".tq-table tbody tr.sel .tq-pill", e => e.textContent.trim()) === "In Progress", "row back to In Progress");
  check(await p.$eval(".tq-table tbody tr.sel .tq-subj-r", e => /Press Verify/.test(e.textContent)), "row preview shows the newest reply");
  await p.click(".tq-drawer .tq-btn-pri"); await p.waitForTimeout(400);
  check(await p.$eval(".tq-drawer .tq-sysline", e => /Marked complete by/.test(e.textContent)), "completion shows in the conversation");
  check(await p.$eval(".tq-drawer .tq-chat-tags .tq-pill", e => e.textContent.trim()) === "Completed", "status Completed");
  await p.screenshot({ path: OUT + "/conversation-after.png" });
  await p.click(".tq-drawer .tq-dh button"); await p.waitForTimeout(200);

  console.log("Q&A download");
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click(".tq-dl")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  check(dl.suggestedFilename().startsWith("questions-and-answers-") && dl.suggestedFilename().endsWith(".csv"), "file: " + dl.suggestedFilename());
  check(csv.charCodeAt(0) === 0xfeff && csv.slice(1).startsWith('"Question","Answer","Type","Subject","Answered By"'), "sheet header");
  check(/How do I get my PDB report\?/.test(csv) && /Use the NIPR tutorial[\s\S]*Press Verify existing licenses/.test(csv), "question with both answers");
  check(/Got it, thanks!/.test(csv), "older single-reply conversation included");
  check(!/Jordan Wells|Sarah Miller/.test(csv), "sample rows left out");
  check(/Employee \(Example 1\): Which button/.test(csv), "follow-up in the full conversation");

  console.log("Calendar view");
  await p.click(".tq-bar .view-btn >> text=Calendar View"); await p.waitForTimeout(400);
  const cats = await p.$$eval(".cat-tabs .cat-tab", e => e.map(x => x.textContent.replace(/\d+$/, "").trim()));
  check(cats.length === 3 && !cats.some(x => /Managers|DirectMe|Dialed1n/.test(x)), "calendar chips: " + cats.join(", "));
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.slice(0, 2).join(" | ") : ""));
  console.log(`\n${passed} passed, ${failed} failed`);
  await b.close(); srv.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
