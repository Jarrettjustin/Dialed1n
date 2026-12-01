# Version 33 — admin login screen + Training add-on

## Admin login
Signing in on dialed1n.com with the Hiring (DirectMe) admin login shows a DirectMe
screen — "This login opens the admin portal" — with **Open the admin portal** (→ /hiring/)
and **Sign out**. Admin = the accounts the admin console already allows
(justin@truecarehealths.co / owner UID EQI1dWuLdoRsG4XUdLS9xHrM5wh1), or role Admin.

## Training add-on
Admin portal → Users now has a **Training** column. Tick it on any Hiring account
(or tick "Training add-on" when creating a user) and that Hiring login opens Training too:
* signing in on dialed1n.com with the Hiring email + password lands in Training, Hiring
  unlocked, no second login;
* on the Hiring pages, Training unlocks by itself.
The first time, a Training login with the same email is created (no password — it's only
used through the add-on) on the same company/Team ID: Hiring Employer → Training manager,
Hiring Employee → Training employee. An existing Training login with that email is reused
only if it belongs to the same company. Untick to stop new Training sessions.

Server: netlify/functions/training-addon.js. **Needs a new Netlify variable**
TRAINING_FIREBASE_SERVICE_ACCOUNT = the service-account key JSON of the Training Firebase
project (ai-training-12b27): Firebase → project settings → Service accounts →
Generate new private key, in the Google account that owns ai-training-12b27.

Tests: node tests/v33-training-addon.cjs (8), node tests/v29-combined.cjs (37).
