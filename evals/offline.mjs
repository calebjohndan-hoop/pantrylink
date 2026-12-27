// Offline checks with no AI: is the solver really the best, and does the referee catch planted mistakes?
import { writeFileSync } from "node:fs";
import { solve, units, verify } from "../out/hub/lib/planner.mjs";
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const P = ["eastside", "stmarys", "riverside"], CATS = ["bakery", "canned"];
function scene() {
  const items = Array.from({ length: 1 + rnd(3) }, (_, i) => ({ id: `f${i + 1}`, category: CATS[rnd(2)], quantity: 1 + rnd(4), daysLeft: rnd(5) }));
  const cap = {}; for (const p of P) for (const c of CATS) cap[`${p}${c}`] = rnd(5);
  const offers = items.flatMap((i) => P.map((p) => { const capLeft = cap[`${p}${i.category}`], ok = capLeft > 0 && rnd(4) > 0; return { itemId: i.id, pantry: p, category: i.category, accepted: ok, capLeft: ok ? capLeft : 0, maxQuantity: ok ? Math.min(i.quantity, capLeft) : 0, need: ["high", "medium", "low"][rnd(3)], window: { dayOffset: rnd(3) }, reason: "no" }; }));
  return { items, offers, limits: { maxStops: [null, 1, 2][rnd(3)] } };
}
function brute({ items, offers, limits }) { // try every possible plan
  const o = offers.filter((x) => x.accepted); let best = 0;
  (function go(i, plan) { if (i === o.length) { if (units(plan) > best && !verify(plan, items, offers, limits).length) best = units(plan); return; }
    for (let q = 0; q <= o[i].maxQuantity; q += 1) go(i + 1, q ? [...plan, { itemId: o[i].itemId, pantry: o[i].pantry, quantity: q }] : plan); })(0, []);
  return best;
}
const N = 1500; let same = 0, valid = 0, planted = 0, caught = 0;
for (let n = 0; n < N; n += 1) {
  const s = scene(), plan = solve(s.items, s.offers, s.limits);
  if (!verify(plan, s.items, s.offers, s.limits).length) valid += 1;
  if (units(plan) === brute(s)) same += 1;
  for (const spoil of [(p) => { p[0].quantity += 100; }, (p) => { p[0].pantry = "nowhere"; }, (p) => { p[0].itemId = "f9"; }, (p) => { p.push({ ...p[0] }); }, (p) => { p[0].quantity = 0.5; }]) {
    if (!plan.length) continue; const p = structuredClone(plan); spoil(p); planted += 1; if (verify(p, s.items, s.offers, s.limits).length) caught += 1;
  }
}
// The same comparison when a pantry also limits the whole visit, across all kinds of food.
let capped = 0;
for (let n = 0; n < N; n += 1) {
  const s = scene(); for (const p of P) if (rnd(2)) { const dropCap = 1 + rnd(5); for (const o of s.offers) if (o.pantry === p) o.dropCap = dropCap; }
  const plan = solve(s.items, s.offers, s.limits);
  if (!verify(plan, s.items, s.offers, s.limits).length && units(plan) === brute(s)) capped += 1;
}
const out = { scenes: N, solverPlansValid: valid, solverMatchesBruteForce: same, plantedMistakes: planted, caughtByReferee: caught, visitLimitScenes: N, visitLimitSolverMatches: capped };
writeFileSync("evals/offline-results.json", JSON.stringify(out, null, 2)); console.log(out);
if (valid !== N || same !== N || caught !== planted || capped !== N) process.exit(1);
