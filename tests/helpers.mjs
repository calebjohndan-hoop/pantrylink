import { PANTRIES } from "../shared/catalog.mjs";
import { MemoryStore } from "../shared/store.mjs";
import { createPantryAgent } from "../out/eastside/lib/agent.mjs";
import { createHub } from "../out/hub/lib/orchestrator.mjs";
export const NOW = new Date("2026-12-28T16:00:00Z"); // Monday 10:00 US Central
export function world({ replies = {}, notices = {}, ready = true, now = () => NOW, tamper, dailyAi } = {}) {
  const peers = Object.fromEntries(PANTRIES.map((p) => [p.slug, `http://${p.slug}.test`]));
  const agents = Object.fromEntries(PANTRIES.map((p) => [`${p.slug}.test`, createPantryAgent({ pantry: { ...p, notice: notices[p.slug] ?? "" }, store: new MemoryStore(), now })]));
  const asked = [], calls = [];
  const fetchFn = async (url, init) => { calls.push(url); let res = await agents[new URL(url).host](new Request(url, init)); if (tamper) res = await tamper(url, res); return res; };
  const model = { ready, models: ["fake"], async ask(q) {
    const kind = q.system.startsWith("You read a message") ? "intake" : q.system.startsWith("You read short") ? "notices" : "plan";
    asked.push({ kind, q });
    const r = replies[kind]; const value = typeof r === "function" ? r(JSON.parse(kind === "intake" ? "{}" : q.user), q) : r;
    if (value === undefined) throw Object.assign(new Error(), { kind: "busy" });
    const bad = q.check(value); if (bad) throw Object.assign(new Error(bad), { kind: "invalid" });
    return { value, model: "fake", ms: 5, tokens: 10, tried: [] };
  } };
  const hub = createHub({ store: new MemoryStore(), model, peers, fetchFn, now, ...(dailyAi ? { dailyAi } : {}) });
  const post = async (path, body = {}, key = "", ip = "1") => { const r = await hub(new Request(`http://hub.test${path}`, { method: "POST", headers: { "x-run-key": key }, body: JSON.stringify(body) }), ip); return { status: r.status, body: await r.json() }; };
  async function toOffers(text, items, extra = {}) { const s = await post("/api/runs", { text, demo: extra.demo }); const key = s.body.key, id = s.body.run.id; const a = await post(`/api/runs/${id}/ask`, { items: items ?? s.body.run.items, limits: extra.limits ?? s.body.run.limits }, key); return { id, key, start: s, asked: a }; }
  return { post, asked, calls, agents, peers, toOffers };
}
export const item = (description, category, quantity, daysLeft, cold) => ({ description, category, quantity, daysLeft, cold });
