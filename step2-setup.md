# Current upgrade: v15

Read `V15-UPGRADE.md` for automatic expressive client voice, deployment, and save/retry behavior.

# Current upgrade: v14

Read `V14-UPGRADE.md` for the reference-image review layout and deployment instructions.

# Current upgrade: v12

Read **V12-UPGRADE.md** for the current model dropdown, selected clips, and deployment instructions. The historical setup below remains for reference.

# v7 update

For audio-only import and deployment instructions, read **V7-UPGRADE.md** first. The guide below describes the earlier setup and optional manual-transcript workflow.

# Import Real Call — Step 2 setup (real AI analysis)

## What's in this ZIP

```
training/            ← your training app (same files as before, 2 changed)
netlify/functions/   ← NEW: the two server functions
netlify/lib/         ← NEW: shared server code
```

Put both folders at the **root of your Netlify site**, the same level where
`training/` already lives. `netlify/` must NOT go inside `training/`.

## 1. Get a Gemini API key

1. Go to **aistudio.google.com** → **Get API key** → **Create API key**
   (create it in a new Google Cloud project, e.g. "Dialed1n call import").
2. **Turn on billing for that project (Paid tier).** These are real calls with
   customers' personal details. On Google's free tier, what you send may be
   used to improve Google's products. On the paid tier, it isn't.
3. Copy the key. Don't paste it into any file.

## 2. Add it to Netlify

Netlify → your site → **Site configuration → Environment variables → Add a variable**

| Key | Value | Required |
|---|---|---|
| `GEMINI_API_KEY` | the key from step 1 | **yes** |
| `GEMINI_MODEL` | leave unset (defaults to `gemini-3.8-flash`) | no |
| `FIREBASE_PROJECT_ID` | leave unset (defaults to `ai-training-12b27`) | no |
| `GEMINI_FALLBACK_MODEL` | leave unset (defaults to `gemini-3.6-flash`); `off` = never switch | no |
| `CALL_IMPORT_TIME_LIMIT_MS` | leave unset (22000 = each request answers within 22 s) | no |

Scope: **Functions** (or "All scopes"). Then redeploy, because functions
only pick up new variables on the next deploy.

## 3. Deploy — the functions need a real deploy

Drag-and-drop deploys may skip server functions. Use one of these:

- **Git-connected site:** commit `netlify/` and `training/` and push.
- **Netlify CLI** (from the site's root folder):
  ```
  npm install -g netlify-cli
  netlify login
  netlify link          # once, pick your Dialed1n site
  netlify deploy --prod
  ```

No npm packages are needed. The functions use only built-in Node features.

**Check it worked:** Netlify → your site → **Logs → Functions**. You should
see `call-import-upload` and `call-import-analyze`.

If your `netlify.toml` sets a custom `functions = "..."` directory, move the
two files from `netlify/functions/` there, and keep `netlify/lib/` next to it
so the `../lib/call-import.mjs` import still resolves.

## 4. Firebase

Nothing to change. No rule changes and no new collections. The functions
check the signed-in manager's own profile with that manager's own sign-in,
through your existing rules.

## 5. Test one real call

1. Pick a short call (2–5 minutes) for the first try.
2. Manager portal → Training Content → **Import Real Call**.
3. Enter a name, choose the recording, and paste the rough transcript
   exactly as you have it. Don't clean it up.
4. Click **Analyze Call**. You'll see "Preparing… / Uploading… / AI is
   separating who said what…". Allow up to a minute.
5. On Review Call, read each block against the recording. Fix speakers or
   words, then click **Create Training Scenario**.
6. In the editor, add coaching notes and **Save as Draft** first. Publish
   when you're happy with it.

If it fails, the red box says why. Your name, file and transcript stay in
place, so just click Analyze Call again.

## Limits

- Recordings up to 90 minutes and 200 MB (MP3, WAV, M4A).
- Each analysis has to finish in under 60 seconds (Netlify's limit). Calls
  up to roughly 30 minutes should be fine. If a very long call times out,
  split the recording and transcript in two.
- Audio is sent to Google only for the analysis and deleted right after.
  Anything missed is deleted by Google automatically within 48 hours.
  Nothing is stored in Firebase.

## If Google says it's busy (HTTP 503)

The app now retries on its own. The server tries Google up to 4 times per
request, once on the backup model, and the page repeats the whole analysis up
to 2 more times without uploading the audio again. You only see an error if
every attempt fails. Your recording, name and transcript stay filled in.

## AI diagnostics (troubleshooting)

Open the manager page with `?diag=1` on the end, for example
`https://YOUR-SITE.netlify.app/training/manager.html?diag=1`.
Go to Training Content → Import Real Call, fill in all three fields, and click
**Run AI diagnostics**. It runs tests A–G one at a time (text only, a tiny
test tone, one part, all parts, without the JSON schema, without thinking,
and on the fallback model), then shows what Google answered for each.
Click **Copy report** to share it. The report contains only results, status
codes, timings and sizes, never call audio, transcript text or AI answers.

## No transcript? "Transcribe it for me"

Under the Rough Transcript box, click **Transcribe it for me** after choosing
the recording. The call is cut into 5-minute pieces, transcribed word for word
by the same Gemini key (up to 3 pieces at once), and the text is put in the
box. Check it, fix anything that's wrong, then click Analyze Call as usual.
Nothing new to set up in Netlify. It uses the same GEMINI_API_KEY.
