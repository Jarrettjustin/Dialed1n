# Version 51 — safe sign-ins and empty new teams

## Every redeploy signs everyone out
- The build writes `d1-build.json` with a value unique to each Netlify deploy (served with `Cache-Control: no-store`).
- `portal/d1-session.js` loads first on every signed-in page. When the deploy has changed since this browser last looked, it clears both sessions and opens the login page, which says "Dialed1n was just updated, so everyone was signed out."

## One person, one company per browser
- **Two people:** if Training and Hiring are signed in with different emails, both are signed out and the login page says why.
- **Login page:** a failed Training sign-in now also signs out whoever was in Training before. That was how a browser ended up as Example 1 in Training and Justin Jarrett in Hiring.
- **Unlock box:**
  - It only accepts the email you're already signed in with, and fills that email in. It no longer shows the last email used in this browser.
  - If the Training password is refused, it tries the Training add-on.
  - If that fails too, it shows the real reason: add-on not ticked, `TRAINING_FIREBASE_SERVICE_ACCOUNT` missing on Netlify, or the login belongs to another company.
- **Two companies:** Training and Hiring must be on the same Team ID.
  - A Training login from a different company is signed out and shown as locked.
  - Unlocking with one is refused.
  - Training only ever shows the calls of the company its login belongs to. This is how Jordan and Troy showed up next to a new team.
- Admin accounts aren't checked for company because they have no team.

## New Team IDs start empty
- **Fresh state:** the Hiring CRM's starting state has no sample people, tasks / calendar items, questions or Chief Aims. It keeps only the onboarding step setup.
- **New team record:** a team with no cloud record yet is created empty. It's never copied from whatever this browser had open, including another team's data.
- **Existing teams:** sample items they already picked up are removed when the team is opened, and the cleaned copy is saved back. Only exact sample items are removed:
  - a person needs the sample name **and** the made-up NPN;
  - a task needs the sample title, assignee **and** assigner;
  - a question needs the sample ID and subject, and is never one that came from an employee;
  - a Chief Aim needs the sample title **and** purpose text.
- **TrueCare's original team** (409D-37M-1W6A-A79) is left untouched.
- **Chief Aim** is now read from the team's cloud record, so it's the same in every browser.

## One login opens both
- When the Training unlock box opens on a Hiring page, it tries the Training add-on straight away.
  - If the add-on works, Training opens without a Training password.
  - If it doesn't, the box says why before you type anything.
- The main login page already opened both for accounts with Training ticked in the admin portal (Users → Training "✓ Included").

## Other fixes
- **CRM pop-up windows:** Edit / Add Chief Aim and the other CRM pop-ups now open above the Dialed1n top bar and sidebar. Their title and left side used to be hidden.
- **Employee portal:** the "Need an AHIP sponsorship?" card (FFM card for AffordaCare) and the "NIPR PDB Report step by step tutorial" now show on the Onboarding tab only. They no longer appear on Message Management or Need Help.

## Tests
- `tests/v51-session.cjs`: 29 checks.
- `tests/v51-modal.cjs`: 5 checks.
- `tests/v51-new-team.cjs`: 14 checks.
- `tests/v49-onboarding.cjs`: now 43 checks.
- Passing: v50, v49, v46, v45, v33, v32, v27, v26, v23 and v22.
