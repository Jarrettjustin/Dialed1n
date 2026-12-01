/* POST /api/call-import/analyze
   Body: { transcript: "<rough transcript>", files: ["files/...", ...] }  (files in call order)
         or { cleanup: true, files: [...] } to just delete uploaded audio.
         keepOnTransient: true keeps the audio when Google is only
         temporarily unavailable, so the browser can retry the analysis.
   Auth: Authorization: Bearer <Firebase ID token of a manager>.
   Returns: { ok: true, turns: [ { speaker: "agent"|"client", text } ] }

   The uploaded audio is deleted from Gemini as soon as this finishes,
   whether it worked or not. */
import {
  handler, requireManager, apiKey, env, requestedModel, requestedOptions, splitWords, isFileName, waitActive,
  askGemini, turnsFromAi, suggestedVoiceFromAi, deleteFiles, ApiError,
  DEFAULT_MODEL, MAX_TRANSCRIPT_CHARS, MAX_WORDS, MAX_FILES
  , requestBudget
} from "../lib/call-import.mjs";

const LIMIT_MS = () => requestBudget();   /* see requestBudget() in lib */

export default handler(async (req) => {
  const t0 = Date.now();
  await requireManager(req);
  const key = apiKey();

  let body;
  try { body = await req.json(); } catch (e) { throw new ApiError(400, "bad_request", "The request wasn't readable. Reload and try again."); }
  const transcript = typeof body.transcript === "string" ? body.transcript : "";
  const files = Array.isArray(body.files) ? body.files : [];

  if (!files.length || !files.every(isFileName) || files.length > MAX_FILES) {
    throw new ApiError(400, "no_audio", "The call recording is missing. Choose the audio file and try again.");
  }
  /* The browser calls this with cleanup:true when an attempt fails before
     analysis, so uploaded audio doesn't wait 48 hours to expire. */
  if (body.cleanup === true) { await deleteFiles(files, key); return { ok: true }; }

  let keep = false;
  try {
    if (!transcript.trim()) throw new ApiError(400, "no_transcript", "Paste the rough transcript before analyzing.");
    if (transcript.length > MAX_TRANSCRIPT_CHARS) throw new ApiError(413, "transcript_too_long", "That transcript is too long for one analysis. Split the call in two.");
    const words = splitWords(transcript);
    if (words.length > MAX_WORDS) throw new ApiError(413, "transcript_too_long", "That transcript is too long for one analysis. Split the call in two.");

    const ready = await waitActive(files, key, Math.min(15000, Math.floor(LIMIT_MS() / 3)));
    const remaining = LIMIT_MS() - (Date.now() - t0);
    if (remaining < 6000) throw new ApiError(504, "ai_timeout", "The AI took too long to get ready. Try again.", { retryable: true });

    const out = await askGemini(ready, words, key, requestedModel(body), remaining - 2000, typeof body.context === "string" ? body.context.slice(0, 3000) : "", requestedOptions(body));
    const turns = turnsFromAi(out.text, words);
    return { ok: true, turns, suggestedClientVoice: suggestedVoiceFromAi(out.text), words: words.length, model: out.model, tries: out.tries };
  } catch (e) {
    /* Google was only temporarily unavailable: keep the uploaded audio so
       the browser can retry without uploading it again. It's deleted when
       the retry finishes, or by Google automatically after 48 hours. */
    if (body.keepOnTransient === true && e instanceof ApiError && e.extra && e.extra.retryable) keep = true;
    throw e;
  } finally {
    if (!keep) await deleteFiles(files, key);
  }
});

export const config = { path: "/api/call-import/analyze" };
