# Dialed1n v18 — Save Draft / Publish Scenario fix

## Save the scenario already open in your browser

Keep the existing editor tab open. Do not refresh it, cancel it, log out, or regenerate the audio. Its unsaved editor state lives in that tab.

1. In another tab, open Firebase Console and choose **ai-training-12b27** (the project in this app's firebase-config.js).
2. Go to **Firestore Database → Rules**. Find `match /trainingScenarios/{scenarioId} {`.
3. Immediately inside that block, add the following rule, keeping the existing rules:

```text
allow get: if isTrainer() && myTeam() != ''
           && !exists(/databases/$(database)/documents/trainingScenarios/$(scenarioId));
```

4. Click **Publish** in Firebase. Return to the original editor tab and press **Save as Draft** again. Do not refresh first. Once saved, you can publish the scenario.

The helper names above match the rules shipped in v17. The complete corrected rules are also in `training/firestore.rules`; that complete file is for this dedicated training project. If you have added other collections/rules in Firebase, use the small addition above to keep them.

This change permits only active trainers with a team to check a missing scenario ID. Existing documents retain their team restrictions, and list queries are unchanged. It does not grant public database access.

## Deploy the permanent application fix

Deploy this entire folder through the same Netlify Git or CLI workflow used for v17, including `training/manager.html` and `training/store.js`. Keep the existing Firebase configuration and Netlify environment variables. Static Netlify Drop does not build the included server functions.

After your current scenario has saved, reload the manager page to use v18. The Store import now uses `?v=18` so it loads the updated module.

## What went wrong

Both buttons call the same `Store.saveScenario`. In v17 that function first runs `getDoc` even for a newly reserved ID. The shipped Firestore read rule requires `resource.data.teamId` to match the signed-in team. A record that has not been created has no team field, so the preliminary read is denied and the actual write never runs. The editor suppressed the error and incorrectly suggested a connection problem.

The screenshots show the generic error, not the underlying Firebase error code. The code defect is confirmed locally; the deployed rules/account have not been inspected. If your live project differs from the included configuration/rules, v18 now displays the Firebase error code and next steps so another permissions or quota problem is distinguishable.

## Changes

- New IDs reserved in this session save directly, without a read of a missing document. All new-scenario routes use that shared reservation, including imports and starter scenarios.
- Failed creates retain their reservation and creation metadata for retry. Existing scenarios still read normally before updates; a permission error is never treated as evidence that a record is new.
- Publishing and removal of unfinished import data use one database write.
- Save buttons and editor controls are disabled while saving. A failed save retains the editor and audio references and restores the controls.
- Errors now distinguish permissions, expired sign-in, data/limit problems, and connectivity. They do not claim that a failed request proves nothing changed on the server.
- The included rules allow older clients to check missing IDs without broadening reads of existing scenarios.

## Verification

`tests/v18-save.cjs` exercises the actual Store code against a simulated Firebase SDK that denies reads of missing documents, reproducing the original rules mismatch. It checks draft/publish, retry, creation metadata, voice/audio persistence, atomic cleanup, and propagation of permission failures for unknown/existing inaccessible IDs.

`tests/v18-browser.cjs` runs the real manager editor and Store in Chromium with simulated Firebase. It checks both buttons, controls while saving, an actionable permission error, preserved audio, retry, and atomic cleanup.

The existing v15/v17 voice browser regression, 36 v15 checks, and 346 v16 detector assertions also pass. No live Firebase rules deployment, real customer data, production save, or live voice generation was performed. Rules were reviewed, not run in a Firebase emulator.
