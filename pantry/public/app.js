import { CATEGORIES } from "./catalog.js";
import { PANTRY as p } from "./data.js";
const $ = (id) => document.getElementById(id), DAY = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}\u00a0${h < 12 ? "AM" : "PM"}`; };
const add = (parent, tag, text) => { const e = document.createElement(tag); e.textContent = text; parent.append(e); return e; };
document.title = p.name; document.body.style.setProperty("--c", p.color);
$("name").textContent = p.name; $("about").textContent = p.about; $("hub").href = p.hub;
if (p.notice) { $("notice").textContent = p.notice; $("notice").hidden = false; }
for (const w of p.windows) add($("windows"), "li", `${w.days.length === 7 ? "Every day" : w.days.map((d) => DAY[d]).join(", ")}, ${clock(w.start)} to ${clock(w.end)}`);
for (const [c, r] of Object.entries(p.accepts)) { const tr = document.createElement("tr"); add(tr, "td", CATEGORIES[c]); add(tr, "td", r.maxPerDrop); add(tr, "td", r.minDays); $("takes").append(tr); }
