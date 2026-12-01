/* ===========================================================================
   netlify/lib/call-import.mjs — shared server code for "Import Real Call".

   Used by two Netlify Functions:
     netlify/functions/call-import-upload.mjs   POST /api/call-import/upload
     netlify/functions/call-import-analyze.mjs  POST /api/call-import/analyze

   The Gemini API key lives ONLY in the Netlify environment variable
   GEMINI_API_KEY. It is read here, on the server, and is never returned to
   the browser.

   PRIVACY: these are real recorded calls. Nothing in this file logs the
   transcript, the audio, or the AI's answer. Errors are logged as a short
   code and HTTP status only.
   ========================================================================= */

import { runScoped, setScopeTeam, guardScope, recordScoped, geminiTokens, featureName } from './usage.mjs';
import crypto from "node:crypto";

export const GEMINI_BASE = "https://generativelanguage.googleapis.com";
export const DEFAULT_MODEL = "gemini-3.8-flash";
/* Used only after the main model fails with a temporary server error
   (overloaded/unavailable). Override with GEMINI_FALLBACK_MODEL; set it to
   "off" to never switch models. */
export const DEFAULT_FALLBACK_MODEL = "gemini-3.6-flash";
/* Only speaker-change markers come back (~15 tokens per turn), so this is
   ample for a long call plus "low" thinking. Was 32768. */
export const MAX_OUTPUT_TOKENS = 16384;
/* HTTP statuses Google documents as temporary: retry these. */
export const TRANSIENT_HTTP = [408, 429, 500, 502, 503, 504];
export const DEFAULT_PROJECT = "ai-training-12b27";   /* the training Firebase project (public id) */

export const MAX_SEGMENT_BYTES = 4400000;   /* Netlify buffers ~4.5 MB of binary per request */
export const MAX_TRANSCRIPT_CHARS = 250000;
export const MAX_WORDS = 30000;
export const MAX_FILES = 25;
export const AI_TIMEOUT_MS = 47000;         /* Netlify stops sync functions at 60 s */

/* How long ONE request may run before it answers "timed out, try again".
   Netlify's docs say 60 s, but sites can have a lower limit (10-26 s on
   older plans), and a request Netlify cuts off returns no message at all.
   So every request finishes well inside the smallest common limit, and the
   browser (which has no time limit) does the waiting and retrying.
   Override with the Netlify env var CALL_IMPORT_TIME_LIMIT_MS. */
export function requestBudget() {
  const v = parseInt(env("CALL_IMPORT_TIME_LIMIT_MS", "22000"), 10);
  return Math.max(8000, Math.min(56000, isFinite(v) ? v : 22000));
}

const STAFF = ["employer", "manager", "provider", "admin"];
const AUDIO_TYPES = ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/ogg"];

/* --------------------------------------------------------------------- */
/* responses                                                              */
/* --------------------------------------------------------------------- */

export class ApiError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra || null; }
}

export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

/* One wrapper for both functions: consistent errors, no content in logs. */
export function handler(fn) {
  /* v46: every request runs in a usage scope; requireManager() fills in the
     Team ID so Gemini/ElevenLabs spend is billed to the right company. */
  return async (req, context) => runScoped({ workspace: "training", feature: featureName(safePath(req)) }, async () => {
    try {
      if (req.method !== "POST") throw new ApiError(405, "method", "Use POST.");
      return json(200, await fn(req, context));
    } catch (e) {
      if (e && e.code === "usage_limit") {
        console.warn("call-import 402 usage_limit");
        return json(402, Object.assign({ ok: false, code: e.code, message: e.message }, e.extra || {}));
      }
      if (e instanceof ApiError) {
        console.warn("call-import", e.status, e.code);
        return json(e.status, Object.assign({ ok: false, code: e.code, message: e.message }, e.extra || {}));
      }
      console.error("call-import 500", e && e.name);
      return json(500, { ok: false, code: "server", message: "Something went wrong on the server. Try again." });
    }
  });
}
function safePath(req) { try { return new URL(req.url).pathname; } catch (e) { return "training"; } }

export function env(name, fallback) {
  const v = (globalThis.Netlify && Netlify.env && Netlify.env.get(name)) || process.env[name];
  return v || fallback || "";
}

export function apiKey() {
  const k = env("GEMINI_API_KEY");
  if (!k) throw new ApiError(500, "config", "The AI isn't set up yet: GEMINI_API_KEY is missing in Netlify.");
  return k;
}

