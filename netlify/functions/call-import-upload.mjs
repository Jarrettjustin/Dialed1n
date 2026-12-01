/* POST /api/call-import/upload
   Body: one audio segment (raw bytes, Content-Type audio/wav), at most ~4.4 MB.
   Auth: Authorization: Bearer <Firebase ID token of a manager>.
   Returns: { ok: true, file: "files/..." }  — a temporary Gemini file name.

   The browser splits long calls into segments first because Netlify only
   accepts ~4.5 MB of binary per request. Nothing is saved to Firebase. */
import { handler, requireManager, apiKey, audioType, uploadToGemini, ApiError, MAX_SEGMENT_BYTES } from "../lib/call-import.mjs";

export default handler(async (req) => {
  await requireManager(req);
  const key = apiKey();

  const mime = audioType(req.headers.get("content-type"));
  if (!mime) throw new ApiError(415, "unsupported_audio", "Unsupported audio. Use an MP3, WAV or M4A recording.");

  const declared = parseInt(req.headers.get("content-length") || "0", 10);
  if (declared > MAX_SEGMENT_BYTES) throw new ApiError(413, "too_large", "Audio segment too large.");
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.byteLength) throw new ApiError(400, "no_audio", "No audio was received.");
  if (bytes.byteLength > MAX_SEGMENT_BYTES) throw new ApiError(413, "too_large", "Audio segment too large.");

  const file = await uploadToGemini(bytes, mime, key);
  return { ok: true, file };
});

export const config = { path: "/api/call-import/upload" };
