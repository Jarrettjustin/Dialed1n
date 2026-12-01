/* POST /api/call-import/models — manager-only; key never leaves server. */
import { handler, requireManager, apiKey, listCallModels, requestedModel } from "../lib/call-import.mjs";
export default handler(async req => {
  await requireManager(req);
  const models = await listCallModels(apiKey());
  return { ok: true, models, defaultModel: requestedModel({}) };
});
export const config = { path: "/api/call-import/models" };