/* Model choices use the existing server key. Only IDs, never credentials,
   cross the browser boundary. ListModels verifies availability for that key. */
export const MODEL_CHOICES = [
  { id: "gemini-4-argon", label: "Gemini 4 Argon" },
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (preview)" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
  { id: "gemini-3-flash-preview", label: "Gemini 3 Flash (preview)" },
  { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro (legacy access)" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (legacy access)" }
];
export function isCallModel(id) {
  return typeof id === "string" && /^gemini-[a-z0-9][a-z0-9._-]{0,100}$/.test(id) &&
    !/(?:image|tts|live|robotics|embedding|transcribe|omni|banana)/i.test(id);
}
export function requestedModel(body = {}) {
  if (body.model === undefined || body.model === "") return env("GEMINI_MODEL", DEFAULT_MODEL);
  if (!isCallModel(body.model)) throw new ApiError(400, "bad_model", "Choose a Gemini call-analysis model from the dropdown.");
  return body.model;
}
export function requestedOptions(body = {}) {
  // An explicit selection stays on that model unless the manager opts in.
  return { allowFallback: body.allowFallback === true || (!body.model && body.allowFallback !== false) };
}
export async function listCallModels(key) {
  const found = new Map();
  let token = "";
  const until = Date.now() + requestBudget() - 3000;
  for (let page = 0; page < 10; page++) {
    if (Date.now() >= until) throw new ApiError(504, "models_timeout", "The model list took too long. Try Refresh models again.");
    const url = GEMINI_BASE + "/v1beta/models?pageSize=1000" + (token ? "&pageToken=" + encodeURIComponent(token) : "");
    const r = await fetchT(url, { headers: { "x-goog-api-key": key } }, Math.max(1, Math.min(10000, until - Date.now())));
    if (!r.ok) { await logGoogle("models", r, key); throw aiHttpError(r.status, "models"); }
    const data = await r.json();
    for (const m of data.models || []) {
      const id = String(m.name || "").replace(/^models\//, "");
      if (isCallModel(id) && (m.supportedGenerationMethods || []).includes("generateContent")) {
        found.set(id, { id, label: String(m.displayName || id).slice(0, 150) });
      }
    }
    token = data.nextPageToken || "";
    if (!token) break;
  }
  const known = MODEL_CHOICES.map(m => ({ ...m, available: found.has(m.id) }));
  const knownIds = new Set(known.map(m => m.id));
  return known.concat([...found.values()].filter(m => !knownIds.has(m.id)).map(m => ({ ...m, available: true })));
}

/* --------------------------------------------------------------------- */
/* auth — only signed-in, active managers of the training project         */
/* --------------------------------------------------------------------- */

const CERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certCache = { at: 0, maxAge: 0, certs: null };

function b64urlJson(s) { return JSON.parse(Buffer.from(s, "base64url").toString("utf8")); }

async function googleCerts() {
  const now = Date.now();
  if (certCache.certs && now - certCache.at < certCache.maxAge) return certCache.certs;
  const r = await fetch(CERT_URL);
  if (!r.ok) throw new ApiError(503, "auth_unavailable", "Couldn't check your sign-in. Try again in a moment.");
  const m = /max-age=(\d+)/.exec(r.headers.get("cache-control") || "");
  certCache = { at: now, maxAge: (m ? parseInt(m[1], 10) : 3600) * 1000, certs: await r.json() };
  return certCache.certs;
}

/* Verifies a Firebase ID token with Node's built-in crypto (no service
   account, no npm packages): RS256 signature against Google's published
   certs, then audience, issuer and expiry for THIS Firebase project. */
export async function verifyIdToken(token, projectId) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new ApiError(401, "auth", "Please sign in again.");
  let header, payload;
  try { header = b64urlJson(parts[0]); payload = b64urlJson(parts[1]); }
  catch (e) { throw new ApiError(401, "auth", "Please sign in again."); }
  if (header.alg !== "RS256" || !header.kid) throw new ApiError(401, "auth", "Please sign in again.");

  const certs = await googleCerts();
  const pem = certs[header.kid];
  if (!pem) { certCache.certs = null; throw new ApiError(401, "auth", "Please sign in again."); }

  const ok = crypto.createVerify("RSA-SHA256")
    .update(parts[0] + "." + parts[1])
    .verify(pem, Buffer.from(parts[2], "base64url"));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || payload.aud !== projectId ||
      payload.iss !== "https://securetoken.google.com/" + projectId ||
      !payload.sub || typeof payload.exp !== "number" || payload.exp < now ||
      (typeof payload.iat === "number" && payload.iat > now + 300)) {
    throw new ApiError(401, "auth", "Your sign-in expired. Reload the page and try again.");
  }
  return payload;
}

