"use strict";

const REQUEST_TIMEOUT_MS = 15000;
let cachedToken = "";
let cachedTokenUntil = 0;
let cachedTokenScope = "";

function configuration() {
  const username = String(process.env.OPENPROVIDER_USERNAME || "").trim();
  const password = String(process.env.OPENPROVIDER_PASSWORD || "");
  const resellerHandle = String(process.env.OPENPROVIDER_RESELLER_HANDLE || "").trim();
  if (!username || !password || !resellerHandle) {
    const error = new Error("Openprovider API credentials are not configured.");
    error.code = "OPENPROVIDER_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  return { username, password, resellerHandle };
}

function baseUrl() {
  const raw = String(process.env.OPENPROVIDER_API_URL || "https://api.openprovider.eu/v1").trim();
  let parsed;
  try { parsed = new URL(raw.endsWith("/") ? raw : raw + "/"); }
  catch {
    const error = new Error("Openprovider API URL is invalid.");
    error.code = "OPENPROVIDER_INVALID_BASE_URL";
    error.status = 503;
    throw error;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    const error = new Error("Openprovider API URL must be an HTTPS base URL without credentials or query parameters.");
    error.code = "OPENPROVIDER_INVALID_BASE_URL";
    error.status = 503;
    throw error;
  }
  return parsed;
}

function makeError(code, message, status = 502, extra = {}) {
  const error = new Error(String(message || "Openprovider request failed.").slice(0, 240));
  error.code = code;
  error.status = status;
  Object.assign(error, extra);
  return error;
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: { Accept: "application/json", ...(options.headers || {}) }
    });
    const payload = await response.json().catch(() => null);
    return { response, payload };
  } catch (error) {
    if (error.name === "AbortError") {
      throw makeError("OPENPROVIDER_TIMEOUT", "Openprovider request timed out.", 504, { outcomeUnknown: true });
    }
    throw makeError("OPENPROVIDER_NETWORK_ERROR", "Openprovider could not be reached.", 502, { outcomeUnknown: true });
  } finally {
    clearTimeout(timeout);
  }
}

async function login(force = false) {
  const config = configuration();
  const base = baseUrl();
  const scope = base.origin + base.pathname + "|" + config.username;
  if (!force && cachedToken && cachedTokenScope === scope && cachedTokenUntil > Date.now() + 60000) return cachedToken;

  const url = new URL("auth/login", base);
  const { response, payload } = await fetchJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: config.username, password: config.password, ip: "0.0.0.0" })
  });
  if (!response.ok || !payload || Number(payload.code) !== 0 || !payload.data?.token) {
    throw makeError("OPENPROVIDER_AUTH_FAILED",
      payload?.desc || "Openprovider authentication failed.", response.status >= 500 ? 502 : 503,
      { providerCode: payload?.code ?? null, responseReceived: true });
  }
  cachedToken = String(payload.data.token);
  cachedTokenScope = scope;
  const expires = payload.data.expires_at ? new Date(payload.data.expires_at).getTime() : NaN;
  cachedTokenUntil = Number.isFinite(expires) && expires > Date.now()
    ? expires : Date.now() + 45 * 60 * 1000;
  return cachedToken;
}

