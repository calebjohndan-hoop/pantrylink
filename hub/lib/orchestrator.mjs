// The coordinator. It runs one donation through fixed phases, saves the state after each, and logs every agent step.
//   listed -> offered -> held -> confirmed | cancelled | lapsed (the hold ran out, so ask again)
import { hash, HttpError, json, localNow, newId, readBody, verifyData } from "./shared/util.mjs";
import { update } from "./shared/store.mjs";
import { CATEGORIES, TIME_ZONE } from "./shared/catalog.mjs";
import { checkIntake, cleanLimits, groundItems, INTAKE_PROMPT, simpleIntake } from "./intake.mjs";
import { applyNotice, checkNotices, NOTICE_PROMPT, simpleNotice } from "./notices.mjs";
import { PLANNER_PROMPT, solve, units, verify, withinLimits } from "./planner.mjs";

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const FAULTS = ["offline", "withdraw"];
const REASONS = { no_key: "No AI key is set", key: "The AI key was refused", quota: "Today's free AI limit is used up", busy: "The AI models are busy", timeout: "The AI models were too slow", invalid: "The AI reply failed its checks", limit: "Today's AI allowance for this demo is used up" };

export function createHub({ store, model, peers, fetchFn = fetch, now = () => new Date(), callMs = 7000, dailyAi = 60, dailyAiAll = 300 }) {
  const say = (run, agent, text, extra = {}) => run.log.push({ at: now().toISOString(), agent, text, status: "ok", ...extra });
  const save = async (run) => { run.updatedAt = now().toISOString(); await store.put(`run/${run.id}`, run); return view(run); };
  const view = ({ key, ip, sealed, ...rest }) => rest;
  async function load(id, key, phases) {
    const rec = /^run_\w{8,20}$/.test(id ?? "") ? await store.get(`run/${id}`) : null;
    if (!rec || rec.value.key !== key) throw new HttpError(404, "That run was not found.");
    if (phases && !phases.includes(rec.value.phase)) throw new HttpError(409, `This run is already "${rec.value.phase}".`);
    return rec.value;
  }

  /** Ask a model, reuse a saved reply for the same question, and respect each visitor's daily share. */
  async function think(run, kind, question) {
    const id = `reply/${kind}/${hash([question.system, question.user, model.models])}`;
    const saved = await store.get(id);
    if (saved) return { ...saved.value, cached: true };
    if (!model.ready) throw Object.assign(new Error(), { kind: "no_key" });
    const day = now().toISOString().slice(0, 10);
    const take = (who, max) => update(store, `use/${day}/${who}`, { n: 0 }, (u) => { if (u.n >= max) return false; u.n += 1; return true; });
    if (!(await take(run.ip, dailyAi)) || !(await take("everyone", dailyAiAll))) throw Object.assign(new Error(), { kind: "limit" });
    const reply = await model.ask(question);
    await store.put(id, reply);
    return reply;
  }
  const meta = (r) => ({ kind: "ai", model: r.model, ms: r.cached ? 0 : r.ms, tokens: r.tokens, cached: Boolean(r.cached), ...(r.tried?.length > 1 ? { tried: r.tried } : {}) });

  /** Call a pantry's website. One retry, a time limit, and a clear answer when it is down. */
  async function call(slug, path, body, tries = 2) {
    const began = Date.now();
    for (let n = 1; ; n += 1) {
      try {
        const res = await fetchFn(`${peers[slug]}${path}`, { method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(callMs) });
        const data = await res.json().catch(() => null);
        if (res.ok && data) return { ok: true, data, ms: Date.now() - began, tries: n };
        if (res.status < 500) return { ok: false, refused: true, reason: data?.error ?? "Refused.", ms: Date.now() - began, tries: n };
        if (n >= tries) return { ok: false, reason: "It did not answer.", ms: Date.now() - began, tries: n };
      } catch { if (n >= tries) return { ok: false, reason: "It did not answer in time.", ms: Date.now() - began, tries: n }; }
      await new Promise((r) => setTimeout(r, 250 * n));
    }
  }
  const name = (run, slug) => run.pantries[slug]?.name ?? slug;

  async function start(body, ip) {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (text.length < 5 || text.length > 1200) throw new HttpError(400, "Write between 5 and 1200 characters about the food.");
    const demo = { notices: {}, faults: {} };
    for (const slug of Object.keys(peers)) {
      if (typeof body.demo?.notices?.[slug] === "string") demo.notices[slug] = body.demo.notices[slug].slice(0, 300);
      if (FAULTS.includes(body.demo?.faults?.[slug])) demo.faults[slug] = body.demo.faults[slug];
    }
    // Normally each run gets its own shelf, so demo visitors cannot block each other. With `shared`, all donors today compete for the same one.
    const id = newId("run"), room = body.demo?.shared === true ? `shared_${localNow(now(), TIME_ZONE).date.replaceAll("-", "")}` : id;
    const run = { id, room, key: newId("key"), ip: hash(`${ip}`), phase: "listed", text, demo, items: [], limits: cleanLimits(null), pantries: {}, offers: [], sealed: {}, plan: [], left: [], holds: [], why: "", log: [], createdAt: now().toISOString() };
    let read;
    try {
      const r = await think(run, "intake", { system: INTAKE_PROMPT, user: `Message:\n"""${text.replaceAll('"""', "'''")}"""`, check: checkIntake });
      read = r.value;
      say(run, "Intake", `Read the message and found ${count(read.items.length, "kind")} of food.`, meta(r));
    } catch (e) {
      if (!REASONS[e.kind]) throw e;
      read = simpleIntake(text);
      say(run, "Intake", `${REASONS[e.kind]}, so a simple word reader made this list. Please check it.`, { status: "fallback", kind: "code" });
    }
    run.items = groundItems(text, read.items);
    run.limits = cleanLimits(read.limits);
    const asks = run.items.filter((i) => i.ask.length).length;
    say(run, "Checker", !run.items.length ? "No food found in that message, so nothing was guessed." : asks ? `${count(asks, "item")} left something out. Asking the donor instead of guessing.` : "Every amount matches the donor's own words.", { kind: "code", status: asks || !run.items.length ? "ask" : "ok" });
    await save(run);
    return { run: view(run), key: run.key };
  }

  function readItems(list) {
    if (!Array.isArray(list) || list.length < 1 || list.length > 12) throw new HttpError(400, "List 1 to 12 items.");
    return list.map((i, n) => {
      const ok = i && typeof i.description === "string" && i.description.trim() && Object.hasOwn(CATEGORIES, i.category) && Number.isInteger(i.quantity) && i.quantity >= 1 && i.quantity <= 1000 && Number.isInteger(i.daysLeft) && i.daysLeft >= 0 && i.daysLeft <= 730 && typeof i.cold === "boolean";
      if (!ok) throw new HttpError(400, `Item ${n + 1} still needs an amount, days left, or whether it stays cold.`);
      return { id: `f${n + 1}`, description: i.description.trim().slice(0, 60), category: i.category, quantity: i.quantity, unit: String(i.unit ?? "").slice(0, 20), daysLeft: i.daysLeft, cold: i.cold };
    });
  }

  async function ask(run, body) {
    run.items = readItems(body.items);
    run.limits = cleanLimits(body.limits);
    say(run, "Donor", "Checked the list and asked for offers.", { kind: "person" });
    const slugs = Object.keys(peers), asked = run.items.map(({ id, category, quantity, daysLeft, cold }) => ({ id, category, quantity, daysLeft, cold }));
    // All pantries are asked at the same time. One that is down does not stop the others.
    const answers = await Promise.all(slugs.map(async (slug) => {
      const [card, offers] = await Promise.all([call(slug, "/agent/card"), call(slug, "/agent/offers", { room: run.room, items: asked, fault: run.demo.faults[slug] })]);
      return { slug, card, offers };
    }));
    run.offers = []; run.sealed = {}; run.pantries = {};
    for (const { slug, card, offers } of answers) {
      const up = card.ok && offers.ok;
      run.pantries[slug] = { name: card.data?.name ?? slug, about: card.data?.about ?? "", up, ms: offers.ms, notice: run.demo.notices[slug] ?? card.data?.notice ?? "", limits: null };
      if (!up) { say(run, name(run, slug), `${offers.reason ?? card.reason} Tried ${count(offers.tries, "time")}, carrying on without it.`, { kind: "network", status: "down", ms: offers.ms }); continue; }
      let good = 0, forged = 0;
      for (const { offer, signature } of offers.data.offers ?? []) {
        const item = run.items.find((i) => i.id === offer.itemId);
        if (!item || offer.pantry !== slug || offer.room !== run.room || offer.asked !== item.quantity || !verifyData(card.data.publicKey, offer, signature)) { forged += 1; continue; }
        run.sealed[`${offer.itemId}|${slug}`] = { offer, signature };
        run.offers.push({ ...offer, cold: item.cold });
        if (offer.accepted) good += 1;
      }
      say(run, name(run, slug), `Answered from its own website: yes to ${good} of ${count(run.items.length, "item")}.${forged ? ` ${count(forged, "badly signed offer")} thrown away.` : " Signatures checked."}`, { kind: "network", ms: offers.ms });
    }
    // Read any notices the pantries have put up.
    const noted = slugs.filter((s) => run.pantries[s].up && run.pantries[s].notice.trim());
    if (noted.length) {
      let limits;
      try {
        const r = await think(run, "notices", { system: NOTICE_PROMPT, user: JSON.stringify(Object.fromEntries(noted.map((s) => [s, run.pantries[s].notice]))), check: checkNotices(noted) });
        limits = r.value;
        say(run, "Notice reader", `Read ${count(noted.length, "pantry notice")}. A notice can only lower an offer, never raise it.`, meta(r));
      } catch (e) {
        if (!REASONS[e.kind]) throw e;
        limits = Object.fromEntries(noted.map((s) => [s, simpleNotice(run.pantries[s].notice)]));
        say(run, "Notice reader", `${REASONS[e.kind]}. Looked for clear words only, so read the notices yourself.`, { status: "fallback", kind: "code" });
      }
      for (const s of noted) run.pantries[s].limits = limits[s];
    }
    run.offers = run.offers.map((o) => withinLimits(applyNotice(o, run.pantries[o.pantry].limits), run.limits, localNow(now(), TIME_ZONE).minutes));
    run.phase = "offered";
    return save(run);
  }

  async function plan(run) {
    const { items, limits } = run;
    let offers = run.offers;
    const best = solve(items, offers, limits), target = units(best);
    let chosen = null;
    if (target === 0) say(run, "Planner", "No pantry can take any of this today.", { kind: "code", status: "ask" });
    else {
      const judgePlan = (v) => {
        const bad = verify(v.plan, items, offers, limits);
        if (bad.length) return bad.slice(0, 5).join(" ");
        return units(v.plan) < target ? `The plan rescues ${units(v.plan)} units, but ${target} is possible with these offers.` : null;
      };
      const user = JSON.stringify({ items: items.map(({ id, description, category, quantity, daysLeft }) => ({ id, description, category, quantity, daysLeft })), offers: offers.filter((o) => o.accepted).map((o) => ({ itemId: o.itemId, pantry: o.pantry, maxQuantity: o.maxQuantity, roomForCategory: o.capLeft, need: o.need, ...(o.dropCap ? { maxForWholeVisit: o.dropCap } : {}), opens: `${o.window.day} ${o.window.start} to ${o.window.end}` })), limits: { maxStops: limits.maxStops } });
      try {
        const r = await think(run, "plan", { system: PLANNER_PROMPT, user, check: judgePlan });
        chosen = r.value.plan.map(({ itemId, pantry, quantity }) => ({ itemId, pantry, quantity }));
        run.why = typeof r.value.why === "string" ? r.value.why.slice(0, 280) : "";
        const sentBack = (r.tried ?? []).filter((t) => !t.ok && t.problem && !/busy|too long/.test(t.problem)).length;
        say(run, "Planner", `Proposed a plan for ${units(chosen)} units.${sentBack ? ` The referee sent it back ${count(sentBack, "time")} first.` : ""}`, meta(r));
      } catch (e) {
        if (!REASONS[e.kind]) throw e;
        say(run, "Planner", `${REASONS[e.kind]}. The exact solver made the plan instead.`, { status: "fallback", kind: "code" });
      }
      chosen ??= best;
      const bad = verify(chosen, items, offers, limits); // a saved AI reply is checked again too
      if (bad.length || units(chosen) < target) { chosen = best; run.why = ""; }
      say(run, "Referee", `Plan passes every rule and rescues ${units(chosen)} of a possible ${target} units.`, { kind: "code" });
    }
    // Hold the space at each pantry. If one backs out, plan again around it.
    run.plan = []; run.holds = [];
    let todo = chosen ?? [];
    const gone = new Set();
    for (let round = 0; todo.length && round < 3; round += 1) {
      const results = await Promise.all(todo.map(async (a) => ({ a, r: await call(a.pantry, "/agent/hold", { ...run.sealed[`${a.itemId}|${a.pantry}`], quantity: a.quantity, holdKey: `${run.id}:${round}`, fault: run.demo.faults[a.pantry] }) })));
      const lost = new Map();
      for (const { a, r } of results) {
        if (r.ok) { run.plan.push(a); run.holds.push({ ...r.data.hold, pantry: a.pantry }); } else lost.set(a.pantry, r.reason);
      }
      const kept = results.length - results.filter((x) => !x.r.ok).length;
      if (kept) say(run, "Dispatcher", `${count(kept, "space")} held for 15 minutes.`, { kind: "network", ms: Math.max(...results.map((x) => x.r.ms)) });
      if (!lost.size) break;
      for (const [slug, why] of lost) { gone.add(slug); say(run, name(run, slug), why, { kind: "network", status: "down" }); }
      offers = offers.filter((o) => !lost.has(o.pantry)).map((o) => {
        const used = run.plan.filter((a) => a.pantry === o.pantry && items.find((i) => i.id === a.itemId).category === o.category).reduce((n, a) => n + a.quantity, 0);
        const already = run.plan.some((a) => a.pantry === o.pantry && a.itemId === o.itemId), drop = o.dropCap === undefined ? {} : { dropCap: Math.max(0, o.dropCap - units(run.plan.filter((a) => a.pantry === o.pantry))) }, cap = already ? 0 : Math.max(0, Math.min(o.capLeft - used, drop.dropCap ?? Infinity));
        return { ...o, ...drop, capLeft: cap, maxQuantity: Math.min(o.maxQuantity, cap), accepted: o.accepted && cap > 0 };
      });
      const rest = items.map((i) => ({ ...i, quantity: i.quantity - run.plan.filter((a) => a.itemId === i.id).reduce((n, a) => n + a.quantity, 0) })).filter((i) => i.quantity > 0);
      const usedStops = [...new Set(run.plan.map((a) => a.pantry))];
      todo = solve(rest, offers, limits, usedStops);
      run.why = "";
      say(run, "Dispatcher", todo.length ? `Planned again without ${[...lost.keys()].map((s) => name(run, s)).join(" and ")}: ${units(todo)} units have a new home.` : `Nobody else can take the food meant for ${[...lost.keys()].map((s) => name(run, s)).join(" and ")}.`, { kind: "code", status: todo.length ? "ok" : "ask" });
    }
    // Show what each pantry said. Only a pantry that backed out has changed its answer.
    run.offers = run.offers.map((o) => (gone.has(o.pantry) && o.accepted && !run.plan.some((a) => a.pantry === o.pantry && a.itemId === o.itemId) ? { ...o, accepted: false, maxQuantity: 0, reason: "Said yes, then backed out." } : o));
    run.left = items.map((i) => ({ itemId: i.id, quantity: i.quantity - run.plan.filter((a) => a.itemId === i.id).reduce((n, a) => n + a.quantity, 0) })).filter((l) => l.quantity > 0);
    run.phase = "held";
    say(run, "Coordinator", run.plan.length ? "Waiting for the donor to say yes. Nothing is final until then." : "Nothing to confirm.", { kind: "person", status: "ask" });
    return save(run);
  }

  async function finish(run, state) {
    const verb = state === "confirmed" ? "confirm" : "release";
    if (state === "confirmed" && !run.holds.length) throw new HttpError(409, "There is nothing to confirm.");
    const results = await Promise.all(run.holds.map((h) => call(h.pantry, `/agent/${verb}`, { room: run.room, holdId: h.id })));
    run.holds.forEach((h, i) => { h.state = results[i].ok ? (state === "confirmed" ? "confirmed" : "released") : "failed"; if (!results[i].ok) h.reason = results[i].reason; });
    const failed = results.filter((r) => !r.ok).length;
    // If no pantry accepted the yes (the 15 minutes ran out), the plan is not confirmed. The donor can ask again.
    const lapsed = state === "confirmed" && failed === results.length;
    run.phase = lapsed ? "lapsed" : state;
    say(run, "Donor", state === "confirmed" ? "Said yes to the plan." : "Cancelled the plan.", { kind: "person" });
    say(run, "Dispatcher", lapsed ? "The held space ran out before the yes, so nothing is confirmed. Ask the pantries again." : failed ? `${count(failed, "pantry reply", "pantry replies")} failed. Those rows are marked, so call that pantry.` : state === "confirmed" ? "Every pantry confirmed." : "Every hold was released.", { kind: "network", status: failed ? "down" : "ok" });
    return save(run);
  }

  return async function handle(req, ip = "local") {
    try {
      const { pathname } = new URL(req.url), [, , , id, action] = pathname.split("/");
      if (pathname === "/api/health") return json({ ok: true, aiReady: model.ready, models: model.models, pantries: Object.keys(peers).length });
      if (!pathname.startsWith("/api/runs")) return json({ error: "Not found." }, 404);
      const key = req.headers.get("x-run-key") ?? "";
      if (req.method === "GET" && id && !action) return json({ run: view(await load(id, key)) });
      if (req.method !== "POST") return json({ error: "Not found." }, 404);
      const body = await readBody(req);
      if (!id) return json(await start(body, ip), 201);
      if (action === "ask") return json({ run: await ask(await load(id, key, ["listed", "offered", "lapsed"]), body) });
      if (action === "plan") return json({ run: await plan(await load(id, key, ["offered"])) });
      if (action === "confirm") return json({ run: await finish(await load(id, key, ["held"]), "confirmed") });
      if (action === "cancel") return json({ run: await finish(await load(id, key, ["held"]), "cancelled") });
      return json({ error: "Not found." }, 404);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error("hub", e.stack);
      return json({ error: e instanceof HttpError ? e.message : "Something went wrong on our side. Please try again." }, e.status ?? 500);
    }
  };
}