/* Reads users/{uid} through the Firestore REST API *as that user*, so the
   existing security rules decide what we may see. Same role test as
   store.js: trimmed, lowercase, manager is a synonym for employer. */
export async function requireManager(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") || "");
  if (!m) throw new ApiError(401, "auth", "Please sign in again.");
  const projectId = env("FIREBASE_PROJECT_ID", DEFAULT_PROJECT);
  const claims = await verifyIdToken(m[1], projectId);

  const url = "https://firestore.googleapis.com/v1/projects/" + projectId +
              "/databases/(default)/documents/users/" + encodeURIComponent(claims.sub);
  const r = await fetch(url, { headers: { authorization: "Bearer " + m[1] } });
  if (!r.ok) throw new ApiError(403, "forbidden", "Your account doesn't have manager access.");
  const f = ((await r.json()) || {}).fields || {};
  const val = k => (f[k] && typeof f[k].stringValue === "string" ? f[k].stringValue : "");
  const role = val("role").trim().toLowerCase();
  const status = (val("status") || "active").trim().toLowerCase();
  if (STAFF.indexOf(role) === -1 || status === "disabled" || !val("teamId")) {
    throw new ApiError(403, "forbidden", "Only managers can import calls.");
  }
  setScopeTeam(val("teamId"), claims.sub);
  return { uid: claims.sub, teamId: val("teamId") };
}

/* --------------------------------------------------------------------- */
/* Gemini Files API                                                       */
/* --------------------------------------------------------------------- */

export function audioType(ct) {
  const t = String(ct || "").split(";")[0].trim().toLowerCase();
  return AUDIO_TYPES.indexOf(t) === -1 ? "" : (t === "audio/x-wav" || t === "audio/wave" ? "audio/wav" : t);
}

/* DIAGNOSTICS (temporary). When Google refuses a request, log only:
   which step failed, the HTTP status, and Google's own error status/message
   (e.g. "400 INVALID_ARGUMENT ..."), trimmed and with the API key scrubbed.
   Never the audio, the transcript, the key, or an AI answer. */
export async function logGoogle(stage, res, key, extra) {
  let gStatus = "", gMsg = "", retryAfterMs = 0;
  try {
    const j = await res.clone().json();
    if (j && j.error) {
      gStatus = String(j.error.status || j.error.code || "");
      gMsg = String(j.error.message || "");
      for (const d of (Array.isArray(j.error.details) ? j.error.details : [])) {
        const m = d && typeof d.retryDelay === "string" && /^(\d+(?:\.\d+)?)s$/.exec(d.retryDelay.trim());
        if (m) retryAfterMs = Math.round(parseFloat(m[1]) * 1000);
      }
    }
  } catch (e) { gMsg = "(non-JSON error body)"; }
  const ra = parseInt(res.headers.get("retry-after") || "", 10);
  if (!retryAfterMs && ra > 0) retryAfterMs = ra * 1000;
  gMsg = scrub(gMsg, key).replace(/\s+/g, " ").slice(0, 300);
  console.warn("call-import google-fail stage=" + stage + " http=" + res.status +
    (gStatus ? " google_status=" + gStatus : "") + (gMsg ? " google_message=\"" + gMsg + "\"" : "") +
    (retryAfterMs ? " retry_after_ms=" + retryAfterMs : "") + (extra ? " " + extra : ""));
  return { http: res.status, googleStatus: gStatus, googleMessage: gMsg, retryAfterMs };
}

function scrub(text, key) {
  let t = String(text || "");
  if (key) t = t.split(key).join("[key]");
  return t.replace(/AIza[0-9A-Za-z_\-]{20,}/g, "[key]");
}

/* Upload one audio segment with the Files API resumable protocol, matching
   Google's REST example (ai.google.dev/gemini-api/docs/files):
     1. POST /upload/v1beta/files with the key in the x-goog-api-key header
        (never in a URL) -> Google returns a one-time x-goog-upload-url.
     2. POST the bytes to that URL with X-Goog-Upload-Offset: 0 and
        X-Goog-Upload-Command: "upload, finalize". Like Google's example this
        sends no API key (the one-time URL is the authorization) and lets
        fetch set Content-Length from the body.
   Returns the file's resource name ("files/..."). */
