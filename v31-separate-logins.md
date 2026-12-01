# Version 31 — sell Training and Hiring separately (or together)

* Bought Training only → a Training login (ai-training-12b27). Hiring shows locked in the
  sidebar: "Hiring workspace requires a separate login."
* Bought Hiring only → a Hiring login (directme-d5216). Training shows locked.
* Bought both → give them the same email + password in both, and one sign-in on
  dialed1n.com opens everything.
* Clicking a locked group opens "Unlock Hiring/Training Workspace" right on the page.
  The right login takes them straight into that workspace and stays unlocked on that
  device until Log out (which ends both).

Files: portal/d1-access.js (lock check + unlock box), training/sso.html (new, mirror of
hiring/sso.html), portal/d1-nav.js/.css. Test: node tests/v29-combined.cjs (33 checks).
