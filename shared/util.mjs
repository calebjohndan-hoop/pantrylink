import { createHash, generateKeyPairSync, createPrivateKey, createPublicKey, randomBytes, sign as edSign, verify as edVerify } from "node:crypto";

/** JSON with sorted keys, so the same data always gives the same bytes to sign. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
export const hash = (v) => createHash("sha256").update(typeof v === "string" ? v : canonical(v)).digest("hex").slice(0, 32);
export const newId = (prefix) => `${prefix}_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;

export function newIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"), privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64") };
}
export const signData = (privateKey, data) =>
  edSign(null, Buffer.from(canonical(data)), createPrivateKey({ key: Buffer.from(privateKey, "base64"), type: "pkcs8", format: "der" })).toString("base64");
export function verifyData(publicKey, data, signature) {
  try {
    return edVerify(null, Buffer.from(canonical(data)), createPublicKey({ key: Buffer.from(publicKey, "base64"), type: "spki", format: "der" }), Buffer.from(signature, "base64"));
  } catch { return false; }
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

/** Read a JSON body with a size limit. */
export async function readBody(req, max = 24000) {
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, "That request is too large.");
  try { const v = JSON.parse(text || "{}"); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* below */ }
  throw new HttpError(400, "The request body must be a JSON object.");
}

/** Local calendar facts for a time zone. */
export function localNow(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, day: p.weekday.toLowerCase(), minutes: Number(p.hour) * 60 + Number(p.minute) };
}