export async function uploadToGemini(bytes, mime, key) {
  await guardScope();   /* v46: stop before uploading if the company is over its limit */
  const start = await fetchT(GEMINI_BASE + "/upload/v1beta/files", {
    method: "POST",
    headers: {
      "x-goog-api-key": key,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Header-Content-Type": mime,
      "content-type": "application/json"
    },
    body: JSON.stringify({ file: { display_name: "call-import-segment" } })
  }, 20000);
  if (!start.ok) {
    await logGoogle("upload-start", start, key, "bytes=" + bytes.byteLength + " mime=" + mime);
    throw aiHttpError(start.status, "upload-start");
  }
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (!uploadUrl) {
    console.warn("call-import google-fail stage=upload-start http=" + start.status +
      " reason=no-x-goog-upload-url upload_status=" + (start.headers.get("x-goog-upload-status") || "none"));
    throw new ApiError(502, "ai_error", "The AI service didn't open an upload for the audio (upload-start). Try again.");
  }

  const done = await fetchT(uploadUrl, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize"
    },
    body: bytes
  }, 40000);
  if (!done.ok) {
    await logGoogle("upload-finalize", done, key, "bytes=" + bytes.byteLength + " mime=" + mime);
    throw aiHttpError(done.status, "upload-finalize");
  }
  let info = null;
  try { info = await done.json(); } catch (e) { info = null; }
  const file = (info && info.file) || {};
  if (!isFileName(file.name)) {
    console.warn("call-import google-fail stage=upload-finalize http=" + done.status +
      " reason=unexpected-response has_file=" + !!(info && info.file) +
      " name_type=" + typeof file.name + " name_len=" + (typeof file.name === "string" ? file.name.length : 0));
    throw new ApiError(502, "ai_error", "The AI service didn't return an ID for the uploaded audio (upload-finalize). Try again.");
  }
  return file.name;
}

/* Google's file names are "files/" + an ID. Accept any letters, digits,
   dashes or underscores (the old check was lowercase-only and could reject
   a perfectly good upload); still blocks anything path-like. */
/* Size/type of uploaded parts, for the diagnostics report (no content). */
export async function fileFacts(names, key) {
  const out = [];
  for (const n of names) {
    const f = await getFile(n, key);
    out.push({ state: f.state || "", mimeType: f.mimeType || "", bytes: Number(f.sizeBytes || 0) });
  }
  return out;
}

export function isFileName(n) { return typeof n === "string" && /^files\/[A-Za-z0-9_-]{1,128}$/.test(n); }

async function getFile(name, key) {
  const r = await fetchT(GEMINI_BASE + "/v1beta/" + name, { headers: { "x-goog-api-key": key } }, 10000);
  if (r.status === 404) throw new ApiError(410, "audio_expired", "The uploaded audio expired. Click Analyze Call again.");
  if (!r.ok) { await logGoogle("file-status", r, key); throw aiHttpError(r.status, "file"); }
  return r.json();
}

/* Audio is usually ACTIVE immediately; give processing a short window. */
export async function waitActive(names, key, budgetMs) {
  const until = Date.now() + (budgetMs || 15000);
  const out = [];
  for (const name of names) {
    let f = await getFile(name, key);
    while (f.state === "PROCESSING" && Date.now() < until) {
      await new Promise(r => setTimeout(r, 1000));
      f = await getFile(name, key);
    }
    if (f.state !== "ACTIVE") {
      throw new ApiError(502, "ai_error", f.state === "FAILED"
        ? "The AI couldn't read this audio. Try a different export of the recording (MP3 or WAV)."
        : "The AI is still processing the audio. Wait a few seconds and click Analyze Call again.");
    }
    out.push({ uri: f.uri, mimeType: f.mimeType || "audio/wav" });
  }
  return out;
}

/* Best effort: calls are removed as soon as analysis ends, success or not.
   Anything missed is deleted by Google automatically after 48 hours. */
export async function deleteFiles(names, key) {
  await Promise.allSettled((names || []).filter(isFileName).map(n =>
    fetchT(GEMINI_BASE + "/v1beta/" + n, { method: "DELETE", headers: { "x-goog-api-key": key } }, 5000)));
}

/* --------------------------------------------------------------------- */
/* the analysis                                                           */
/* --------------------------------------------------------------------- */

/* The rough transcript, split on whitespace. Each word keeps its original
   spelling and punctuation; the AI only ever returns word NUMBERS, and the
   text of every turn is cut from these words. That makes it impossible for
   the AI to summarize, correct or rewrite what was said. */
