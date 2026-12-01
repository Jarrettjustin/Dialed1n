# v16 — hands-free call practice

## What changed

Practice now uses this sequence by default:

1. Open an exercise and allow microphone access. Stay quiet briefly while the microphone gets ready (about 250ms after permission).
2. Say the agent introduction. After speech is detected, 1.5 seconds of quiet finishes and saves that response.
3. Hear the customer's next line. Recording starts only after the saved clip ends or the browser voice finishes, followed by a 250ms echo buffer.
4. Say the next agent line. Repeat automatically until the final response opens Review the Call.
5. Write the reflection and click Submit Training as before. Hands-free practice never submits automatically.

The **Hands-free** selector offers **1.5s pause**, **2.2s pause (for long scripts)**, and **Off (Manual)**. A pause detects turn completion, not whether every word of the displayed script was read. Choose 2.2s if you pause while reading. Manual mode keeps the record → Done Speaking → Next flow.

**Done Speaking** is always available while recording. In active hands-free practice it saves the take and advances immediately. In manual/re-record mode it saves the take for review. The indicator shows Listening, Voice detected, and a quiet countdown. Speaking again resets the countdown.

## Pause, replay, and corrections

- Pause stops playback/pending starts. During a live recording it saves the current take without advancing. Resume replays the current customer line if the turn is unanswered. If a take was saved, review it, re-record it, or click Next.
- Replay cancels an unfinished take and pauses hands-free practice; playback alone does not restart recording. Click Resume when ready, or record manually.
- Re-record cancels the old take/countdown and records a replacement in manual mode so you can review it. Next resumes automatic practice if a hands-free pause is selected.
- Back cancels pending audio/recording work. Existing completed responses remain until leaving the exercise.
- Changing pause length during recording resets speech detection and its countdown. Selecting Manual turns automatic completion off immediately. Changing the selector during customer playback cancels that playback; Resume starts it again.
- Exiting, signing out, reaching Review, or leaving the page closes the exercise's microphone session. An unanswered/pending take is discarded when cancelled.

## Engineering choices

- One MediaStream and AudioContext per exercise, reused for each separate MediaRecorder take. The stream stays open during customer playback but no agent take is recorded then.
- A one-time ambient baseline uses the lowest 20th percentile of RMS samples collected over about 250ms, before the first recording. It is not recalibrated over an immediate short answer on each turn.
- Speech onset requires about 150ms above the speech threshold. Separate speech/quiet thresholds provide hysteresis. No initial-silence timeout: a quiet trainee is never skipped.
- Thresholds: speech = max(0.012, baseline × 2.5); quiet = max(0.008, baseline × 1.6). A suspended/unavailable analyser disables automatic completion rather than treating missing data as silence.
- Saved audio's ended event and SpeechSynthesisUtterance.onend feed the same completion path. Failed/blocked playback leaves manual controls usable and does not silently advance.
- A per-take stop lock, recorder identity checks, and playback generation tokens prevent duplicate advancement and stale callbacks after cancellation. Separate Audio objects isolate late replay events.
- Manager recording still uses TCRecorder.create without a shared session. Those one-shot recordings release the microphone on stop/cancel.
- No SpeechRecognition, live transcription, new Gemini requests, or new API key is used for turn timing.

## Install over v15

1. Unzip this package and deploy its contents to the same existing Netlify site using your usual ZIP/project deployment process. Keep training/, netlify/, and netlify.toml together at the root. Do not nest the entire package inside another publish folder.
2. Keep the existing Netlify environment variables and Firebase configuration. There are no new environment variables, database fields, or Firebase rule changes for v16.
3. Reload the practice page and allow microphone access. HTTPS or localhost is required. New version query strings refresh the recorder and practice stylesheet.
4. Open a published exercise. Say the introduction, pause, and confirm the customer plays before your next recording begins. Check with your own headset before presenting to staff.

This ZIP does not deploy the site or change live Firebase settings.

## Validation

Run from the ZIP root with Node.js and Playwright/Chromium available:

```
node tests/v16-tests.cjs
node tests/v16-browser.cjs
node tests/v16-media.cjs
node tests/v15-tests.mjs
node tests/v15-browser.cjs
```

Browser scripts resolve Playwright from CODEX_PRIMARY_RUNTIME_NODE_MODULES if set, otherwise from normal node_modules. Optional CHROMIUM_EXECUTABLE_PATH and CHROMIUM_ARGS (a JSON array) select an installed browser.

- Deterministic detector checks cover initial silence, a microphone pop, a 150ms short reply, 1.5s/2.2s timing, resumed speech, ambient hum, and single completion.
- Practice browser tests load the actual HTML/UI/recorder with simulated microphone/media/Firestore interfaces. They cover the full hands-free sequence, saved clip and TTS completion, the echo buffer, stream reuse, double-finish prevention, manual/relaxed modes, permission retry, replay/re-record/Back/exit cancellation, late microphone/audio callbacks, and desktop/mobile overflow.
- Media integration tests use Chromium's real Web Audio analyser and real MediaRecorder with synthetic sine-wave input replacing the hardware microphone. They verify nonempty audio blobs, two-turn stream reuse, silence completion, and cleanup.
- v15 manager/import/editor browser and backend checks verify the previous client voice generation and save/retry behavior with simulated Google/Firebase services. v12 and v7 backend suites also passed.

These tests do not verify a physical headset, a noisy real office, Safari/mobile hardware, audible voice quality, or live Firebase/Google credentials. Very soft/short words or changing background conversations can still require Done Speaking or Manual mode. Silence detection does not verify script accuracy.
