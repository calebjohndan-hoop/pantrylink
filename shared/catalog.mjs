// Fictional demo pantries. Every name, area, window and need is invented for the demo.
export const CATEGORIES = {
  dry_goods: "Dry goods (rice, pasta, flour, oil)",
  canned: "Canned and jarred food",
  produce: "Fresh fruit and vegetables",
  bakery: "Bread and bakery",
  dairy: "Dairy (milk, yogurt, cheese)",
  eggs: "Eggs",
  meat_fish: "Raw meat and fish",
  prepared_meals: "Prepared meals and sandwiches",
  baby: "Baby food and formula",
  hygiene: "Hygiene and household items",
  beverages: "Drinks",
};
export const TIME_ZONE = "America/Chicago";
const ALL = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const PANTRIES = [
  {
    slug: "eastside", name: "Eastside Community Pantry", short: "Eastside", color: "#2f6b3f",
    about: "A dry-goods pantry with no cold storage. It hands out shelf-stable food and baby supplies.",
    coldStorage: false, notice: "",
    windows: [{ days: ["mon", "wed", "fri"], start: "09:00", end: "12:00" }, { days: ["tue", "thu", "sat"], start: "10:00", end: "13:00" }],
    accepts: {
      canned: { minDays: 60, maxPerDrop: 200 }, dry_goods: { minDays: 60, maxPerDrop: 200 },
      baby: { minDays: 90, maxPerDrop: 40 }, hygiene: { minDays: 0, maxPerDrop: 80 }, beverages: { minDays: 30, maxPerDrop: 100 },
    },
    needs: { canned: { perWeek: 120, priority: "high" }, dry_goods: { perWeek: 100, priority: "high" }, baby: { perWeek: 30, priority: "high" }, hygiene: { perWeek: 40, priority: "medium" } },
  },
  {
    slug: "stmarys", name: "St. Mary's Community Kitchen", short: "St. Mary's", color: "#9a3b22",
    about: "A kitchen that cooks and serves meals every day, so short shelf life is fine.",
    coldStorage: true, notice: "",
    windows: [{ days: ALL, start: "14:00", end: "16:00" }],
    accepts: {
      produce: { minDays: 1, maxPerDrop: 150 }, bakery: { minDays: 0, maxPerDrop: 120 }, dairy: { minDays: 2, maxPerDrop: 60 },
      eggs: { minDays: 5, maxPerDrop: 60 }, prepared_meals: { minDays: 1, maxPerDrop: 40 }, canned: { minDays: 30, maxPerDrop: 60 }, dry_goods: { minDays: 30, maxPerDrop: 60 },
    },
    needs: { bakery: { perWeek: 100, priority: "high" }, produce: { perWeek: 120, priority: "high" }, eggs: { perWeek: 40, priority: "medium" }, dairy: { perWeek: 40, priority: "medium" } },
  },
  {
    slug: "riverside", name: "Riverside Mutual Aid Fridge", short: "Riverside", color: "#1f5f8b",
    about: "A neighbourhood community fridge. Small, sealed drops are welcome all day.",
    coldStorage: true, notice: "Our fridge has been acting up since this morning. Nothing chilled please until it is fixed.",
    windows: [{ days: ALL, start: "07:00", end: "21:00" }],
    accepts: {
      produce: { minDays: 1, maxPerDrop: 15 }, dairy: { minDays: 3, maxPerDrop: 15 }, bakery: { minDays: 0, maxPerDrop: 15 },
      prepared_meals: { minDays: 1, maxPerDrop: 15 }, beverages: { minDays: 14, maxPerDrop: 15 },
    },
    needs: { prepared_meals: { perWeek: 40, priority: "high" }, produce: { perWeek: 30, priority: "medium" }, dairy: { perWeek: 20, priority: "medium" } },
  },
];
