# Version 29 — Training + Hiring in one portal

dialed1n.com → Login → one sign-in → a single portal with two sidebar groups:

* **Training ▾** Dashboard, Training, Agent Submissions, New Hires (unchanged Dialed1n training).
* **Hiring ▾** Dashboard, New Hires, Documents, Chief Aim, Notes, Tasks, DirectMe — the real
  TeamFlow CRM from onboarding.affordacareaca.com, now at /hiring/employer/, inside the
  Dialed1n header and sidebar.
* Employees get **Training ▾** (Calling, Objections, Scenarios) and **Onboarding ▾**
  (the 8 onboarding-portal steps, /hiring/employee/).

## How it is built (nothing was rewritten)

* Hiring keeps its own Firebase project (directme-d5216), rules, data, live pipes and
  branding. Training keeps ai-training-12b27. No data moved.
* /hiring/ holds the DirectMe files with their absolute paths moved under /hiring/.
* hiring/d1-hiring-shell.js hides TeamFlow's/portal's own sidebar and drives it from the
  Dialed1n sidebar (it clicks the hidden original tab), so every feature behaves exactly
  as before.
* training/login.html signs into BOTH projects with one email + password (or one Google
  popup). Hiring goes through hiring/sso.html, a hidden same-origin frame. If Hiring
  doesn't accept the login, Training still opens and a Hiring page asks once
  (login.html?connect=hiring). Any Log out ends both sessions (login.html?signout=1).
* Hiring functions: netlify/functions/chat.js (Need Help assistant) and delete-agents.js.
  Root package.json installs firebase-admin for them.
* _headers keeps DirectMe's security headers, scoped to /hiring/*. _redirects keeps
  /hiring/approvals/* and /hiring/onboarding.

## One-time setup on the www.dialed1n.com Netlify project

1. Environment variables → add **FIREBASE_SERVICE_ACCOUNT**: copy the value from the
   onboarding.affordacareaca.com project (same name). Needed by Hiring's assistant and
   by "Delete" on joined agents.
2. Optional: add **HIRING_GEMINI_API_KEY** = the GEMINI_API_KEY value from the
   onboarding.affordacareaca.com project, so the Hiring assistant keeps its own key.
   Without it the assistant uses Dialed1n's GEMINI_API_KEY.
3. SECRETS_SCAN_SMART_DETECTION_OMIT_VALUES can stay as it is; netlify.toml now turns
   off only Netlify's "smart detection" (it flags the public Firebase web keys).
4. Firebase console → project **directme-d5216** → Authentication → Settings →
   Authorized domains → add `dialed1n.com` and `www.dialed1n.com`.
5. If the directme web API key has website restrictions in Google Cloud Console
   (APIs & Services → Credentials), add `https://dialed1n.com/*` and
   `https://www.dialed1n.com/*`.
6. Deploy the whole folder with the same Functions-capable workflow as before.

onboarding.affordacareaca.com keeps working unchanged — both sites read the same Hiring
data, so you can switch over at your own pace.

## Tests

    node tests/v29-combined.cjs     24 browser checks with a fake Firebase
    node tests/v22-entry.mjs        node tests/v26-employee-hub.mjs
    node tests/v27-manager-hub.cjs  node tests/v20-accounts.mjs  node tests/v23-delete.cjs

Live Firebase, Google sign-in across the two projects, and the Gemini assistant were not
exercised (no network in the build environment).