export function splitWords(transcript) {
  return String(transcript || "").split(/\s+/).filter(Boolean);
}

export const SYSTEM_PROMPT = [
  "You are organizing a transcript of a real phone conversation between a sales Agent and a Client.",
  "You are receiving both the original audio recording and a rough transcript.",
  "Use the audio to determine speaker identity, speaker changes, and chronological turn boundaries.",
  "Use the supplied transcript as the primary source for the wording.",
  "Do not summarize. Do not improve grammar. Do not rewrite the sales conversation. Do not remove meaningful wording.",
  "Do not invent dialogue that isn't supported by the transcript/audio.",
  "Preserve filler words and imperfect grammar when they are present in the supplied transcript.",
  "Determine which voice is the Agent based on the conversation context (the Agent works for the company: introduces themselves and the company, mentions a recorded line, asks qualifying questions, explains benefits or plans).",
  "Determine which voice is the Client (the consumer being helped).",
  "Return the conversation in chronological order as structured Agent/Client turns.",
  "",
  "HOW TO ANSWER: every word of the transcript has a number in square brackets before it, like [0]Hello [1]my.",
  "You do not copy any words. For each turn return speaker and startWord: the number of the first word of that turn. For every turn also return deliveryStyle so it remains usable if a manager corrects a speaker label.",
  "deliveryStyle is a short (maximum 240 characters) description of AUDIBLE vocal delivery: pace, confidence/hesitation, emphasis, pauses and questioning inflection. Base it on this turn's audio, not assumptions about the person's life or motives.",
  "Do not invent laughter, sighs, or emotional intensity. If unclear, use natural conversational delivery. Keep stage directions out of the transcript wording.",
  "Return suggestedClientVoice as one of Kore, Aoede, Puck, Charon, Fenrir, Leda, Orus, Zephyr, Algenib. Choose a stock synthetic voice with a broadly suitable vocal character; do not claim identity cloning. If uncertain choose Charon.",
  "A turn runs from its startWord up to the word before the next turn's startWord, so every word belongs to exactly one turn and the words stay in their original order.",
  "The first turn must have startWord 0. startWord values must strictly increase.",
  "Rough transcripts have no speaker labels and often change speaker mid-sentence with no punctuation, for example '...how are you doing today I'm doing good Nice, so...' changes speaker at 'I'm' and again at 'Nice,'. Listen to the audio to place each change on the exact word.",
  "Short replies such as 'yes', 'yeah', 'okay', 'mm-hmm' are their own turn when the other person says them.",
  "speaker must be exactly \"agent\" or \"client\"."
].join("\n");

export const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    suggestedClientVoice: { type: "string", enum: ["Kore", "Aoede", "Puck", "Charon", "Fenrir", "Leda", "Orus", "Zephyr", "Algenib"] },
    turns: {
      type: "array",
      items: {
        type: "object",
        properties: {
          speaker: { type: "string", enum: ["agent", "client"] },
          startWord: { type: "integer" },
          deliveryStyle: { type: "string" }
        },
        required: ["speaker", "startWord"]
      }
    }
  },
  required: ["turns"]
};

export function buildUserText(words, parts) {
  return (parts > 1
      ? "The call recording is attached as " + parts + " consecutive audio parts, in order. Treat them as one continuous call.\n\n"
      : "The call recording is attached.\n\n") +
    "Rough transcript (" + words.length + " words, numbered from 0 to " + (words.length - 1) + "):\n\n" +
    words.map((w, i) => "[" + i + "]" + w).join(" ");
}

/* The generateContent request. opts lets the diagnostics switch single
   features off (structured output, thinking) to find which layer fails. */
export function buildGenerateBody(files, words, opts) {
  opts = opts || {};
  const gc = { maxOutputTokens: MAX_OUTPUT_TOKENS };
  if (opts.schema !== false) { gc.responseMimeType = "application/json"; gc.responseJsonSchema = RESPONSE_SCHEMA; }
  if (opts.thinking !== false) gc.thinkingConfig = { thinkingLevel: "low" };
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{
      role: "user",
      parts: files.map(f => ({ fileData: { mimeType: f.mimeType, fileUri: f.uri } }))
        .concat([{ text: buildUserText(words, files.length) + (opts.context ? "\n\nPrevious section for role continuity only (do not include these words in the output):\n" + opts.context : "") }])
    }],
    generationConfig: gc
  };
}

