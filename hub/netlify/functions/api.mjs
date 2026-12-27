import { getStore } from "@netlify/blobs";
import { createHub } from "../../lib/orchestrator.mjs";
import { createModel, DEFAULT_MODELS } from "../../lib/model.mjs";
import { BlobStore } from "../../lib/shared/store.mjs";
import { PEERS } from "../../lib/peers.mjs";
// On Netlify, both OPENROUTER_ values are set by its AI Gateway. Elsewhere, set your own key.
let handle;
export default (req, context) => {
  handle ??= createHub({ store: new BlobStore(getStore("hub")), peers: PEERS, model: createModel({ apiKey: process.env.OPENROUTER_API_KEY, baseUrl: process.env.OPENROUTER_BASE_URL, models: process.env.OPENROUTER_MODELS?.split(",").map((s) => s.trim()).filter(Boolean) ?? DEFAULT_MODELS }) });
  return handle(req, context.ip);
};
export const config = { path: "/api/*" };
