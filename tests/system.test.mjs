import { test } from "node:test";
import assert from "node:assert/strict";
import { item, NOW, world } from "./helpers.mjs";
import { newIdentity, signData, verifyData } from "../shared/util.mjs";
import { groundItems, numbersIn, simpleIntake } from "../out/hub/lib/intake.mjs";
import { applyNotice, checkNotices } from "../out/hub/lib/notices.mjs";
import { solve, units, verify } from "../out/hub/lib/planner.mjs";
import { createModel, parseJson } from "../out/hub/lib/model.mjs";
const TEXT = "I have 40 day-old loaves that expire tomorrow and 100 tins of beans good for a year.";
const FOOD = [item("day-old loaves", "bakery", 40, 1, false), item("tins of beans", "canned", 100, 365, false)];
const intake = { items: [{ quote: "40 day-old loaves that expire tomorrow", description: "day-old loaves", category: "bakery", quantity: 40, unit: "loaves", daysLeft: 1, cold: false }, { quote: "100 tins of beans good for a year", description: "tins of beans", category: "canned", quantity: 100, unit: "tins", daysLeft: 365, cold: false }], limits: { maxStops: null, notBefore: null, notAfter: null } };

test("a full run goes from message to confirmed plan", async () => {
  const w = world({ replies: { intake, plan: { plan: [{ itemId: "f1", pantry: "stmarys", quantity: 40 }, { itemId: "f2", pantry: "eastside", quantity: 100 }], why: "Bread goes to the kitchen." } } });
  const { id, key, start, asked } = await w.toOffers(TEXT);
  assert.equal(start.status, 201); assert.deepEqual(start.body.run.items.map((i) => i.ask), [[], []]);
  assert.equal(asked.body.run.offers.length, 6);
  const p = await w.post(`/api/runs/${id}/plan`, {}, key);
  assert.equal(units(p.body.run.plan), 140); assert.equal(p.body.run.holds.length, 2); assert.equal(p.body.run.phase, "held");
  const c = await w.post(`/api/runs/${id}/confirm`, {}, key);
  assert.equal(c.body.run.phase, "confirmed"); assert.ok(c.body.run.holds.every((h) => h.state === "confirmed"));
  assert.ok(!JSON.stringify(c.body).includes(key), "the run key is never sent back in the run");
});
test("a plan that rescues too little or breaks a limit is replaced", async () => {
  for (const bad of [[{ itemId: "f1", pantry: "stmarys", quantity: 1 }], [{ itemId: "f1", pantry: "eastside", quantity: 40 }], [{ itemId: "f1", pantry: "stmarys", quantity: 4000 }]]) {
    const w = world({ replies: { intake, plan: { plan: bad, why: "" } } }), { id, key } = await w.toOffers(TEXT);
    const p = await w.post(`/api/runs/${id}/plan`, {}, key);
    assert.equal(units(p.body.run.plan), 140);
  }
});
test("with no AI at all the run still finishes, and says so", async () => {
  const w = world({ ready: false }), { id, key, start } = await w.toOffers("40 loaves expire tomorrow, 100 tins of beans 300 days");
  assert.ok(start.body.run.log.some((l) => l.status === "fallback"));
  const p = await w.post(`/api/runs/${id}/plan`, {}, key);
  assert.equal(units(p.body.run.plan), 140);
});
test("a pantry that is offline is retried, then skipped", async () => {
  const w = world({ replies: { intake } }), { id, key, asked } = await w.toOffers(TEXT, FOOD, { demo: { faults: { eastside: "offline" } } });
  assert.equal(asked.body.run.pantries.eastside.up, false);
  assert.equal(w.calls.filter((c) => c === "http://eastside.test/agent/offers").length, 2);
  const p = await w.post(`/api/runs/${id}/plan`, {}, key);
  assert.deepEqual(p.body.run.left, [{ itemId: "f2", quantity: 40 }]);
});
test("a pantry that backs out at the last minute causes a new plan", async () => {
  const w = world({ replies: { intake } }), { id, key } = await w.toOffers(TEXT, FOOD, { demo: { faults: { eastside: "withdraw" } } });
  const p = await w.post(`/api/runs/${id}/plan`, {}, key), run = p.body.run;
  assert.ok(run.log.some((l) => /Planned again/.test(l.text)));
  assert.ok(run.plan.every((a) => a.pantry !== "eastside"));
  assert.equal(run.plan.filter((a) => a.itemId === "f2")[0].quantity, 60);
  assert.ok(run.offers.find((o) => o.pantry === "stmarys" && o.itemId === "f1").accepted, "a pantry that took the food still shows as a yes");
  assert.match(run.offers.find((o) => o.pantry === "eastside" && o.itemId === "f2").reason, /backed out/);
});
test("replanning never goes over the donor's stop limit", async () => {
  const w = world({ replies: { intake } }), { id, key } = await w.toOffers(TEXT, FOOD, { demo: { faults: { eastside: "withdraw" } }, limits: { maxStops: 1 } });
  const p = await w.post(`/api/runs/${id}/plan`, {}, key);
  assert.ok(new Set(p.body.run.plan.map((a) => a.pantry)).size <= 1);
});
test("changed or forged offers are thrown away", async () => {
  const tamper = async (url, res) => { if (!url.endsWith("stmarys.test/agent/offers")) return res; const b = await res.json(); b.offers.forEach((o) => { o.offer.maxQuantity = 999; o.offer.accepted = true; }); return Response.json(b); };
  const w = world({ replies: { intake }, tamper }), { asked } = await w.toOffers(TEXT);
  assert.equal(asked.body.run.offers.filter((o) => o.pantry === "stmarys").length, 0);
});
test("a pantry refuses a hold with an edited offer", async () => {
  const w = world(), agent = w.agents["stmarys.test"], go = async (p, b) => { const r = await agent(new Request(`http://stmarys.test${p}`, { method: "POST", body: JSON.stringify(b) })); return { status: r.status, body: await r.json() }; };
  const { body } = await go("/agent/offers", { room: "room_12345678", items: [{ id: "a", category: "bakery", quantity: 500, daysLeft: 1, cold: false }] }), s = body.offers[0];
  assert.equal(s.offer.maxQuantity, 100);
  assert.equal((await go("/agent/hold", { offer: { ...s.offer, maxQuantity: 500 }, signature: s.signature, quantity: 500, holdKey: "k" })).status, 403);
  assert.equal((await go("/agent/hold", { ...s, quantity: 101, holdKey: "k" })).status, 409);
});
test("holds: a retry does not double up, and a race cannot overfill a shelf", async () => {
  const w = world(), agent = w.agents["stmarys.test"], go = async (p, b) => { const r = await agent(new Request(`http://stmarys.test${p}`, { method: "POST", body: JSON.stringify(b) })); return { status: r.status, body: await r.json() }; };
  const s = (await go("/agent/offers", { room: "room_12345678", items: [{ id: "a", category: "bakery", quantity: 60, daysLeft: 1, cold: false }] })).body.offers[0];
  const first = await go("/agent/hold", { ...s, quantity: 60, holdKey: "same" }), again = await go("/agent/hold", { ...s, quantity: 60, holdKey: "same" });
  assert.equal(first.body.hold.id, again.body.hold.id); assert.equal(again.body.repeated, true);
  const race = await Promise.all(["x", "y", "z"].map((k) => go("/agent/hold", { ...s, quantity: 40, holdKey: k })));
  assert.equal(race.filter((r) => r.status === 200).length, 1, "60 held, 40 left, so only one of three may win");
});
test("a cancelled run gives the space back", async () => {
  const w = world({ replies: { intake } }), { id, key } = await w.toOffers(TEXT, FOOD);
  await w.post(`/api/runs/${id}/plan`, {}, key);
  const c = await w.post(`/api/runs/${id}/cancel`, {}, key);
  assert.ok(c.body.run.holds.every((h) => h.state === "released"));
  assert.equal((await w.post(`/api/runs/${id}/confirm`, {}, key)).status, 409);
});
test("phases cannot be skipped and runs are private", async () => {
  const w = world({ replies: { intake } }), s = await w.post("/api/runs", { text: TEXT }), id = s.body.run.id;
  assert.equal((await w.post(`/api/runs/${id}/confirm`, {}, s.body.key)).status, 409);
  assert.equal((await w.post(`/api/runs/${id}/plan`, {}, "wrong")).status, 404);
});
test("numbers the donor never said are blanked, not trusted", () => {
  const [a, b] = groundItems("lots of bread, and 30 eggs best before in 9 days", [{ quote: "lots of bread", description: "bread", category: "bakery", quantity: 50, daysLeft: null, cold: false }, { quote: "30 eggs best before in 9 days", description: "eggs", category: "eggs", quantity: 30, daysLeft: 9, cold: null }]);
  assert.equal(a.quantity, null); assert.deepEqual(a.ask, ["quantity", "daysLeft"]); assert.deepEqual(b.ask, ["cold"]);
  assert.ok(numbersIn("two dozen rolls").has(24)); assert.ok(numbersIn("3 dozen eggs").has(36)); assert.ok(numbersIn("twenty five").has(25)); assert.ok(numbersIn("half a dozen").size);
});
test("a notice can never raise an offer", () => {
  const offer = { accepted: true, maxQuantity: 40, capLeft: 40, category: "bakery", cold: false };
  assert.equal(applyNotice(offer, { closed: false, noChilled: false, stop: [], maxPerDrop: 9999 }).maxQuantity, 40);
  assert.equal(applyNotice({ ...offer, accepted: false, maxQuantity: 0 }, { closed: false, noChilled: false, stop: [], maxPerDrop: 9999 }).accepted, false);
  assert.equal(applyNotice(offer, { closed: false, noChilled: false, stop: [], maxPerDrop: 5 }).maxQuantity, 5);
  assert.match(checkNotices(["a"])({ a: { closed: false, noChilled: false, stop: ["everything"], maxPerDrop: null } }), /known categories/);
});
test("each visitor has a daily share of AI, and saved replies cost nothing", async () => {
  const w = world({ replies: { intake }, dailyAi: 1 });
  await w.post("/api/runs", { text: TEXT }); await w.post("/api/runs", { text: TEXT });
  assert.equal(w.asked.length, 1);
  const third = await w.post("/api/runs", { text: `${TEXT} Thanks!` });
  assert.ok(third.body.run.log[0].text.includes("allowance for this demo")); assert.equal(w.asked.length, 1);
});
test("model gateway: repairs bad replies, falls back, and stops on the daily limit", async () => {
  const reply = (content, status = 200) => Response.json(status === 200 ? { model: "m", choices: [{ message: { content } }] } : { error: { code: status, message: content } }, { status });
  const run = (list, opts = {}) => { let n = 0; return { ask: createModel({ apiKey: "k", models: ["a", "b"], fetchFn: async () => list[n++] }).ask({ system: "", user: "", check: (v) => (v.ok ? null : "ok is missing"), ...opts }), count: () => n }; };
  assert.equal((await run([reply("nope"), reply('```json\n{"ok":1}\n```')]).ask).tried.length, 2);
  assert.equal((await run([reply("overloaded", 503), reply('{"ok":1}')]).ask).tried[1].model, "b");
  const q = run([reply("Rate limit exceeded: free-models-per-day", 429)]);
  await assert.rejects(q.ask, (e) => e.kind === "quota"); assert.equal(q.count(), 1);
  assert.deepEqual(parseJson('<think>{"x":1}</think> {"y":2}'), { y: 2 });
});
test("signatures fail when any field changes", () => {
  const id = newIdentity(), d = { b: 1, a: [2, { c: 3 }] }, s = signData(id.privateKey, d);
  assert.ok(verifyData(id.publicKey, { a: [2, { c: 3 }], b: 1 }, s)); assert.ok(!verifyData(id.publicKey, { ...d, b: 2 }, s)); assert.ok(!verifyData(newIdentity().publicKey, d, s));
});
test("bad input is refused politely", async () => {
  const w = world({ replies: { intake } });
  assert.equal((await w.post("/api/runs", { text: "" })).status, 400); assert.equal((await w.post("/api/runs", { text: "x".repeat(2000) })).status, 400);
  const s = await w.post("/api/runs", { text: TEXT });
  for (const items of [null, [], [null], [{ ...FOOD[0], quantity: -1 }], [{ ...FOOD[0], category: "__proto__" }], [{ ...FOOD[0], cold: null }]]) assert.equal((await w.post(`/api/runs/${s.body.run.id}/ask`, { items }, s.body.key)).status, 400);
});
test("the simple reader handles a plain list", () => {
  const r = simpleIntake("40 loaves expire tomorrow, 100 tins of beans 300 days, 20 yogurts 3 days");
  assert.deepEqual(r.items.map((i) => [i.category, i.quantity, i.daysLeft]), [["bakery", 40, 1], ["canned", 100, 300], ["dairy", 20, 3]]);
});
test("the simple reader copes with the sample message", () => {
  const r = simpleIntake("Hi, 40 sourdough loaves left, they go off tomorrow. Also 30 egg sandwiches in the fridge that need eating by tomorrow and about 90 tins of chickpeas good for a year.");
  assert.deepEqual(r.items.map((i) => [i.description, i.quantity, i.daysLeft]), [["sourdough loaves", 40, 1], ["egg sandwiches", 30, 1], ["tins of chickpeas", 90, 365]]);
});
test("the whole demo has a daily AI cap, so it cannot run up a bill", async () => {
  const w = world({ replies: { intake } }); let n = 0;
  for (let i = 0; i < 310; i += 1) { const r = await w.post("/api/runs", { text: `${TEXT} Note ${i}.` }, "", `visitor${i}`); if (r.body.run.log[0].kind === "ai") n += 1; }
  assert.equal(n, 300);
});
test("mistakes a live model really made are now caught by code", () => {
  const one = (text, i) => groundItems(text, [{ quote: text, description: "x", category: "eggs", cold: false, ...i }])[0];
  assert.equal(one("3 dozen eggs, 3 weeks left on them", { quantity: 3, daysLeft: 21 }).quantity, 36);
  const d = one("5 boxes of doughnuts from this morning", { quantity: 5, daysLeft: 0 });
  assert.equal(d.daysLeft, null); assert.deepEqual(d.ask, ["daysLeft"]);
  for (const [t, days] of [["10 pies fine for 2 months", 60], ["10 pies, two years from now", 730], ["10 pies use by tmrw", 1], ["10 pies one week left", 7], ["10 pies best eaten today", 0], ["10 pies, use by Friday", 4], ["10 pies, a couple of days", 2], ["10 pies, 6 months", 183]]) assert.equal(one(t, { quantity: 10, daysLeft: days }).daysLeft, days, t);
  for (const [t, days] of [["10 pies, 6 months", 90], ["10 pies, no idea on dates", 5], ["10 pies, 4 days left", 40], ["10 pies, two years from now", 0]]) assert.equal(one(t, { quantity: 10, daysLeft: days }).daysLeft, null, t);
});
test("times are read in either style", async () => {
  const { time } = await import("../out/hub/lib/intake.mjs");
  assert.deepEqual(["14:00", "2pm", "2:30 PM", "12am", "25:00", "soon", null, "7"].map(time), ["14:00", "14:00", "14:30", "00:00", null, null, null, null]);
});
test("the simple reader does not mistake 'I can only' for canned food", () => {
  const r = simpleIntake("We have loads of salad boxes in the fridge, use by in 2 days, and 25 bottles of juice. I can only make one stop, after 2pm.");
  assert.deepEqual(r.items.map((i) => i.description), ["salad boxes", "bottles of juice"]); assert.deepEqual(r.limits, { maxStops: 1, notBefore: "14:00", notAfter: null });
  assert.equal(simpleIntake("3 dozen eggs, 9 days").items[0].quantity, 36);
});
test("a yes that comes after the hold ran out is not called confirmed, and the donor can ask again", async () => {
  let t = NOW; const w = world({ ready: false, now: () => t }), { id, key } = await w.toOffers(TEXT, FOOD);
  await w.post(`/api/runs/${id}/plan`, {}, key); t = new Date(+NOW + 16 * 60e3);
  assert.equal((await w.post(`/api/runs/${id}/confirm`, {}, key)).body.run.phase, "lapsed");
  assert.equal((await w.post(`/api/runs/${id}/ask`, { items: FOOD, limits: {} }, key)).status, 200);
  await w.post(`/api/runs/${id}/plan`, {}, key);
  assert.equal((await w.post(`/api/runs/${id}/confirm`, {}, key)).body.run.phase, "confirmed");
});
test("a notice that caps the whole drop counts all kinds of food together", async () => {
  const cap = { closed: false, noChilled: false, stop: [], maxPerDrop: 10 }, food = [item("loaves", "bakery", 10, 1, false), item("milk", "dairy", 10, 5, true), item("eggs", "eggs", 4, 9, false)];
  const w = world({ notices: { stmarys: "Please keep drops to 10 items." }, replies: { notices: { stmarys: cap }, plan: { plan: food.map((_, n) => ({ itemId: `f${n + 1}`, pantry: "stmarys", quantity: food[n].quantity })), why: "" } } });
  const { id, key } = await w.toOffers(TEXT, food), run = (await w.post(`/api/runs/${id}/plan`, {}, key)).body.run;
  assert.equal(units(run.plan.filter((a) => a.pantry === "stmarys")), 10);
});
test("a pantry is not offered for a time today that has already gone", async () => {
  const w = world({ ready: false, now: () => new Date("2026-12-28T21:00:00Z") }); // Monday 3 PM US Central
  const { asked } = await w.toOffers(TEXT, [FOOD[0]], { limits: { notAfter: "14:30" } });
  assert.ok(asked.body.run.offers.every((o) => !o.accepted));
});
test("a number from a date is never taken as an amount", () => {
  const read = (quote, quantity, daysLeft) => groundItems(quote, [{ quote, description: "x", category: "dry_goods", quantity, daysLeft, cold: false }])[0];
  assert.equal(read("loads of rice, good for 12 months", 12, 360).quantity, null);
  assert.equal(read("some rice, use by 5 May", 5, null).quantity, null);
  assert.equal(read("40 day-old loaves", 40, null).quantity, 40);
  assert.equal(read("seventy bags of rice, good for a fortnight", 70, 14).quantity, 70);
  assert.equal(read("seventy bags of rice, good for a fortnight", 70, 14).daysLeft, 14);
  assert.equal(read("1,000 cans", 1000, null).quantity, 1000);
});
test("donors who share a shelf cannot both be promised the same space", async () => {
  const w = world({ ready: false }), bread = [item("loaves", "bakery", 80, 1, false)];
  const runs = await Promise.all([1, 2].map(() => w.toOffers(TEXT, bread, { demo: { shared: true } })));
  const plans = await Promise.all(runs.map((r) => w.post(`/api/runs/${r.id}/plan`, {}, r.key)));
  const atStMarys = plans.flatMap((p) => p.body.run.plan).filter((a) => a.pantry === "stmarys");
  assert.ok(units(atStMarys) <= 100, `${units(atStMarys)} loaves promised for a shelf of 100`);
  const alone = await w.toOffers(TEXT, bread); assert.equal(alone.asked.body.run.offers.find((o) => o.pantry === "stmarys").maxQuantity, 80);
});
