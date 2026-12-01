# V26 — Employee Training Hub Redesign

This update applies the Dialed1n Training Hub look to the **employee dashboard after sign-in** while retaining the existing Netlify/Firebase training application.

## What changed

- Full-width navy header with the supplied transparent Dialed1n logo, employee name, initials, and working Log out button.
- Navy sidebar with clickable **Calling**, **Objections**, and **Scenarios** sections. The tabs become a compact horizontal navigation row on mobile.
- Dark blue/cyan hero, colorful practice cards, redesigned headings, and the same visual language used in the separate Dialed1n Training Hub mockup.
- Manager-published exercises now appear in the appropriate section:
  - **Calling:** `Full call`, `Full calls`, `Calling`, or `Call` category.
  - **Objections:** any category containing `Objection`.
  - **Scenarios:** all other categories, including `Openings`, `Closing`, and `Compliance`.
- The original call rehearsal, microphone recording, customer audio, reflection, submission, and manager review flows are unchanged. This release does not replace live training data with sample lessons.

## Files changed

- `training/index.html` — employee-only layout and filtered training library.
- `training/employee-hub.css` — responsive hub styling; scoped so manager and login pages are unaffected.
- `training/transparent-logo.png` — provided transparent logo.
- `tests/v26-employee-hub.mjs` — dashboard rendering and category regression test.

## Deployment

Deploy this v26 project to your **existing Netlify application** using your normal deployment process. Keep the original Netlify Functions and Firebase configuration. Do not deploy only the employee HTML file; the project relies on the other files in this ZIP.

The visual preview was tested with representative exercise titles. It was not signed into your production Firebase account. After deployment, verify one employee sign-in, each category tab, a recording, a submission, and manager receipt.

## Checks

- 25 sign-in and entry-routing checks passed (`v22-entry`).
- 26 deletion/audio lifecycle checks passed (`v23-delete`).
- 346 voice detector checks passed (`v16-tests`).
- Save/publish regression passed (`v18-save`).
- 21 account endpoint checks passed (`v20-accounts`).
- 17 new dashboard/category checks passed (`v26-employee-hub`).

The optional Firebase rules emulator test requires `@firebase/rules-unit-testing`, which was not installed in this environment.
