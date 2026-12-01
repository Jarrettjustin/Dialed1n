/* POST /api/call-import/transcribe
   Body: { file: "files/...", part: 1, parts: 6, keepOnTransient: true }
   Auth: Authorization: Bearer <Firebase ID token of a manager>.
   Returns: { ok: true, text: "word-for-word transcript of this piece" }

   The browser cuts the recording into ~5-minute pieces, uploads each through
   /api/call-import/upload, and calls this once per piece (a few at a time),
   so every request stays well inside Netlify's 60-second limit. It joins
   the pieces in order and puts the text in the Rough Transcript box, where
   the manager can check it before Analyze Call.

   Uses the same retries/backup model as the analysis. The piece is deleted
   from Google when this finishes, unless Google was only temporarily busy
   and the browser asked to keep it for a retry. Nothing is logged except
   status codes; never the audio or the transcript. */
import {
  handler, requireManager, apiKey, env, requestedModel, requestedOptions, isFileName, waitActive,
  buildTranscribeBody, generateWithRetry, cleanTranscript, deleteFiles, ApiError, DEFAULT_MODEL
  , requestBudget
} from "../lib/call-import.mjs";

const LIMIT_MS = () => requestBudget();   /* see requestBudget() in lib */

export default handler(async (req) => {
  const t0 = Date.now();
  await requireManager(req);
  const key = apiKey();
  let body;
  try { body = await req.json(); } catch (e) { throw new ApiError(400, "bad_request", "The request wasn't readable. Reload and try again."); }
  const file = body.file;
  if (!isFileName(file)) throw new ApiError(400, "no_audio", "The call recording is missing. Choose the audio file and try again.");
  const parts = Math.max(1, Math.min(100, parseInt(body.parts, 10) || 1));
  const part = Math.max(1, Math.min(parts, parseInt(body.part, 10) || 1));

  let keep = false;
  try {
    const ready = (await waitActive([file], key, Math.min(15000, Math.floor(LIMIT_MS() / 3))))[0];
    const remaining = LIMIT_MS() - (Date.now() - t0);
    if (remaining < 6000) throw new ApiError(504, "ai_timeout", "The AI took too long to get ready. Try again.", { retryable: true });
    const out = await generateWithRetry(() => buildTranscribeBody(ready, part, parts), key,
                                        requestedModel(body), remaining - 2000, requestedOptions(body));
    keep = body.keepForAnalysis === true;
    return { ok: true, text: cleanTranscript(out.text), part, model: out.model, tries: out.tries };
  } catch (e) {
    if (body.keepOnTransient === true && e instanceof ApiError && e.extra && e.extra.retryable) keep = true;
    throw e;
  } finally {
    if (!keep) await deleteFiles([file], key);
  }
});

export const config = { path: "/api/call-import/transcribe" };