async function request(method, path, options = {}) {
  configuration();
  const base = baseUrl();
  const url = new URL(String(path || "").replace(/^\/+/, ""), base);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  const token = await login();
  const { response, payload } = await fetchJson(url, {
    method: String(method || "GET").toUpperCase(),
    headers: {
      Authorization: "Bearer " + token,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  if (!response.ok || !payload || Number(payload.code) !== 0) {
    const status = response.status >= 500 ? 502 : response.status >= 400 ? response.status : 502;
    throw makeError("OPENPROVIDER_API_ERROR", payload?.desc || "Openprovider rejected the request.", status, {
      providerCode: payload?.code ?? null,
      responseReceived: Boolean(payload),
      outcomeUnknown: response.status >= 500
    });
  }
  return payload.data === undefined ? {} : payload.data;
}

function splitDomain(domain) {
  const value = String(domain || "").trim().toLowerCase().replace(/\.$/, "");
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) {
    const error = new Error("A valid registered domain is required.");
    error.code = "OPENPROVIDER_INVALID_DOMAIN";
    error.status = 400;
    throw error;
  }
  const index = value.lastIndexOf(".");
  return { name: value.slice(0, index), extension: value.slice(index + 1) };
}

async function listDomains() {
  const results = [];
  let total = Infinity;
  for (let offset = 0; offset < 2000 && results.length < total; offset += 100) {
    const page = await request("GET", "mailcow/domains/list", {
      query: { limit: 100, offset }
    });
    const rows = Array.isArray(page?.results) ? page.results : null;
    if (!rows) {
      throw makeError("OPENPROVIDER_DOMAIN_LIST_UNCLEAR", "Openprovider domain inventory response could not be interpreted.", 502);
    }
    results.push(...rows);
    const parsedTotal = Number(page.total);
    if (Number.isSafeInteger(parsedTotal) && parsedTotal >= 0) total = parsedTotal;
    if (rows.length < 100 || rows.length === 0) break;
  }
  return { results, total: Number.isFinite(total) ? total : results.length };
}

async function addDomain({ domain, description = "VerifyFlow customer domain" }) {
  const parts = typeof domain === "string" ? splitDomain(domain) : domain;
  const { resellerHandle } = configuration();
  return request("POST", "mailcow/domains", {
    body: { domain: parts, description, owner_handle: resellerHandle }
  });
}

async function createMailboxSeats(quantity, period = "1") {
  const count = Number(quantity);
  if (!Number.isSafeInteger(count) || count < 1 || count > 10) {
    const error = new Error("Mailbox quantity must be between 1 and 10.");
    error.code = "OPENPROVIDER_INVALID_QUANTITY";
    error.status = 400;
    throw error;
  }
  return request("POST", "mailcow/orders", {
    body: { quantity: String(count), period: String(period) }
  });
}

async function listOrders({ domain, mailbox, limit = 100 } = {}) {
  const parts = typeof domain === "string" ? splitDomain(domain) : domain;
  return request("GET", "mailcow/orders", {
    query: {
      "domain.name": parts.name,
      "domain.extension": parts.extension,
      mailbox,
      limit,
      offset: 0,
      "order_by.created_at": "desc"
    }
  });
}

async function assignMailbox({ domain, mailbox, name, password, resetPassword = false, subscriptionPeriod = "1" }) {
  const parts = typeof domain === "string" ? splitDomain(domain) : domain;
  return request("POST", "mailcow/orders/assign", {
    body: {
      name: String(name),
      domain: parts,
      mailbox: String(mailbox),
      password: String(password),
      reset_password: Boolean(resetPassword),
      subscription_period: String(subscriptionPeriod)
    }
  });
}

async function getDkim(domain) {
  const parts = typeof domain === "string" ? splitDomain(domain) : domain;
  return request("GET", "mailcow/dkim", {
    query: { "domain.name": parts.name, "domain.extension": parts.extension }
  });
}

async function getMailboxPassword(orderId) {
  const id = String(orderId || "").trim();
  if (!/^\d{1,20}$/.test(id)) {
    const error = new Error("Invalid Openprovider mailbox order ID.");
    error.code = "OPENPROVIDER_INVALID_ORDER_ID";
    error.status = 400;
    throw error;
  }
  return request("GET", "mailcow/orders/" + encodeURIComponent(id) + "/password");
}

function clearTokenCache() {
  cachedToken = "";
  cachedTokenUntil = 0;
  cachedTokenScope = "";
}

async function authenticate() {
  await login();
  return true;
}

module.exports = {
  configuration,
  authenticate,
  configured: () => {
    try { configuration(); return true; } catch { return false; }
  },
  baseUrl,
  request,
  splitDomain,
  listDomains,
  addDomain,
  createMailboxSeats,
  listOrders,
  assignMailbox,
  getDkim,
  getMailboxPassword,
  clearTokenCache
};
