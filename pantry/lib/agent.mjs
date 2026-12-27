// The agent service that runs on each pantry's own website. It owns its rules, its key and its capacity.
// Message flow: offers (signed) -> hold (checks its own signature) -> confirm or release.
import { hash, HttpError, json, newId, newIdentity, readBody, signData, verifyData } from "./shared/util.mjs";
import { update } from "./shared/store.mjs";
import { badItem, judge, roomLeft } from "./rules.mjs";
const OFFER_MS = 15 * 60e3, HOLD_MS = 15 * 60e3;
const ROOM = /^[A-Za-z0-9_]{8,40}$/;

export function createPantryAgent({ pantry, store, now = () => new Date() }) {
  let cached;
  /** Each pantry makes its own signing key on first use and never shares it. */
  async function identity() {
    if (cached) return cached;
    const found = await store.get("identity");
    if (found) return (cached = found.value);
    await store.put("identity", newIdentity(), null);
    return (cached = (await store.get("identity")).value);
  }
  const live = (holds, t) => Object.values(holds).filter((h) => h.state === "confirmed" || (h.state === "held" && h.expiresAt > t));
  const heldFor = (holds, category, t) => live(holds, t).filter((h) => h.category === category).reduce((n, h) => n + h.quantity, 0);
  const roomKey = (room) => { if (!ROOM.test(room ?? "")) throw new HttpError(400, "Bad room id."); return `room/${room}`; };

  const routes = {
    async card() {
      const id = await identity();
      return { protocol: "pantrylink/1", slug: pantry.slug, name: pantry.name, about: pantry.about, notice: pantry.notice, publicKey: id.publicKey, coldStorage: pantry.coldStorage, takes: Object.keys(pantry.accepts), skills: ["offers", "hold", "confirm", "release"], fictional: true };
    },
    async offers(b) {
      const key = roomKey(b.room);
      if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 12) throw new HttpError(400, "Send 1 to 12 items.");
      for (const i of b.items) { const bad = badItem(i); if (bad) throw new HttpError(400, bad); }
      const id = await identity(), t = now().getTime(), holds = (await store.get(key))?.value.holds ?? {};
      return { offers: b.items.map((i) => {
        const offer = { id: newId("offer"), pantry: pantry.slug, room: b.room, itemId: i.id, category: i.category, asked: i.quantity, ...judge(pantry, i, heldFor(holds, i.category, t), now()), expiresAt: t + OFFER_MS };
        return { offer, signature: signData(id.privateKey, offer) };
      }) };
    },
    async hold(b) {
      const id = await identity(), t = now().getTime(), { offer, signature, quantity, holdKey } = b;
      if (!offer || !verifyData(id.publicKey, offer, signature ?? "")) throw new HttpError(403, "This offer was not signed by this pantry.");
      if (offer.pantry !== pantry.slug || !offer.accepted) throw new HttpError(403, "This offer cannot be held.");
      if (offer.expiresAt < t) throw new HttpError(409, "This offer has expired.");
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > offer.maxQuantity) throw new HttpError(409, "That is more than the offer allows.");
      if (typeof holdKey !== "string" || holdKey.length > 80) throw new HttpError(400, "A hold needs a key.");
      if (b.fault === "withdraw") throw new HttpError(409, "The pantry withdrew: its shelves filled up a minute ago.");
      const holdId = `hold_${hash(`${offer.id}:${holdKey}`).slice(0, 14)}`;
      return update(store, roomKey(offer.room), { holds: {} }, (s) => {
        if (s.holds[holdId]?.state === "held") return { hold: s.holds[holdId], repeated: true }; // a retry must not hold twice
        const left = roomLeft(pantry, offer.category, heldFor(s.holds, offer.category, t));
        if (quantity > left) throw new HttpError(409, `Only room for ${left} now.`);
        const hold = { id: holdId, pantry: pantry.slug, itemId: offer.itemId, category: offer.category, quantity, state: "held", expiresAt: t + HOLD_MS };
        s.holds[holdId] = hold;
        return { hold };
      });
    },
    confirm: (b) => settle(b, "confirmed"),
    release: (b) => settle(b, "released"),
  };
  async function settle(b, state) {
    const t = now().getTime();
    return update(store, roomKey(b.room), { holds: {} }, (s) => {
      const h = s.holds[b.holdId];
      if (!h) throw new HttpError(404, "No such hold.");
      if (h.state === state) return { hold: h };
      if (h.state !== "held") throw new HttpError(409, `This hold is already ${h.state}.`);
      if (state === "confirmed" && h.expiresAt < t) throw new HttpError(409, "This hold has expired.");
      h.state = state;
      return { hold: h };
    });
  }
  return async function handle(req) {
    try {
      const path = new URL(req.url).pathname;
      if (path === "/.well-known/agent-card.json" || path === "/agent/card") return json(await routes.card());
      const name = path.replace(/^\/agent\//, "");
      if (req.method !== "POST" || !["offers", "hold", "confirm", "release"].includes(name)) return json({ error: "Not found." }, 404);
      const body = await readBody(req);
      if (body.fault === "offline") return json({ error: "Service unavailable (demo fault)." }, 503);
      return json(await routes[name](body));
    } catch (e) {
      if (!(e instanceof HttpError)) console.error("pantry agent", e.message);
      return json({ error: e instanceof HttpError ? e.message : "The pantry agent had a problem." }, e.status ?? 500);
    }
  };
}