/* Transcription of one audio piece. Plain text only: the words exactly as
   spoken, no speaker labels, so the result drops straight into the
   "Rough transcript" box and the normal speaker analysis runs on it. */
export const TRANSCRIBE_PROMPT = [
  "Transcribe this phone call recording word for word.",
  "Write only the words that are spoken, in order, as plain text in a single paragraph.",
  "Do not add speaker names or labels, timestamps, headings, notes, or any commentary.",
  "Do not summarize, correct grammar, or clean up the wording. Keep filler words (um, uh, like), repeated words and false starts exactly as spoken.",
  "Use normal punctuation and capitalization. Write numbers the way they are said.",
  "If a word cannot be understood, write [inaudible]. If nobody speaks in the recording, reply with exactly: [no speech]"
].join("\n");

export function buildTranscribeBody(file, part, parts, opts) {
  opts = opts || {};
  const gc = { maxOutputTokens: 8192 };
  if (opts.thinking !== false) gc.thinkingConfig = { thinkingLevel: "low" };
  return {
    systemInstruction: { parts: [{ text: TRANSCRIBE_PROMPT }] },
    contents: [{ role: "user", parts: [
      { fileData: { mimeType: file.mimeType, fileUri: file.uri } },
      { text: parts > 1
          ? "This is piece " + part + " of " + parts + " of one call, so it may start or end in the middle of a sentence. Transcribe exactly what is in this piece."
          : "Transcribe the whole recording." }
    ] }],
    generationConfig: gc
  };
}

/* Accepts only a plain-text transcript; strips code fences or a leading
   "Transcript:" the model might add. Never trusts it blindly. */
export function cleanTranscript(text) {
  let t = String(text || "").replace(/^\s*```[a-z]*\s*|\s*```\s*$/gi, "");
  t = t.replace(/^\s*(transcript(ion)?\s*:)\s*/i, "").replace(/\s+/g, " ").trim();
  if (/^\[no speech\]$/i.test(t)) return "";
  return t.slice(0, 60000);
}

/* One generateContent call, no retries. Returns the raw Response. */
export async function generateOnce(model, body, key, timeoutMs) {
  await guardScope();   /* v46: monthly limit, checked once per request */
  // Gemini 2.5 uses thinkingBudget; Gemini 3/4 use thinkingLevel.
  body = structuredClone(body);
  const gc = body.generationConfig || {};
  if (gc.thinkingConfig && /^gemini-2\.5-/.test(model)) {
    gc.thinkingConfig = { thinkingBudget: /pro/.test(model) ? 1024 : 0 };
  } else if (gc.thinkingConfig && !/^gemini-[34][.-]/.test(model)) {
    delete gc.thinkingConfig;
  }
  return fetchT(GEMINI_BASE + "/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify(body)
  }, timeoutMs);
}

/* Pulls the text out of a successful response, or throws a clear error. */
export async function readCandidate(r, model) {
  const data = await r.json().catch(() => null);
  /* v46: bill the tokens to the company before anything can throw — Google
     charges for a MAX_TOKENS or blocked answer too. */
  const used = geminiTokens(data && data.usageMetadata);
  if (used) await recordScoped({ gemini: Object.assign({ model: model || "" }, used) });
  const cand = data && data.candidates && data.candidates[0];
  if (!cand) {
    if (data && data.promptFeedback && data.promptFeedback.blockReason) {
      throw new ApiError(502, "ai_blocked", "The AI declined to process this call. Check the audio and transcript and try again.");
    }
    throw new ApiError(502, "ai_malformed", "The AI returned an empty answer. Click Analyze Call to try again.");
  }
  if (cand.finishReason === "MAX_TOKENS") {
    throw new ApiError(502, "ai_malformed", "The call is too long for one analysis. Split the recording and transcript into two calls.");
  }
  return {
    finishReason: cand.finishReason || "",
    text: ((cand.content && cand.content.parts) || [])
      .filter(p => typeof p.text === "string" && !p.thought).map(p => p.text).join("")
  };
}

