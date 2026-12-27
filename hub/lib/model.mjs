// One door to the AI models (OpenRouter). It handles timeouts, fallback models, bad JSON and the free daily limit.
export const DEFAULT_MODELS = ["deepseek/deepseek-v4-flash-0731", "google/gemma-4-26b-a4b-it", "qwen/qwen3.8-flash"];
export class ModelError extends Error { constructor(kind, message) { super(message); this.kind = kind; } }

export function parseJson(text) {
  const t = String(text ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

export function createModel({ apiKey, baseUrl = "https://openrouter.ai/api/v1", models = DEFAULT_MODELS, fetchFn = fetch, timeoutMs = 20000 }) {
  /** Ask for JSON. `check` returns an error text, or null when the reply is usable. */
  async function ask({ system, user, check, deadlineMs = 42000, maxTokens = 2500 }) {
    if (!apiKey) throw new ModelError("no_key", "No AI key is set on the server.");
    const began = Date.now(), tried = [];
    let messages = [{ role: "system", content: system }, { role: "user", content: user }];
    let last = new ModelError("failed", "No model answered.");
    for (const model of models.slice(0, 3)) {
      for (let pass = 0; pass < 2; pass += 1) {
        const left = deadlineMs - (Date.now() - began);
        if (left < 4000) throw last;
        const t0 = Date.now();
        try {
          const res = await fetchFn(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
            method: "POST", signal: AbortSignal.timeout(Math.min(timeoutMs, left)),
            headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "x-title": "PantryLink" },
            body: JSON.stringify({ model, messages, temperature: 0, max_tokens: maxTokens, reasoning: { enabled: false } }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.status === 401 || res.status === 402) throw new ModelError("key", "The AI key was refused.");
          if (res.status === 429 && /day|daily/i.test(JSON.stringify(data.error ?? ""))) throw new ModelError("quota", "The free AI limit for today is used up.");
          if (!res.ok || data.error) throw new ModelError("busy", `${model} is busy (${data.error?.code ?? res.status}).`);
          const text = data.choices?.[0]?.message?.content, value = parseJson(text);
          const problem = value ? check(value) : "The reply was not a JSON object.";
          tried.push({ model, ms: Date.now() - t0, ok: !problem, ...(problem ? { problem } : {}) });
          if (!problem) return { value, model: data.model ?? model, ms: Date.now() - began, tokens: data.usage?.total_tokens ?? null, tried };
          last = new ModelError("invalid", problem);
          messages = [...messages.slice(0, 2), { role: "assistant", content: String(text ?? "").slice(0, 3000) }, { role: "user", content: `That reply was rejected: ${problem} Send the corrected JSON object only.` }];
        } catch (e) {
          if (e instanceof ModelError && (e.kind === "key" || e.kind === "quota")) throw e;
          last = e instanceof ModelError ? e : new ModelError("timeout", `${model} took too long.`);
          tried.push({ model, ms: Date.now() - t0, ok: false, problem: last.message });
          break; // try the next model
        }
      }
      messages = messages.slice(0, 2);
    }
    throw last;
  }
  return { ask, ready: Boolean(apiKey), models };
}
