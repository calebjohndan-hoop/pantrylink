// A small state store with safe concurrent updates. Netlify Blobs in production, memory in tests.
export class MemoryStore {
  constructor() { this.map = new Map(); this.n = 0; }
  async get(key) { const e = this.map.get(key); return e ? { value: JSON.parse(e.text), etag: e.etag } : null; }
  async put(key, value, etag) {
    const cur = this.map.get(key);
    if (etag === null && cur) return false;
    if (typeof etag === "string" && (!cur || cur.etag !== etag)) return false;
    this.map.set(key, { text: JSON.stringify(value), etag: `e${(this.n += 1)}` });
    return true;
  }
}
export class BlobStore {
  constructor(store) { this.store = store; }
  async get(key) { const e = await this.store.getWithMetadata(key, { type: "json", consistency: "strong" }); return e ? { value: e.data, etag: e.etag } : null; }
  async put(key, value, etag) {
    const opts = etag === null ? { onlyIfNew: true } : typeof etag === "string" ? { onlyIfMatch: etag } : {};
    const r = await this.store.setJSON(key, value, opts);
    return r?.modified !== false;
  }
}
/** Read, change and write a record. If someone else wrote first, read again and retry. */
export async function update(store, key, initial, change) {
  for (let i = 0; i < 8; i += 1) {
    const cur = await store.get(key);
    const value = cur ? cur.value : structuredClone(initial);
    const result = await change(value);
    if (await store.put(key, value, cur ? cur.etag : null)) return result;
    await new Promise((r) => setTimeout(r, 15 * (i + 1) + Math.random() * 20));
  }
  throw new Error("busy: too many updates at once");
}
