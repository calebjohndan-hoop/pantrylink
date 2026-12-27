import { CATEGORIES, PANTRIES } from "./data.js";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
const SAMPLES = [
  ["Bakery at closing time", "Hi, 40 sourdough loaves left, they go off tomorrow. Also 30 egg sandwiches in the fridge that need eating by tomorrow and about 90 tins of chickpeas good for a year."],
  ["Something is missing", "We have loads of salad boxes in the fridge, use by in 2 days, and 25 bottles of juice. I can only make one stop, after 2pm."],
  ["Shop clear-out", "120 cans of tomatoes and 60 bags of pasta, both fine for 8 months. 45 yogurts chilled, 4 days left. 3 dozen eggs, best before in 9 days."],
];
let run = null, key = "", shown = 0;
const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}\u00a0${h < 12 ? "AM" : "PM"}`; };
const pantry = (slug) => PANTRIES.find((p) => p.slug === slug);

async function api(path, body) {
  let res, data;
  try { res = await fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-run-key": key }, body: JSON.stringify(body ?? {}) }); data = await res.json(); }
  catch { throw new Error("We could not reach the server. Check your connection and try again."); }
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data;
}
async function busy(button, text, work) {
  const label = button.textContent; button.disabled = true; button.textContent = text; $("error").hidden = true;
  try { await work(); } catch (e) { $("error").textContent = e.message; $("error").hidden = false; $("error").scrollIntoView({ block: "center" }); cards(); }
  finally { button.disabled = false; button.textContent = label; }
}
const KIND = { ai: "AI model", code: "Plain code", network: "Pantry website", person: "You decide" };
function log() {
  for (const l of run.log.slice(shown)) {
    const bits = [KIND[l.kind] ?? "", l.cached ? `saved reply from ${l.model}` : l.model, l.cached ? null : l.ms ? (l.ms < 100 ? "under 0.1 s" : `${(l.ms / 1000).toFixed(1)} s`) : null, l.tokens && !l.cached ? `${l.tokens} tokens` : null].filter(Boolean);
    const li = el("li", { className: `${l.kind ?? ""} ${l.status}` }, el("b", { textContent: l.agent }), el("div", { textContent: l.text }), el("span", { className: "m", textContent: bits.join(", ") }));
    for (const t of l.tried ?? []) if (!t.ok) li.append(el("span", { className: "m", textContent: `Tried ${t.model} first: ${t.problem}` }));
    $("log").append(li);
  }
  shown = run.log.length; $("ai").hidden = true;
  const box = $("log").parentElement; box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
}
function items() {
  $("items").replaceChildren(...run.items.map((i) => {
    const need = (k) => (i.ask?.includes(k) ? "need" : "");
    const tr = el("tr", {},
      el("td", {}, el("input", { type: "text", name: "description", value: i.description, maxLength: 60, ariaLabel: "Food" })),
      el("td", {}, el("select", { name: "category", ariaLabel: "Kind of food" }, ...Object.entries(CATEGORIES).map(([v, t]) => el("option", { value: v, textContent: t, selected: v === i.category })))),
      el("td", {}, el("input", { type: "number", name: "quantity", min: 1, max: 1000, value: i.quantity ?? "", className: need("quantity"), ariaLabel: `How many ${i.description}` })),
      el("td", {}, el("input", { type: "number", name: "daysLeft", min: 0, max: 730, value: i.daysLeft ?? "", className: need("daysLeft"), ariaLabel: `Days left for ${i.description}` })),
      el("td", {}, el("select", { name: "cold", className: need("cold"), ariaLabel: `Keep ${i.description} cold` }, ...[["", "Choose"], ["true", "Yes"], ["false", "No"]].map(([v, t]) => el("option", { value: v, textContent: t, selected: v === String(i.cold ?? "") })))),
      el("td", {}, el("button", { type: "button", textContent: "Remove", onclick: () => tr.remove() })));
    return tr;
  }));
  const missing = run.items.some((i) => i.ask?.length);
  $("listnote").textContent = !run.items.length ? "No food found in that message. Try naming the food and how many you have." : missing ? "The yellow boxes were not in your message, so nobody guessed. Please fill them in." : "Everything here came from your message. Change anything that is wrong.";
  $("askall").hidden = !run.items.length;
  $("maxStops").value = run.limits.maxStops ?? ""; $("notBefore").value = run.limits.notBefore ?? ""; $("notAfter").value = run.limits.notAfter ?? "";
  $("list").hidden = false;
}
function readItems() {
  const list = [...$("items").rows].map((r) => { const g = (n) => r.querySelector(`[name=${n}]`).value; return { description: g("description"), category: g("category"), quantity: g("quantity") === "" ? null : Number(g("quantity")), daysLeft: g("daysLeft") === "" ? null : Number(g("daysLeft")), cold: g("cold") === "" ? null : g("cold") === "true" }; });
  const gap = [...$("items").querySelectorAll("input, select")].find((e) => e.value === "");
  if (gap) { gap.focus(); throw new Error("Please fill in the empty boxes first."); }
  return list;
}
function cards(state) {
  $("cards").replaceChildren(...PANTRIES.map((p) => {
    const live = run?.pantries?.[p.slug], notice = live ? live.notice : p.notice;
    const card = el("article", { className: `card ${state === "asking" ? "asking" : ""} ${live && !live.up ? "down" : ""}` }, el("h3", { textContent: p.name }), el("p", { className: "about", textContent: p.about }));
    card.style.setProperty("--c", p.color);
    if (notice) card.append(el("p", { className: "notice" }, el("b", { textContent: "On its door: " }), notice));
    if (state === "asking") card.append(el("p", { className: "state", textContent: "Asking its agent…" }));
    else if (live && !live.up) card.append(el("p", { className: "state", textContent: "No answer. Carrying on without it." }));
    else if (live) card.append(el("ul", {}, ...run.items.map((i) => { const o = run.offers.find((x) => x.pantry === p.slug && x.itemId === i.id); return o ? el("li", { className: o.accepted ? "yes" : "no" }, el("b", { textContent: `${o.accepted ? "Yes" : "No"}: ${i.description}` }), o.reason) : null; })));
    else card.append(el("p", { className: "about" }, el("a", { href: p.url, textContent: "Visit its own site" })));
    return card;
  }));
}
function plan() {
  const opens = (s) => { const w = run.offers.find((x) => x.pantry === s && x.window)?.window; return w ? `${w.dayOffset}${w.start}` : "9"; };
  const slugs = [...new Set(run.plan.map((a) => a.pantry))].sort((a, b) => opens(a).localeCompare(opens(b))), total = run.plan.reduce((n, a) => n + a.quantity, 0), all = run.items.reduce((n, i) => n + i.quantity, 0);
  const lapsed = run.phase === "lapsed", failed = run.holds.filter((h) => h.state === "failed"), sure = run.holds.filter((h) => h.state === "confirmed").reduce((n, h) => n + h.quantity, 0);
  const done = run.phase === "confirmed", off = run.phase === "cancelled";
  $("h4").textContent = lapsed ? "Time ran out" : done ? (failed.length ? "Only part of the plan is confirmed" : "Plan confirmed") : off ? "Plan cancelled" : "Your drop-off plan";
  $("planlead").textContent = lapsed ? "The pantries only hold space for 15 minutes, so nothing is confirmed. Ask again to get a fresh plan." : off ? "The space was given back to the pantries." : done && failed.length ? `${sure} of ${all} items are confirmed. Call the pantry marked below about the rest.` : total ? `${total} of ${all} items have a home, in ${slugs.length} stop${slugs.length > 1 ? "s" : ""}. ${done ? "The pantry agents have it on record." : "The space is held for 15 minutes."}` : "Nobody can take this today. The reasons are on each pantry above.";
  $("why").textContent = run.why; $("why").hidden = !run.why || off || lapsed;
  $("rounds").replaceChildren(...(off || lapsed ? [] : slugs.map((s) => {
    const o = run.offers.find((x) => x.pantry === s && x.window), w = o?.window, mine = run.plan.filter((a) => a.pantry === s), bad = run.holds.some((h) => h.pantry === s && h.state === "failed");
    const li = el("li", {}, el("div", {}, el("h3", { textContent: pantry(s).short }), el("p", { className: "when", textContent: w ? `${w.day}, ${clock(w.start)} to ${clock(w.end)}` : "" }), bad ? el("p", { className: "failed", textContent: "Did not confirm. Call them." }) : null),
      el("ul", {}, ...mine.map((a) => el("li", {}, el("span", { className: "qty", textContent: a.quantity }), run.items.find((i) => i.id === a.itemId).description))));
    li.style.setProperty("--c", pantry(s).color); return li;
  })));
  $("left").hidden = off || lapsed || !run.left.length;
  $("left").replaceChildren(el("b", { textContent: "Still needs a home: " }), run.left.map((l) => `${l.quantity} ${run.items.find((i) => i.id === l.itemId).description}`).join(", "));
  $("decide").hidden = run.phase !== "held" || !total; $("after").hidden = run.phase === "held" && total > 0; $("retry").hidden = !lapsed; $("plan").hidden = false;
}
$("say").addEventListener("submit", (e) => { e.preventDefault(); busy($("send"), "Reading…", async () => {
  $("list").hidden = $("plan").hidden = true; $("log").replaceChildren(); shown = 0; run = null; cards();
  const demo = { notices: {}, faults: {}, shared: $("shared").checked };
  for (const f of $("faultlist").children) { const s = f.dataset.slug; if (f.querySelector("select").value) demo.faults[s] = f.querySelector("select").value; demo.notices[s] = f.querySelector("input").value; }
  const r = await api("/api/runs", { text: $("text").value, demo }); run = r.run; key = r.key; log(); items(); $("list").scrollIntoView({ behavior: "smooth", block: "nearest" });
}); });
$("askall").addEventListener("click", () => busy($("askall"), "Asking…", async () => {
  const list = readItems(), limits = { maxStops: Number($("maxStops").value) || null, notBefore: $("notBefore").value || null, notAfter: $("notAfter").value || null };
  $("plan").hidden = true; run.pantries = {}; cards("asking"); $("stops").scrollIntoView({ behavior: "smooth", block: "start" });
  run = (await api(`/api/runs/${run.id}/ask`, { items: list, limits })).run; log(); cards();
  $("askall").textContent = "Planning…";
  run = (await api(`/api/runs/${run.id}/plan`)).run; log(); cards(); plan(); $("list").hidden = true; $("plan").scrollIntoView({ behavior: "smooth", block: "nearest" });
}));
const finish = (b, verb, text) => busy(b, text, async () => { run = (await api(`/api/runs/${run.id}/${verb}`)).run; log(); plan(); });
$("yes").addEventListener("click", () => finish($("yes"), "confirm", "Confirming…"));
$("no").addEventListener("click", () => finish($("no"), "cancel", "Cancelling…"));
$("save").addEventListener("click", () => { const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], { type: "application/json" })), download: `pantrylink-${run.id}.json` }); a.click(); URL.revokeObjectURL(a.href); });
$("retry").addEventListener("click", () => { $("plan").hidden = true; $("list").hidden = false; $("askall").click(); });
$("print").addEventListener("click", () => window.print());
$("again").addEventListener("click", () => location.reload());
$("samples").append(...SAMPLES.map(([t, m]) => el("button", { type: "button", textContent: t, onclick: () => { $("text").value = m; $("text").focus(); } })));
$("faultlist").append(...PANTRIES.map((p) => { const d = el("div", { className: "fault" }, el("b", { textContent: p.short }), el("select", { ariaLabel: `${p.short} behaviour` }, ...[["", "Works normally"], ["offline", "Goes offline"], ["withdraw", "Backs out late"]].map(([v, t]) => el("option", { value: v, textContent: t }))), el("input", { type: "text", maxLength: 300, value: p.notice, placeholder: "Write a notice for its door", ariaLabel: `${p.short} notice` })); d.dataset.slug = p.slug; return d; }));
$("text").value = SAMPLES[0][1];
cards();
