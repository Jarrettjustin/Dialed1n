/* POST /api/call-import/diagnose   (managers only; temporary troubleshooting)

   Runs ONE isolated Gemini test per request, so each fits in Netlify's 60 s:
     A  text only (no audio), same model, JSON schema + thinking
     B  a tiny 2-second test tone the server makes itself + a 6-word transcript
     C  the first uploaded part of your call + your transcript
     D  all uploaded parts + your transcript  (the exact real request)
     E  D without structured output (JSON schema)
     F  D without thinkingConfig
     G  D on the fallback model
   Body: { test: "A".."G", files: ["files/..."], transcript: "..." }

   Each test makes a single attempt with no retries, so it shows exactly what
   Google answers. The report has only: pass/fail, HTTP status, Google's
   short error status/message (key scrubbed), time taken, finish reason,
   how many speaker turns came back, and part sizes. It never returns or
   logs the audio, the transcript or the AI's answer. It does not delete
   your uploaded parts; the page deletes them when all tests are done. */
import {
  handler, requireManager, apiKey, env, requestedModel, requestedOptions, splitWords, isFileName, waitActive, fileFacts,
  buildGenerateBody, generateOnce, readCandidate, turnsFromAi, fallbackModel, logGoogle,
  uploadToGemini, deleteFiles, ApiError, DEFAULT_MODEL, MAX_FILES
  , requestBudget
} from "../lib/call-import.mjs";

const TEST_MS = () => requestBudget() - 2000;

function toneWav(seconds) {
  const rate = 8000, n = rate * seconds, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(6000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  return new Uint8Array(buf);
}

export default handler(async (req) => {
  await requireManager(req);
  const key = apiKey();
  let body;
  try { body = await req.json(); } catch (e) { throw new ApiError(400, "bad_request", "Unreadable request."); }
  const test = String(body.test || "").toUpperCase();
  const files = Array.isArray(body.files) ? body.files.filter(isFileName).slice(0, MAX_FILES) : [];
  const transcript = typeof body.transcript === "string" ? body.transcript : "";
  const primary = requestedModel(body);
  let model = primary, parts = [], words = splitWords(transcript), opts = {}, temp = null;
  const report = { ok: true, test, model, pass: false };

  try {
    if (test === "A") { words = ["Hello", "there,", "hi."]; }
    else if (test === "B") {
      temp = await uploadToGemini(toneWav(2), "audio/wav", key);
      parts = await waitActive([temp], key, 10000);
      words = ["Hello", "how", "are", "you?", "Fine", "thanks."];
    } else {
      if (!files.length || !words.length) throw new ApiError(400, "bad_request", "Tests C-G need the uploaded call parts and the transcript.");
      const use = test === "C" ? files.slice(0, 1) : files;
      const facts = await fileFacts(use, key);
      report.audioParts = use.length;
      report.audioBytes = facts.reduce((a, f) => a + f.bytes, 0);
      report.audioTypes = Array.from(new Set(facts.map(f => f.mimeType))).join(",");
      report.words = words.length;
      parts = await waitActive(use, key, 10000);
      if (test === "E") opts.schema = false;
      if (test === "F") opts.thinking = false;
      if (test === "G") {
        model = fallbackModel(primary);
        if (!model) { report.skipped = "No fallback model is configured (GEMINI_FALLBACK_MODEL is off)."; return report; }
        report.model = model;
      }
      if (["C", "D", "E", "F", "G"].indexOf(test) === -1) throw new ApiError(400, "bad_request", "Unknown test.");
    }

    const t = Date.now();
    const r = await generateOnce(model, buildGenerateBody(parts, words, opts), key, TEST_MS());
    report.ms = Date.now() - t;
    report.http = r.status;
    if (!r.ok) {
      const g = await logGoogle("diagnose-" + test, r, key, "model=" + model);
      report.googleStatus = g.googleStatus;
      report.googleMessage = g.googleMessage;
      return report;
    }
    const out = await readCandidate(r, model);
    report.finishReason = out.finishReason;
    try { report.turns = turnsFromAi(out.text, words).length; report.pass = true; }
    catch (e) { report.turns = 0; report.pass = test === "E"; report.note = test === "E" ? "Answered (plain text, as expected without a schema)." : "Answered, but not in the expected JSON shape."; }
    return report;
  } catch (e) {
    if (e instanceof ApiError) {
      report.error = e.code; report.googleMessage = e.message; report.http = report.http || e.status;
      return report;
    }
    throw e;
  } finally {
    if (temp) await deleteFiles([temp], key);
  }
});

export const config = { path: "/api/call-import/diagnose" };
