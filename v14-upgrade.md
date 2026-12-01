# Call Training v14 — reference-image layout

Deploy the full extracted folder to the same Netlify site through your existing Git build or Netlify CLI. Reload the manager page afterward. CSS and the import script use `?v=14` to refresh cached assets. Keep your existing API key and Firebase settings.

## Review Call

The layout follows the supplied reference image:

- A white Call recording panel above the transcript, with the recording seek bar and Back 10s / Forward 10s controls. Playback speed is below the player.
- A white Separated transcript panel with its own scrollbar, keeping the recording available while you read.
- Compact pale-blue Agent rows and pale-green Client rows. Speaker and section information is on the left, editable text in the middle, and Edit text, Listen to section, and Change speaker on the right.
- More actions holds feedback, split at cursor, insert, move, and delete, keeping the main row tidy.
- On narrow screens the row controls wrap below the text.

The recording position, volume, speed, and playing/paused state survive edits that rebuild the page. The transcript's scroll position also stays in place.

Time labels use the actual recording section ranges already available in the app. They do not claim exact word or turn timing. Manually inserted turns inherit their source section; turns without recording timing do not show a time.

The Gemini model selector, selected-time import, feedback exports, scenario creation, and normal save/publish flow are retained. Standalone feedback still needs copying/downloading before leaving; recordings remain session-only.

## Verification

Passed the existing 22 v7 and 36 v12 checks using simulated AI/Firebase, plus browser regressions for import, editing, feedback, split, and scenario conversion. The v14 layout/browser test uses the app's real icons and a generated WAV with a 70-turn review to check independent scrolling, player visibility, blue/green row layout, section labels, seek/speed controls, playback/scroll restoration, and desktop/mobile sizing.

No production account or real customer call was used to test this visual update.
