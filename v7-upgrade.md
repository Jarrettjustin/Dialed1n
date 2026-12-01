# Dialed1n Call Training v7 — audio-only import

## Use it

1. Open Manager → Training Content → Import Real Call.
2. Upload your MP3, WAV or M4A. Scenario name is filled from the filename if blank.
3. Leave Transcript blank. Click **Transcribe & Separate Speakers**.
4. Review the Agent and Client cards. Listen to each section, fix text or change its speaker. **Split at cursor** makes the text after the caret a new turn with the opposite speaker. **Swap all Agent / Client labels** reverses every role. **Copy labeled transcript** copies the edited conversation.
5. Create the training scenario, review it in the existing editor, and save/publish normally.

You can still paste an existing transcript and separate it without replacing its words. The smaller Transcribe it for me button remains available if you only want plain text first.

## What changed

- One action automatically transcribes audio and separates speakers, then opens review.
- Audio-only imports use sections of at most three minutes. A quiet interval near each boundary is preferred when available; samples are contiguous without overlap or omissions. A boundary can still fall in speech when no quiet interval is found.
- Each section is uploaded once, transcribed, then separated in a separate request using that same temporary file. The separator returns word indexes, and the server reconstructs turns from the exact transcript. It cannot rewrite the transcript.
- Previous section's last turns are sent as limited context to help maintain Agent / Client roles. Sections run sequentially for continuity.
- Completed sections are retained in page memory if an import fails. Retry resumes unfinished sections. Refreshing or leaving the importer discards this memory.
- Playback buttons jump to the start of the section containing a turn. These are section references, not word-level timestamps.
- Oversized generated transcripts produce an error rather than silently cutting off text.
- No extra functions or credentials: the existing four functions and GEMINI_API_KEY are used. Audio retained after transcription is deleted after separation or failure cleanup.

## Update the existing deployment

Use the same Netlify project and existing environment variables. Deploy the **whole unzipped folder** through Netlify CLI or your existing Git workflow, so both browser files and functions update together. Do not rely on a static-only drag-and-drop deploy. This package includes netlify.toml with the functions directory specified.

From the unzipped folder, if the Netlify CLI is installed:

```sh
netlify link
netlify status
netlify deploy --prod --dir=. --functions=netlify/functions
```

Check that status names your existing Dialed1n training site before deploying. Reload the manager page afterward. Firebase data, rules, recorder, scenario format and normal save/publish workflow are unchanged.

## Validation and limitations

Run `node tests/v7-tests.mjs` from this folder. This covers bounded contiguous sectioning, quiet boundary selection, completed-section retry, chronological reconstruction, verbatim separation, context, real function handlers with signed mock Firebase tokens, cleanup and authentication. AI/Firebase responses are mocked.

The browser test requires Playwright and a Chromium installation; set CODEX_PRIMARY_RUNTIME_NODE_MODULES to the parent directory containing playwright, then run `node tests/v7-browser.cjs` from this folder. It exercises the real browser WAV decoder and import controls with mocked server responses.

The browser test was prepared but could not run in this environment: Chromium is absent and its download failed. Browser layout, real browser decoding and interaction therefore remain unverified here. JavaScript syntax checks and the 23 automated Node checks passed.

Actual words and speaker labels still need review. AI can mishear names, overlapping voices or quiet speech, and can assign the wrong role. This package has not been tested with a live Gemini key or your signed-in Firebase accounts. Short sections reduce each request's workload but cannot guarantee a provider response before a hosting timeout. Existing pasted-transcript analysis still uses the original whole-call path. The training editor retains its 29-exchange limit.
