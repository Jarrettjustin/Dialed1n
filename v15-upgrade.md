# Call Training v15 — automatic expressive AI client audio

## Deploy

Deploy the full extracted folder through your existing Netlify Git build or Netlify CLI, including the new `training/client-voice.js`, `netlify/functions/call-import-tts.mjs`, and `netlify/lib/client-voice.mjs` files. A static drag-and-drop upload does not build the server functions.

Keep the existing `GEMINI_API_KEY` in Netlify's Functions environment. No additional provider account or Firebase rule change is needed. The Google project behind that key must have access/quota for the selected TTS model. Model access is only verified by a real production request; it was not possible to use your key during this build.

The default is **Gemini 3.8 Flash TTS** for expressive delivery. **Flash-Lite TTS** is available for lower-cost generation. Voice generation has its own model selector; the existing analysis-model dropdown is retained. The server also accepts an optional `GEMINI_TTS_MODEL` default, although selections in the UI take precedence.

Reload the manager page after deployment. The CSS, importer, Store module, and client-voice script have `?v=15` version tags.

## Use

1. Import and transcribe a recording as usual. Speaker analysis now also produces short delivery notes for the Client turns and suggests a stock synthetic voice.
2. On Review Call, choose the client voice/model if desired. Automatic client audio is **on by default**. Delivery notes are editable on each green Client card. The optional Play AI voice button is available, but there is no preview or approval gate.
3. Click **Create Training Scenario**. The normal editor opens and automatically generates the customer audio. Progress and any failed lines are shown. Each completed clip fills its normal customer-audio slot.
4. When generation finishes, **Save as Draft** or **Publish Scenario**. Trainees play the saved recordings, without another TTS generation request on each practice.

The generated voice performs the reviewed customer words with delivery guided by the source call; it is an approximation, not an identity clone or a promise of identical emotion/timing. The same chosen stock voice is used across the scenario.

## Editing and retries

- Each customer step has a Delivery / emotion field and Generate / Regenerate AI voice button.
- Generate missing / changed reuses current saved clips and retries missing/stale ones. It also reuses identical generated pieces in memory during the current page session.
- Changing customer wording, delivery, voice, or voice model marks generated audio stale. With Require current customer audio enabled, publishing waits for regeneration. Manual uploaded/recorded overrides are accepted as current audio.
- Long lines are divided into short requests and joined into one WAV for the step. Slow/oversized requests are split further where possible. Transient failures/rate limits retry a bounded number of times.
- Stop generation keeps completed clips. Stop, then Save as Draft to preserve partial progress for later. Refreshing/leaving without saving still loses unsaved editor state, just as before.
- If you intentionally turn off Require current customer audio, missing lines use the existing browser voice. Stale AI clips are removed from the edited scenario before saving changed text, so old words are not silently published against a new caption.
- Older scenarios without source-call delivery notes can use natural delivery or notes entered manually. Reimport the original call to infer delivery from its recording.

## Save/cancel behavior

Generated uploads use the existing team-scoped Store upload path and editor ownership lists. Old saved recordings remain until a replacement scenario save succeeds. Cancel removes session uploads; a late upload from a stopped/cancelled run is removed instead of being attached to a different editor. Replacing audio manually during generation prevents the late AI result from overwriting it.

## Server behavior

`POST /api/call-import/tts` requires the existing manager Firebase authentication. Credentials are read only from Netlify, never from a browser-supplied key. The endpoint makes a stateless Gemini Interactions request (`store:false`) with spoken text separate from structured delivery metadata.

It validates the WAV output and duration. Existing WAV headers are preserved; a header is added only if the provider returns supported raw PCM. Audio, transcript text, delivery notes, API keys, and provider messages containing them are not logged. The endpoint accepts only the supported stock voices and TTS models.

Generated settings and provenance are retained by Store serialization so reopening a saved scenario knows whether its audio matches the current words and voice. Existing Firestore/Storage rules allow these fields and the current audio paths; no new collection is introduced.

## Verification

- 22 existing v7 backend/import checks passed.
- 36 existing v12 model/range/feedback checks passed.
- 34 new v15 checks passed for request validation, structured delivery, WAV/PCM handling, style preservation through conversion, voice metadata serialization, team stamping, authenticated manager-only TTS, secret handling, and model/quota errors.
- The existing v14 browser/layout regression passed.
- The new v15 browser test uses the actual manager HTML, importer, editor, audio UI, and Store step serializer, with simulated Google/Firebase services. It checks automatic attachment, optional preview cache reuse, a partial failure and retry, consistent voice settings, persistence/reopen, stale-audio publish blocking, failed-save safety, in-flight cancellation cleanup, manual replacement safety, browser fallback, long-line WAV joining, cache reuse, adaptive splitting, rate-limit recovery, and mobile layout.

No production key or real customer call was used, so the provider's production availability and subjective voice quality were not live-tested.

Official API references used:
https://ai.google.dev/gemini-api/docs/speech-generation
https://ai.google.dev/gemini-api/docs/interactions-overview
