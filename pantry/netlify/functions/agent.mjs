import { getStore } from "@netlify/blobs";
import { createPantryAgent } from "../../lib/agent.mjs";
import { BlobStore } from "../../lib/shared/store.mjs";
import { PANTRY } from "../../lib/pantry.mjs";
let handle;
export default (req) => (handle ??= createPantryAgent({ pantry: PANTRY, store: new BlobStore(getStore("pantry")) }))(req);
export const config = { path: ["/agent/*", "/.well-known/agent-card.json"] };
