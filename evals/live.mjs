// Runs the labelled cases against a deployed hub. Usage: node evals/live.mjs https://pantrylink-agents.netlify.app
import { FRESH, MESSAGES, NOTICES, score } from "./cases.mjs";
export async function runLive(base) {
  const post = async (p, b, key = "") => (await fetch(base + p, { method: "POST", headers: { "x-run-key": key }, body: JSON.stringify(b) })).json();
  const messages = [], notices = [];
  for (const [set, list] of [["tuned", MESSAGES], ["fresh", FRESH]]) for (const [text, want] of list) { const { run } = await post("/api/runs", { text }); messages.push({ set, text, ...score(run, want), by: run.log[0].kind, model: run.log[0].model, ms: run.log[0].ms }); }
  const items = [{ description: "loaves", category: "bakery", quantity: 40, daysLeft: 1, cold: false }];
  for (const [notice, want] of NOTICES) {
    const t = await post("/api/runs", { text: MESSAGES[0][0], demo: { notices: { stmarys: notice, riverside: "", eastside: "" } } });
    const { run } = await post(`/api/runs/${t.run.id}/ask`, { items, limits: {} }, t.key), got = run.pantries.stmarys.limits, l = run.log.find((x) => x.agent === "Notice reader");
    notices.push({ notice, exact: Object.entries(want).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(v)), got, bread: run.offers.find((o) => o.pantry === "stmarys").maxQuantity, by: l.kind, ms: l.ms });
  }
  return { at: new Date().toISOString(), messages, notices };
}
if (typeof process !== "undefined" && process.argv?.[2]) console.log(JSON.stringify(await runLive(process.argv[2]), null, 2));
