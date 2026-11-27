"use strict";

const API_LIVE = "https://api.dynadot.com/api3.json";
const API_SANDBOX = "https://api-sandbox.dynadot.com/api3.json";
const CACHE_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12000;

let cachedPrices = null;
let cachedAt = 0;
let inFlight = null;

function configuration() {
  const mode = String(process.env.DYNADOT_MODE || "production").trim().toLowerCase();
  const sandbox = ["sandbox", "test"].includes(mode);
  if (!sandbox && !["production", "prod", "live"].includes(mode)) {
    const error = new Error("Dynadot mode is not configured.");
    error.code = "DYNADOT_MODE_INVALID";
    throw error;
  }
  const apiKey = String(process.env[sandbox ? "DYNADOT_SANDBOX_API_KEY" : "DYNADOT_API_KEY"] || "").trim();
  if (!apiKey) {
    const error = new Error("Dynadot API credentials are not configured.");
    error.code = "DYNADOT_NOT_CONFIGURED";
    throw error;
  }
  return { apiKey, apiUrl: sandbox ? API_SANDBOX : API_LIVE };
}

function configured() {
  try { configuration(); return true; } catch { return false; }
}

function numericPrice(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function parseTldPriceResponse(payload) {
  const envelope = payload?.TldPriceResponse;
  if (!envelope || typeof envelope !== "object" ||
      Number(envelope.ResponseCode ?? envelope.SuccessCode) !== 0 ||
      (envelope.Status && String(envelope.Status).toLowerCase() !== "success")) {
    const error = new Error("Dynadot did not return a successful TLD price response.");
    error.code = "DYNADOT_PRICE_RESPONSE_INVALID";
    throw error;
  }
  const raw = envelope.TldPrice ?? envelope.TldPriceContent?.TldContent ?? [];
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const prices = rows.flatMap(row => {
    if (!row || typeof row !== "object") return [];
    const suffix = String(row.Tld || row.tld || "").trim().toLowerCase().replace(/^\./, "");
    const registrationUsd = numericPrice(row.Price?.Register ?? row.price?.register ?? row.RegistrationPrice);
    if (!/^[a-z0-9-]{2,63}$/.test(suffix) || registrationUsd == null) return [];
    const renewalUsd = numericPrice(row.Price?.Renew ?? row.price?.renew ?? row.RenewalPrice);
    const transferUsd = numericPrice(row.Price?.Transfer ?? row.price?.transfer ?? row.TransferPrice);
    return [{ tld: "." + suffix, registrationUsd, renewalUsd, transferUsd }];
  });
  if (!prices.length) {
    const error = new Error("Dynadot returned no usable TLD prices.");
    error.code = "DYNADOT_PRICE_LIST_EMPTY";
    throw error;
  }
  return prices;
}

async function fetchPrices() {
  const { apiKey, apiUrl } = configuration();
  const url = new URL(apiUrl);
  url.searchParams.set("key", apiKey);
  url.searchParams.set("command", "tld_price");
  url.searchParams.set("currency", "USD");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal: controller.signal });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      const error = new Error("Dynadot TLD pricing could not be reached.");
      error.code = response.status === 401 ? "DYNADOT_AUTH_FAILED" : "DYNADOT_PRICE_REQUEST_FAILED";
      throw error;
    }
    return parseTldPriceResponse(payload);
  } catch (cause) {
    if (cause?.code) throw cause;
    const error = new Error("Dynadot TLD pricing request failed.");
    error.code = cause?.name === "AbortError" ? "DYNADOT_TIMEOUT" : "DYNADOT_NETWORK_ERROR";
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function getPrices({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedPrices && Date.now() - cachedAt < CACHE_MS) return cachedPrices;
  if (inFlight) return inFlight;
  inFlight = fetchPrices().then(prices => {
    cachedPrices = prices;
    cachedAt = Date.now();
    return prices;
  }).finally(() => { inFlight = null; });
  return inFlight;
}

function getPriceCacheInfo() {
  return { updatedAt: cachedAt ? new Date(cachedAt).toISOString() : null, stale: false };
}

function clearPriceCache() { cachedPrices = null; cachedAt = 0; inFlight = null; }

module.exports = { configured, configuration, parseTldPriceResponse, getPrices, getPriceCacheInfo, clearPriceCache };
