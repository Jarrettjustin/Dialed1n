# Call Training v12 — Gemini model choice and call clips

## Deploy this upgrade

Keep your existing `GEMINI_API_KEY` in Netlify. You do not need a new key or any Firebase rule changes.

Deploy the entire extracted folder, including `training/`, `netlify/`, and `netlify.toml`, through your existing Git-connected Netlify build or the Netlify CLI. The new `call-import-models` function must be deployed along with the updated analysis/transcription functions. A static drag-and-drop upload alone does not build server functions.

After deployment, reload the manager page. Training Content → Import Real Call now starts with **Gemini model**. If the old page is cached, hard refresh it.

## Choose a model

- Choose **Gemini 4 Argon**, **Gemini 3.1 Pro (preview)**, a **Flash** option, or **Site default**. The selection is remembered for the signed-in manager in that browser.
- The chosen model is used for both transcription and Agent/Client separation, including retries and Finish Import.
- **Refresh models** queries Google's model list using your existing server key. Unlisted presets are disabled; other compatible Gemini generateContent models are added. Google can still refuse a listed model because of quota, billing, permissions, or unsupported input.
- Backup-model switching is off by default in this UI. Enable **Allow the site's backup model** to permit a switch when busy. The review screen reports models actually used. Your existing `GEMINI_FALLBACK_MODEL` setting still determines the backup; `off` disables it.
- Changing model after an import has started asks before clearing its AI transcript, speaker turns, and feedback. Starting over ensures one import does not quietly mix results from different selected models.
- The API key stays in Netlify. No API key is entered into or stored by this dropdown.

Model names follow Google's official catalogue and model-list API:
https://ai.google.dev/gemini-api/docs/models
https://ai.google.dev/api/models

## Choose exactly what to transcribe

1. Upload MP3, WAV, or M4A.
2. Type `0:00-1:00, 2:00-4:00`, or enter start/end times and click **Add time range**.
3. The clips appear separately. You can play or remove each one. **Whole call** clears the selection.
4. The summary confirms **3:00 of 10:00** for the example above. Only selected audio samples are prepared and sent for AI transcription and separation.
5. Click **Transcribe & Separate Speakers** with the transcript box empty.
6. Review the Agent/Client blocks. Clip headings preserve their times in the original recording. Correct the words and labels here.

Overlapping ranges merge; invalid or reversed ranges are blocked. Ranges extending beyond the end are clipped to the recording. Plain numbers mean minutes, and `end` is accepted as an end time. Very short clips under half a second are skipped.

The time selection applies to AI-generated transcription. A transcript you paste into the optional box is used as supplied with the full recording for speaker analysis; the UI explains this. To use selected clips, clear that box and let the app transcribe first. Edit wording on the Review screen afterward.

**Listen to section** starts at the section's original call time and stops at its end, before the skipped gap. These are section bounds, not exact timestamps for individual words.

## Give feedback or create a scenario

- From Review Call, use **Give Feedback**, or **Add / edit feedback** under an Agent turn to open that line directly.
- Write the better wording and an optional reason. **Keep feedback** keeps it in the current review. Listen to its section while coaching.
- Use **Copy feedback**, **Download feedback**, or **Print / Save as PDF** to retain a coaching sheet.
- **Create Training Scenario** opens the existing editor. Choose whether trainees practice better wording or the original. The alternative remains in internal coaching notes.
- Introduction feedback is now retained in the first exchange's coaching note, labelled **Introduction coaching**.

Standalone feedback remains in memory until exported; it is not delivered to an agent's login. Save/publish scenarios through the normal editor. Scenario limits and team scoping are unchanged. Separate clips can omit context, so check how the chosen turns connect before publishing.

## Other fixes

- Add Another Step's plus icon has a fixed size.
- Script section input now receives normal field styling.
- Split/insert no longer duplicates a feedback note onto the new turn.
- An empty/no-speech transcription can be retried rather than becoming a completed empty job.

## Verification

- `node tests/v7-tests.mjs`: 22 existing checks using mocked Google/Firebase.
- `node tests/v12-tests.mjs`: 36 checks for model routing, role/auth checks, model listing/pagination/filtering, key secrecy, explicit backup control, older thinking configuration, selected sample ranges, and coaching-note preservation.
- `node tests/v12-dom.cjs`: 19 DOM flow checks (requires `linkedom`, or its absolute entry path in `CALL_TEST_DOM`).
- Browser regression scripts: `tests/v7-browser.cjs` and `tests/v12-browser.cjs` (requires Playwright and Chromium). Optional `CHROMIUM_EXECUTABLE_PATH` and JSON-array `CHROMIUM_ARGS` support an existing test browser.

Tests use simulated AI and Firebase. No real customer call or your production API key was used. After deploying, refresh models and run one short call to confirm production access and speaker/transcription quality. Argon/Pro requests may take longer and can still encounter hosting request limits.
