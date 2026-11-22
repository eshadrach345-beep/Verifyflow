"use strict";

const BASE_URL = "https://api.bitcall.io";
const TIMEOUT_MS = 20000;

function credentials(env = process.env) {
  const keyId = String(env.BITCALL_KEY_ID || "").trim();
  const secret = String(env.BITCALL_API_SECRET || "").trim();
  if (!keyId || !secret) {
    const error = new Error("Bitcall API credentials are not configured.");
    error.code = "BITCALL_NOT_CONFIGURED";
    throw error;
  }
  return { keyId, secret };
}

function safeError(code, status) {
  const error = new Error("Bitcall could not complete the request.");
  error.code = code || "BITCALL_API_ERROR";
  error.status = status || 502;
  return error;
}

async function request(method, path, options = {}) {
  const auth = credentials(options.env || process.env);
  if (!/^\/v1\/[a-z0-9/_-]+$/i.test(path)) throw safeError("BITCALL_INVALID_PATH", 400);
  const url = new URL(BASE_URL + path);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "x-key-id": auth.keyId,
        "x-api-secret": auth.secret,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {})
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
      cache: "no-store"
    });
  } catch (cause) {
    const error = safeError(cause?.name === "AbortError" ? "BITCALL_TIMEOUT" : "BITCALL_NETWORK_ERROR", 502);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  let payload;
  try { payload = await response.json(); }
  catch { throw safeError("BITCALL_INVALID_RESPONSE", response.status); }
  if (!response.ok || payload?.error) {
    const code = String(payload?.error?.code || payload?.code || (response.status === 401 ? "INVALID_API_KEY" : "BITCALL_API_ERROR"));
    const error = safeError(code, response.status);
    error.retryable = response.status === 429 || response.status >= 500;
    throw error;
  }
  return payload;
}

function unwrap(payload) {
  return payload && Object.prototype.hasOwnProperty.call(payload, "data") ? payload.data : payload;
}

async function getAllPages(path, query = {}, options = {}) {
  const pageSize = 200;
  const all = [];
  let page = 1;
  let lastMeta = null;
  do {
    const payload = await request("GET", path, {
      ...options,
      query: { ...query, page, pageSize }
    });
    const data = unwrap(payload);
    const rows = Array.isArray(data) ? data :
      Array.isArray(data?.items) ? data.items :
      Array.isArray(data?.plans) ? data.plans :
      Array.isArray(data?.products) ? data.products : [];
    all.push(...rows);
    lastMeta = payload?.meta || data?.meta || null;
    const hasNext = lastMeta?.hasNext === true ||
      (Number(lastMeta?.totalPages) > page);
    if (!hasNext || rows.length === 0) break;
    page += 1;
    if (page > 100) throw safeError("BITCALL_PAGINATION_LIMIT", 502);
  } while (true);
  return { items: all, meta: lastMeta };
}

async function getOtpServices(countryCode, options = {}) {
  return getAllPages("/v1/otp/services", { country_code: String(countryCode || "").toUpperCase() }, options);
}

async function getOtpCountries(options = {}) {
  const payload = await request("GET", "/v1/otp/countries", options);
  const data = unwrap(payload);
  return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
}

async function getEsimPlans(options = {}) {
  return getAllPages("/v1/esim/plans", {}, options);
}

async function getEsimCountries(options = {}) {
  const payload = await request("GET", "/v1/esim/countries", options);
  const data = unwrap(payload);
  return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
}

async function getHlrProducts(options = {}) {
  const payload = await request("GET", "/v1/hlr/products", options);
  const data = unwrap(payload);
  return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
}

module.exports = {
  request, getOtpServices, getOtpCountries, getEsimPlans, getEsimCountries, getHlrProducts
};
