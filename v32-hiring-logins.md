# Version 32 — Hiring "Create login" + live sync repair

* Hiring → Dashboard now has a "Create login" card right under "Your Team ID", the same
  form as Training → New Hires (first/last name, email, Employee or Manager, password).
  Employees get the onboarding portal and are added to New Hires straight away; managers
  get the Hiring workspace. Accounts always land on the creating manager's own team.
* It runs through netlify/functions/hiring-accounts.js with the FIREBASE_SERVICE_ACCOUNT
  you already added (firestore.rules only let the platform owner create users from the
  browser, so this has to happen server side, after checking the caller is an active
  manager on that team).
* Live sync fix: "This account is linked to team …, but there is no teams/… record".
  The team record was missing in Firestore. When the Hiring page sees that error it asks
  the same function to recreate teams/{yourTeamId} (owner = you, company name from your
  profile) and retries the sync. Nothing else changes; it only ever creates the record for
  the caller's own team.

Test: node tests/v32-hiring-accounts.cjs (14 checks), node tests/v29-combined.cjs (33).
