# Current upgrade: v20

New Hires now creates employee/manager logins using first name, last name, email, and a chosen password. Read `../V20-ACCOUNTS-SETUP.md` for the required one-time Firestore rules publication and deployment instructions. Existing login, employee training, and manager routes are retained.

Three female character presets are available in both the import review and scenario editor: Female 50s (Aoede), Female 60s (Kore), and Female 70s (Zephyr). See `../V19-FEMALE-VOICES.md`.

Save Draft / Publish Scenario fix: read `../V18-SAVE-FIX.md` first. It includes a small Firebase rules addition that lets you retry an already-open v17 editor without refreshing or losing generated audio, plus deployment instructions for the permanent fix.

Read `../V17-UPGRADE.md` for older male customer voices and the button to regenerate existing AI clips.

# Previous upgrade: v16

Read `../V16-UPGRADE.md` for hands-free practice, controls, deployment, and validation.

# Previous upgrade: v15

Read `../V15-UPGRADE.md` for automatic expressive client voice, deployment, and save/retry behavior.

# Previous upgrade: v14

Read `../V14-UPGRADE.md` for the reference-image review layout and deployment instructions.

# v12 upgrade

See `../V12-UPGRADE.md` for model selection, clip transcription, feedback, and deployment.

# Call Training — agent-first update

## What changed

- The new hire records the agent introduction first.
- Clicking Next plays the first customer response, then the new hire records the corresponding agent reply. Repeat through the call.
- Paste customer text verbatim: the browser's built-in text-to-speech reads it aloud. No paid AI voice account or API key is required. Uploaded/recorded customer audio remains an optional override.
- After the last agent response, the trainee chooses a section and writes what they would do differently before submitting.
- Managers see that reflection alongside the recordings. Other trainees cannot read the submission under the included Firestore rules.
- Maximum: 30 agent recordings, counting the introduction (up to 29 subsequent customer/agent exchanges).

## Set up a call

1. Sign into `manager.html` and open Training Content.
2. Create or edit a scenario. Paste the exact first agent line into **Agent introduction**.
3. For each exchange, paste the customer's exact response into **Customer response**, then the next agent line into **Agent reply**.
4. Optionally name each script section. It appears in the trainee's reflection section picker.
5. Keep Show Script and Require Completion enabled for verbatim practice. Publish.

Or use **Import Real Call** (Training Content): upload a top agent's recording and paste the rough transcript; AI separates Agent and Client lines, you review them, and the editor opens pre-filled. Setup: see `STEP2-SETUP.md` at the site root. Existing scenarios keep their customer/agent pairs, but the trainer must add the opening line before trainees can start them. Starter scenarios also need that opening line.

## Install

Replace the deployed files with the contents of this ZIP, keeping the files together at the same location. The Firebase configuration is retained from the supplied project. See `SETUP-ACCOUNTS.md` for account setup.

No Firebase rule changes are needed for these added fields **if your deployed rules match the rules included in this ZIP**. They already allow the opening script, section labels, and reflection data, and restrict submission reads to the owner and their trainers. The 30-response rule is unchanged. This package does not deploy anything or change live Firebase settings.

## Trainee flow

Default: record introduction → 1.5s quiet → hear customer → automatic recording of agent reply → repeat → What would you do differently? → Submit to trainer. Choose Off (Manual) for record → Done Speaking → Next.

Recordings and written feedback stay in the page until submission. Back preserves them; refreshing or leaving discards them. No automatic draft saving is included. Failed submissions return to the reflection page with the attempt intact for retry.

Text-to-speech voice availability depends on the browser/device. If automatic playback is blocked, tap Play. If browser speech is unavailable, use a supported browser or upload customer audio in the editor. Microphone access requires HTTPS (or localhost during development).

## Validation

JavaScript syntax and isolated application-logic checks passed for introduction ordering, customer speech text, recording callbacks, navigation, reflection persistence, failed-submission retry, publication without uploaded audio, the 30-response boundary, trainer rendering, and Firebase serialization. These checks used simulated DOM and database interfaces. The original update used simulated DOM/database checks. For current v16 browser and media test results, see `../V16-UPGRADE.md`. Physical microphone capture, audible speech, and live Firebase access still need checking after deployment. No live deployment was performed.
