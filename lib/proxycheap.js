"use strict";
// Proxy-Cheap client. Credentials are read server-side from environment variables only.
const BASE = "https://api.proxy-cheap.com/";
const configuredMargin = Number(process.env.PROXYCHEAP_MARGIN_PERCENT || 65);
const MARGIN_PERCENT = Number.isFinite(configuredMargin) && configuredMargin >= 0 && configuredMargin <= 500 ? configuredMargin : 65;

function headers() {
  const key = String(process.env.PROXYCHEAP_API_KEY || "").trim();
  const secret = String(process.env.PROXYCHEAP_API_SECRET || "").trim();
  if (!key || !secret) {
    const e = new Error("Proxy-Cheap API key and secret are both required.");
    e.code = "PROXYCHEAP_NOT_CONFIGURED";
    throw e;
  }
  return { Accept: "application/json", "Content-Type": "application/json", "X-Api-Key": key, "X-Api-Secret": secret };
}
async function call(method, path, body) {
  const r = await fetch(new URL(String(path).replace(/^\/+/, ""), BASE), {
    method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error("Proxy-Cheap request failed (" + r.status + ").");
    e.code = "PROXYCHEAP_HTTP_" + r.status; e.status = r.status; throw e;
  }
  return data;
}
// Customer price in USD = supplier price + configured margin, rounded up to a cent.
function sellCents(costUsd) {
  const value = Number(costUsd);
  if (!Number.isFinite(value) || value < 0) throw new Error("Invalid Proxy-Cheap supplier price.");
  return Math.ceil(value * (1 + MARGIN_PERCENT / 100) * 100 - 1e-9);
}
function applyMargin(node) {
  if (Array.isArray(node)) return node.map(applyMargin);
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = typeof v === "number" && /(?:price|subtotal|total)$/i.test(k)
        ? sellCents(v) / 100 : applyMargin(v);
    }
    return out;
  }
  return node;
}
module.exports = { call, sellCents, applyMargin, MARGIN_PERCENT };
