// A pantry's own rules. No model is involved: a wrong number here would send food to the wrong door.
import { CATEGORIES, TIME_ZONE } from "./shared/catalog.mjs";
import { localNow } from "./shared/util.mjs";
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const NAMES = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const mins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** The next window that is still open long enough to reach, counting today. */
export function nextWindow(pantry, now) {
  const local = localNow(now, TIME_ZONE);
  const start = DAYS.indexOf(local.day);
  for (let offset = 0; offset <= 7; offset += 1) {
    const day = DAYS[(start + offset) % 7];
    const open = pantry.windows.filter((w) => w.days.includes(day) && (offset > 0 || local.minutes < mins(w.end) - 30)).sort((a, b) => mins(a.start) - mins(b.start))[0];
    if (open) return { dayOffset: offset, day: offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : NAMES[day], start: open.start, end: open.end };
  }
  return null;
}
export function badItem(i) {
  if (!i || typeof i !== "object") return "Each item must be an object.";
  if (typeof i.id !== "string" || !/^[a-z0-9]{1,12}$/i.test(i.id)) return "Each item needs a short id.";
  if (!Object.hasOwn(CATEGORIES, i.category)) return "Unknown food category.";
  if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 1000) return "Quantity must be a whole number from 1 to 1000.";
  if (!Number.isInteger(i.daysLeft) || i.daysLeft < 0 || i.daysLeft > 730) return "Days left must be a whole number from 0 to 730.";
  if (typeof i.cold !== "boolean") return "Say whether the food must stay cold.";
  return null;
}
/** Room left for a category: the per-drop limit and weekly need, less what is already held. */
export function roomLeft(pantry, category, held = 0) {
  const rule = pantry.accepts[category];
  if (!rule) return 0;
  const need = pantry.needs[category];
  return Math.max(0, Math.min(rule.maxPerDrop, need ? need.perWeek : rule.maxPerDrop) - held);
}
export function judge(pantry, item, held, now) {
  const label = CATEGORIES[item.category].toLowerCase();
  const no = (reason) => ({ accepted: false, maxQuantity: 0, capLeft: 0, reason });
  const rule = pantry.accepts[item.category];
  if (!rule) return no(`Does not take ${label}.`);
  if (item.cold && !pantry.coldStorage) return no("No cold storage, so it cannot take food that must stay cold.");
  if (item.daysLeft < rule.minDays) return no(`Needs ${rule.minDays} or more days of shelf life for this. It has ${item.daysLeft}.`);
  const window = nextWindow(pantry, now);
  if (!window) return no("No drop-off window this week.");
  if (window.dayOffset > item.daysLeft) return no(`Next opening is ${window.day}, after this food expires.`);
  const capLeft = roomLeft(pantry, item.category, held);
  if (capLeft === 0) return no("Already full for this kind of food this week.");
  const maxQuantity = Math.min(item.quantity, capLeft);
  return { accepted: true, maxQuantity, capLeft, need: pantry.needs[item.category]?.priority ?? "low", window, reason: maxQuantity < item.quantity ? `Can take ${maxQuantity} of ${item.quantity}.` : `Can take all ${item.quantity}.` };
}
