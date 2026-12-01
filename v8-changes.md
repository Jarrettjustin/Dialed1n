# Dialed1n Call Training v8: no more timeouts, transcript first

## Why v7 said "The analysis timed out"

That exact message (with no other text) means **Netlify cut the request off**
before our code could answer. The server code gave each request up to 56 s
because Netlify's docs say 60, but this site's real limit is shorter (older
sites get 10-26 s), or a slow Google answer ran past it.

## What v8 changes

1. **Transcribes ALL of the call first.** The recording is cut into
   ~90-second pieces and up to 3 are transcribed at once. The box fills in as
   they finish. When that's done, the whole transcript is in the box and stays
   there, even if speaker separation fails afterwards.
2. **Then separates speakers** in ~3-minute sections, one after another. Each
   section is told how the previous one ended, so Agent/Client stay consistent.
3. **No request runs long.** Every server request answers within ~22 s
   ("timed out, try again" if Google is slow), so Netlify never cuts one off.
   The browser, which has no time limit, does the waiting:
   - it retries a slow or busy piece up to 3 times (3 s, 8 s, 15 s apart);
   - if a piece keeps timing out, it is **split in half** and each half is
     tried on its own (down to 20-second pieces);
   - same for separation sections (split into single pieces).
4. **Nothing finished is lost.** If it stops, finished pieces and sections
   are kept. The button then says **Continue...** and picks up where it
   stopped, without redoing finished work.
   - If transcription stops: what's done is already in the box.
   - If separation stops: "Your transcript is ready — speaker separation
     stopped at about 9:00"; click **Separate Speakers (continue)**.
5. **Transcribe it for me** uses the same robust process (transcript only).
   The main button then continues with separation, without re-transcribing.
6. A random-looking file name ("REc45de9f...") gets the default scenario name
   "Imported call – <date>" instead. Normal file names are kept.

## Optional setting

`CALL_IMPORT_TIME_LIMIT_MS` (Netlify environment variable). This is how long
one request may run. Default 22000 (22 s); allowed range 8000–56000. Only
change it if Netlify support confirms a different function limit for your
site.

## Deploy

Same as v7: deploy the whole folder with the Netlify CLI or Git, then reload
the manager page (the files are versioned `?v=8`, so the browser won't keep
the old ones). No Firebase changes, no new keys.