export function fallbackModel(primary) {
  const f = env("GEMINI_FALLBACK_MODEL", DEFAULT_FALLBACK_MODEL).trim();
  return !f || f.toLowerCase() === "off" || f === primary ? "" : f;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* generateContent with retries for Google's temporary errors
   (408/429/500/502/503/504 and dropped connections).

     try 1  main model
     try 2  main model      after ~1 s   (+ random 0-0.5 s)
     try 3  fallback model  after ~2 s   (only after two temporary failures)
     try 4  main model      after ~4 s

   A try only starts if at least MIN_TRY_MS remain in this function's budget,
   so retries can never push past Netlify's 60 s limit. Anything else
   (bad key, bad request, blocked) fails immediately, as before. If every
   try fails temporarily, the error is marked retryable so the browser can
   try the whole analysis again with the audio already uploaded. */
const MIN_TRY_MS = 12000;
export function askGemini(files, words, key, model, timeoutMs, context, options) {
  return generateWithRetry(() => buildGenerateBody(files, words, { context }), key, model, timeoutMs, options);
}

/* Same retry/fallback plan for any request body (used by analysis and by
   transcription). makeBody() returns a fresh body for each try. */
export async function generateWithRetry(makeBody, key, model, timeoutMs, options = {}) {
  const started = Date.now();
  const budget = timeoutMs || AI_TIMEOUT_MS;
  const left = () => budget - (Date.now() - started);
  const fb = options.allowFallback === false ? "" : fallbackModel(model);
  const plan = [model, model, fb || model, model];
  const delays = [0, 1000, 2000, 4000];
  let last = null, tries = 0, rateLimited = false, usedFb = false;

  for (let i = 0; i < plan.length; i++) {
    /* HTTP 429 = this key's requests-per-minute limit. Asking the same model
       again seconds later only uses up more of it, so after a 429 the only
       thing still worth trying is the backup model (it has its own limit);
       otherwise the browser waits as long as Google asks and tries again. */
    if (rateLimited) {
      if (!fb || usedFb) break;
      plan[i] = fb;
    }
    if (i > 0) {
      const wait = delays[i] + Math.floor(Math.random() * 500);
      if (left() - wait < MIN_TRY_MS) break;
      await sleep(wait);
    }
    if (left() < (i === 0 ? 5000 : MIN_TRY_MS)) break;
    const m = plan[i];
    if (m === fb && m !== model) usedFb = true;
    const body = makeBody();
    tries++;
    let r;
    try {
      r = await generateOnce(m, body, key, Math.max(5000, left()));
      /* A model may not take thinkingLevel; retry once without it. */
      if (r.status === 400 && body.generationConfig.thinkingConfig && left() >= 5000) {
        await logGoogle("generate", r, key, "retrying_without_thinkingConfig model=" + m);
        delete body.generationConfig.thinkingConfig;
        r = await generateOnce(m, body, key, Math.max(5000, left()));
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === "ai_unreachable") {           /* dropped connection: temporary */
        console.warn("call-import google-fail stage=generate reason=unreachable try=" + tries + " model=" + m);
        last = { http: 0, googleStatus: "UNREACHABLE", googleMessage: "" };
        continue;
      }
      if (e instanceof ApiError && e.code === "ai_timeout") {
        throw new ApiError(504, "ai_timeout", e.message, { retryable: true });
      }
      throw e;
    }
    if (r.ok) {
      if (tries > 1 || m !== model) console.warn("call-import generate-recovered try=" + tries + " model=" + m);
      const out = await readCandidate(r, m);
      return Object.assign(out, { model: m, tries });
    }
    const info = await logGoogle("generate", r, key, "try=" + tries + " model=" + m);
    if (r.status === 404) throw new ApiError(400, "model_unavailable", "The selected model (" + model + ") is unavailable for this API key. Refresh the model list and choose another model.");
    if (TRANSIENT_HTTP.indexOf(r.status) === -1) throw aiHttpError(r.status, "generate");
    last = info;
    if (r.status === 429) rateLimited = true;
  }

  if (last && last.http === 429) {
    throw new ApiError(429, "ai_rate_limit",
      "Your Google API key reached its requests-per-minute limit (HTTP 429 " + (last.googleStatus || "RESOURCE_EXHAUSTED") + ").",
      { retryable: true, retryAfterMs: Math.min(120000, Math.max(10000, last.retryAfterMs || 30000)),
        googleStatus: last.googleStatus || "", http: 429 });
  }

  const why = last ? (last.http ? "HTTP " + last.http : "") + (last.googleStatus ? " " + last.googleStatus : "") : "";
  throw new ApiError(503, "ai_busy",
    "Google\u2019s AI service is overloaded or unavailable right now (" + (why.trim() || "no response") + "). " +
    "It was tried " + tries + " time" + (tries === 1 ? "" : "s") + (fb ? ", including the backup model " + fb : "") + ".",
    { retryable: true, googleStatus: last ? last.googleStatus : "", http: last ? last.http : 0 });
}

/* Never trust the AI's output. Accepts only {turns:[{speaker, startWord}]},
   tolerates code fences / stray text around the JSON, normalizes speaker
   names, drops anything invalid, and rebuilds text from the transcript. */
export function turnsFromAi(rawText, words) {
  let obj = null;
  const s = String(rawText || "");
  try { obj = JSON.parse(s); } catch (e) {
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a !== -1 && b > a) { try { obj = JSON.parse(s.slice(a, b + 1)); } catch (e2) { obj = null; } }
  }
  const list = obj && Array.isArray(obj.turns) ? obj.turns : Array.isArray(obj) ? obj : null;
  if (!list) throw new ApiError(502, "ai_malformed", "The AI's answer wasn't in the expected format. Click Analyze Call to try again.");

  const n = words.length;
  const marks = [];
  for (const t of list) {
    if (!t || typeof t !== "object") continue;
    const sp = speakerOf(t.speaker);
    const at = Number(t.startWord);
    if (!sp || !Number.isInteger(at) || at < 0 || at >= n) continue;
    marks.push({ speaker: sp, at, style: typeof t.deliveryStyle === "string" ? t.deliveryStyle.trim().slice(0, 600) : "" });
  }
  if (!marks.length) throw new ApiError(502, "ai_malformed", "The AI didn't return any usable speaker turns. Click Analyze Call to try again.");

  /* order by position, keep the first mark at each position, start at 0 */
  marks.sort((x, y) => x.at - y.at);
  const clean = [];
  for (const m of marks) if (!clean.length || m.at > clean[clean.length - 1].at) clean.push(m);
  clean[0].at = 0;

  const turns = [];
  for (let i = 0; i < clean.length; i++) {
    const end = i + 1 < clean.length ? clean[i + 1].at : n;
    const text = words.slice(clean[i].at, end).join(" ").trim();
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last && last.speaker === clean[i].speaker) {
      last.text += " " + text;
      if (clean[i].style) last.deliveryStyle = [last.deliveryStyle || "", clean[i].style].filter(Boolean).join(" Then: ").slice(0, 600);
    } else {
      const turn = { speaker: clean[i].speaker, text };
      if (clean[i].style) turn.deliveryStyle = clean[i].style;
      turns.push(turn);
    }
  }
  return turns;
}

