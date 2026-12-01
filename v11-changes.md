# v11: transcribe only chosen times, plus Give Feedback

Files changed: `training/import-call.js`, `training/styles.css`, and `training/manager.html` + `training/index.html` (cache version only).
No server, Netlify environment or Firebase changes. Deploy the same way as before.

## 1. Only transcribe the times you choose
Import Real Call has a new box: **Only transcribe these times (optional)**.

- Type `0:00-1:00, 2:00-4:00`. Only those stretches are cut out of the recording, transcribed and separated. The rest is never sent to Google.
- Also accepted:
  - `0-1 and 2-4` (plain numbers are minutes)
  - `1:30 to 2:15`
  - `5m-6m30s`
  - `1:00:00-1:02:00`
  - `8:00-end`
- A line under the box confirms what will happen, e.g. "Only 0:00–1:00 and 2:00–4:00 (3:00 of 28:00) will be transcribed." Mistakes show in red before anything is sent.
- Leave the box blank to do the whole call, as before.
- On the Review screen, a marker shows where each part starts ("Part 2 of 2 · 2:00–4:00").
- Changing the times after transcribing asks first, then starts over.
- The times only apply when the AI does the transcribing. A pasted transcript is used as-is.

## 2. Give Feedback
The Review screen now has two buttons: **Give Feedback** and **Create Training Scenario**.

- **Give Feedback** shows the call as a conversation.
  - Click any **Agent** line and write what they should have said instead, plus an optional "why".
  - "Start from their words" copies the original line in so you can just tweak it.
- You can add the agent's name and an overall comment.
- To share it, use any of these:
  - **Copy feedback** (paste into a text or email)
  - **Download feedback**: a tidy page that opens in any browser
  - **Print / Save as PDF**
- **Create Training Scenario** still works from either screen. If you gave feedback, you choose:
  - *Trainees practice your better lines.* The original goes in the coaching note. This is the default.
  - *Keep what was said on the call.* Your better line goes in the coaching note.

Feedback isn't stored in Firebase. Keep it by copying, downloading or printing it, or by turning it into a scenario.
Delivering feedback inside the app, so agents see it when they log in, would need a new Firestore collection and a rules update.
