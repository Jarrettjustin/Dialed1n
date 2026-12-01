/* v50 — pure logic behind the Questions page: conversation threads, status,
   scoreboard roster and the Q&A sheet. Pulls the helpers straight out of
   hiring/employer/index.html so it tests what ships.
   Run: node tests/v50-questions-logic.cjs */
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const html = fs.readFileSync(path.join(__dirname, "../hiring/employer/index.html"), "utf8");
const start = html.indexOf("/* ===== v50: conversation threads");
const end = html.indexOf("/* A small dropdown:", start);
assert.ok(start > 0 && end > start, "helpers found");
const pick = re => { const m = html.match(re); assert.ok(m, "found " + re); return m[0]; };
const src = [
  pick(/function tqDate\(ms\)\{[^\n]*/), pick(/function tqTime\(ms\)\{[^\n]*/), pick(/var TQST=\{[^\n]*/),
  html.slice(start, end)
].join("\n") + "\nmodule.exports={tqRepliesOf,tqAddReply,tqGroup,tqRoster,tqScoreFor,tqQaRows,tqCsv,tqThreadOf};";
const m = { exports: {} }; new Function("module", src)(m);
const H = m.exports;
let n = 0; const ok = (c, msg) => { assert.ok(c, msg); n++; };

// roster: the team's managers, de-duplicated, no fixed names
ok(JSON.stringify(H.tqRoster(["Tyler Mcmanus", "Justin Jarrett", "justin jarrett", "", null, "Aaron Guetterman"])) === JSON.stringify(["Tyler Mcmanus", "Justin Jarrett", "Aaron Guetterman"]), "roster dedupes and drops blanks");
ok(H.tqRoster([]).length === 0, "empty team -> empty roster (no Roberto)");
ok(H.tqScoreFor({"justin jarrett": {q: 2, m: 1}}, "Justin Jarrett").q === 2, "scores match names case-insensitively");

// legacy single reply becomes the first entry of replies[]
const legacy = {id: "a", emp: "Ann", body: "Q?", at: 1000, reply: "Old answer", status: "inprogress",
  activity: [{who: "Justin Jarrett", text: "Justin Jarrett replied to this question", at: 2000}]};
const lr = H.tqRepliesOf(legacy);
ok(lr.length === 1 && lr[0].by === "Justin Jarrett" && lr[0].at === 2000, "legacy reply keeps who and when");
ok(H.tqAddReply(legacy, "Tyler", "New", 3000).length === 2, "adding a reply keeps the old one");

// a follow-up after the reply makes it need a response again
const root = {id: "r1", emp: "Ann", type: "question", topic: "Medicare", subject: "PDB", body: "How do I get a PDB?", at: 1000,
  status: "inprogress", replies: [{by: "Justin Jarrett", text: "Use NIPR.", at: 2000}], src: "truecare"};
const kid = {id: "k1", parentId: "r1", emp: "Ann", body: "Which button?", at: 3000, status: "needsresponse", src: "truecare"};
let g = H.tqGroup([kid, root]);
ok(g.length === 1, "follow-up folded under its question");
ok(g[0].status === "needsresponse" && g[0].pending, "employee wrote last -> Needs Response");
ok(g[0].thread.map(x => x.from).join(",") === "emp,mgr,emp", "thread in time order");
// manager answers the follow-up
const root2 = Object.assign({}, root, {replies: root.replies.concat([{by: "Tyler Mcmanus", text: "Verify existing licenses.", at: 4000}])});
g = H.tqGroup([kid, root2]);
ok(!g[0].pending && g[0].status === "inprogress", "answered follow-up -> back to its own status");
ok(g[0].lastReply.by === "Tyler Mcmanus", "last reply is the newest");
// completed, then the employee writes again
const done = Object.assign({}, root2, {status: "completed", completedAt: 5000});
ok(H.tqGroup([kid, done])[0].status === "completed", "completed stays completed");
const kid2 = {id: "k2", parentId: "r1", emp: "Ann", body: "One more thing", at: 6000};
ok(H.tqGroup([kid, kid2, done])[0].status === "needsresponse", "a new follow-up reopens it");
// orphan follow-up (original deleted) still shows
ok(H.tqGroup([{id: "k9", parentId: "gone", body: "x", at: 1}]).length === 1, "orphan follow-up is its own row");

// Q&A sheet
const rows = H.tqQaRows(H.tqGroup([kid, root2]));
ok(rows[0].join("|") === "Question|Answer|Type|Subject|Answered By|Asked On|Answered On|Status|Employee|Full Conversation", "sheet header");
ok(rows[1][0] === "How do I get a PDB?" && rows[1][1] === "Use NIPR.\n\nVerify existing licenses." && rows[1][4] === "Justin Jarrett, Tyler Mcmanus", "question, answers and who answered");
ok(/Employee \(Ann\): Which button\?/.test(rows[1][9]) && /Manager \(Tyler Mcmanus\)/.test(rows[1][9]), "full conversation column");
const csv = H.tqCsv([["a", 'he said "hi"', "x,y\nz"]]);
ok(csv.charCodeAt(0) === 0xfeff && csv.slice(1) === '"a","he said ""hi""","x,y\nz"', "CSV quoting + Excel BOM");

console.log(n + " Questions logic checks passed.");