function speakerOf(v) {
  const s = String(v || "").trim().toLowerCase();
  if (s === "agent" || s === "rep" || s === "sales agent" || s === "salesperson") return "agent";
  if (s === "client" || s === "customer" || s === "caller" || s === "prospect") return "client";
  return "";
}

/* --------------------------------------------------------------------- */
/* plumbing                                                               */
/* --------------------------------------------------------------------- */

export async function fetchT(url, opts, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, opts, { signal: ac.signal }));
  } catch (e) {
    if (e && e.name === "AbortError") throw new ApiError(504, "ai_timeout", "The AI took too long to answer. Try again; if it keeps happening, split the call in two.");
    throw new ApiError(502, "ai_unreachable", "Couldn't reach the AI service. Try again in a moment.");
  } finally { clearTimeout(t); }
}

function aiHttpError(status, stage) {
  if (status === 400) return new ApiError(502, "ai_error", "The AI service rejected the request (" + stage + "). If this keeps happening, check the GEMINI_MODEL setting.");
  if (status === 401 || status === 403) return new ApiError(500, "config", "The AI key was refused. Check GEMINI_API_KEY in Netlify.");
  if (status === 404) return new ApiError(500, "config", "The AI model wasn't found. Check GEMINI_MODEL in Netlify.");
  if (status === 413) return new ApiError(413, "too_large", "That audio is too large for the AI service.");
  if (status === 429) return new ApiError(429, "ai_busy", "The AI service is busy or over its limit. Wait a minute and try again.");
  return new ApiError(502, "ai_error", "The AI service had a problem (" + stage + ", HTTP " + status + "). Try again.");
}

export function suggestedVoiceFromAi(raw) {
  const text = String(raw || "");
  let data;
  try { data = JSON.parse(text); } catch { try { data = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { return "Charon"; } }
  const voice = data && data.suggestedClientVoice;
  return ["Kore", "Aoede", "Puck", "Charon", "Fenrir", "Leda", "Orus", "Zephyr", "Algenib"].includes(voice) ? voice : "Charon";
}
