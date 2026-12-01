# v50: Questions page (manager CRM) and Message Management (employee)

Manager Scoreboard
- Lists the managers on this company's Team ID (users with role employer/admin,
  the same list as Recent Management on the Dashboard), instead of a fixed
  roster. Roberto Gutierrez and other sample names no longer appear.

Questions list
- Columns: Employee, Type, Topic, Status, Received, Completed On, Completed By,
  Subject / Message, Assigned To, Actions.
- One toolbar: Calendar/List toggle, "Show" dropdown (All / Questions / Messages,
  by the Type column), "Filters" dropdown (Status, Manager, Topic), search,
  Download Q&A, Save. Active filters show as removable chips.
- The Managers and DirectMe filters are removed (list and calendar views).
- Each row previews the latest manager reply under the subject, and shows
  "New reply from employee" when the employee wrote back.

Conversations
- The details panel is a chat thread: the question, every manager reply
  (green, labelled with who sent it) and every employee follow-up, in order,
  plus "Marked complete by ..." and "is waiting for a reply". Reply box stays
  at the bottom; managers can reply as many times as needed.
- Replies are stored as replies[] (reply keeps the latest, for older builds),
  on the CRM item and on the employee's helpRequests doc.
- Employee follow-ups are new helpRequests docs with parentId = the original
  (no Firestore rules change needed). The CRM folds them into the original row
  and sets it back to Needs Response.
- Employee Message Management shows the whole conversation, shows a reply as
  Answered as soon as it's sent (no longer waits for Mark Complete), and has a
  "Reply to your manager" box.

Download Q&A
- CSV (opens in Excel / Google Sheets), one row per conversation: Question,
  Answer, Topic, Type, Subject, Answered By, Asked On, Answered On, Status,
  Employee, Full Conversation. Uses the rows currently shown; sample rows that
  ship with the CRM are left out.

Tests: node tests/v50-questions-logic.cjs (17), node tests/v50-questions-ui.cjs (35),
node tests/v50-employee-thread.cjs (11).
