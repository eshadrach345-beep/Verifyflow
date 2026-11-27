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
      { providerCode: payload?.code ?? null, responseReceived: true, providerHttpStatus: response.status, providerDescription: String(payload?.desc || "").slice(0, 240) });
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
      providerHttpStatus: response.status,
      providerDescription: String(payload?.desc || "").slice(0, 240),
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

function normalizeDomainListPage(data) {
  if (Array.isArray(data)) return { results: data, total: null };
  if (!data || typeof data !== "object") {
    throw makeError("OPENPROVIDER_DOMAIN_LIST_UNCLEAR", "Openprovider domain inventory response could not be interpreted.", 502, {
      responseReceived: true,
      responseDataType: data === null ? "null" : typeof data,
      responseKeys: []
    });
  }
  const key = ["results", "domains", "items", "result"].find(name => Array.isArray(data[name]));
  if (key) {
    const parsedTotal = Number(data.total);
    return {
      results: data[key],
      total: Number.isSafeInteger(parsedTotal) && parsedTotal >= 0 ? parsedTotal : null
    };
  }
  if (data.domain && typeof data.domain === "object") return { results: [data], total: 1 };
  if (data.name && data.extension) return { results: [data], total: 1 };
  throw makeError("OPENPROVIDER_DOMAIN_LIST_UNCLEAR", "Openprovider domain inventory response could not be interpreted.", 502, {
    responseReceived: true,
    responseDataType: Array.isArray(data) ? "array" : typeof data,
    responseKeys: Object.keys(data).slice(0, 20)
  });
}


function normalizeSslListPage(data, errorCode = "OPENPROVIDER_SSL_LIST_UNCLEAR") {
  if (Array.isArray(data)) return { results: data, total: null };
  if (!data || typeof data !== "object") {
    throw makeError(errorCode, "Openprovider SSL list response could not be interpreted.", 502, {
      responseReceived: true,
      responseDataType: data === null ? "null" : typeof data,
      responseKeys: []
    });
  }
  const key = ["results", "products", "orders", "items", "result"].find(name => Array.isArray(data[name]));
  if (!key) {
    throw makeError(errorCode, "Openprovider SSL list response could not be interpreted.", 502, {
      responseReceived: true,
      responseDataType: typeof data,
      responseKeys: Object.keys(data).slice(0, 20)
    });
  }
  const parsedTotal = Number(data.total);
  return {
    results: data[key],
    total: Number.isSafeInteger(parsedTotal) && parsedTotal >= 0 ? parsedTotal : null
  };
}

function normalizeSslProductListPage(data) {
  return normalizeSslListPage(data, "OPENPROVIDER_SSL_PRODUCT_LIST_UNCLEAR");
}

async function listSslProducts({
  limit = 1000,
  offset = 0,
  withPrice = true,
  withSupportedSoftware = true,
  withDescription = true
} = {}) {
  const pageSize = Number(limit);
  const pageOffset = Number(offset);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000 ||
      !Number.isSafeInteger(pageOffset) || pageOffset < 0) {
    throw makeError("OPENPROVIDER_SSL_PRODUCT_LIST_OPTIONS_INVALID", "Openprovider SSL product list options are invalid.", 400);
  }
  return request("GET", "ssl/products", {
    query: {
      limit: pageSize,
      offset: pageOffset,
      with_price: Boolean(withPrice),
      with_supported_software: Boolean(withSupportedSoftware),
      with_description: Boolean(withDescription)
    }
  });
}

async function listSslOrders({ limit = 1, offset = 0, status } = {}) {
  const pageSize = Number(limit);
  const pageOffset = Number(offset);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000 ||
      !Number.isSafeInteger(pageOffset) || pageOffset < 0) {
    throw makeError("OPENPROVIDER_SSL_ORDER_LIST_OPTIONS_INVALID", "Openprovider SSL order list options are invalid.", 400);
  }
  const validStatuses = new Set(["ACT", "PAI", "REQ", "REJ", "FAI", "EXP"]);
  const normalizedStatus = status == null || status === "" ? undefined : String(status).toUpperCase();
  if (normalizedStatus && !validStatuses.has(normalizedStatus)) {
    throw makeError("OPENPROVIDER_SSL_ORDER_STATUS_INVALID", "Openprovider SSL order status is invalid.", 400);
  }
  return request("GET", "ssl/orders", {
    query: { limit: pageSize, offset: pageOffset, status: normalizedStatus }
  });
}

async function listSslApproverEmails({ productId, domain } = {}) {
  const id = String(productId == null ? "" : productId).trim();
  if (!/^\\d{1,6}$/.test(id) || Number(id) < 1) {
    throw makeError("OPENPROVIDER_SSL_PRODUCT_ID_INVALID", "A valid Openprovider SSL product ID is required.", 400);
  }
  const hostname = String(domain || "").trim().toLowerCase();
  splitDomain(hostname);
  const data = await request("GET", "ssl/approver-emails", {
    query: { product_id: id, domain: hostname }
  });
  const normalized = normalizeSslListPage(
    Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : data),
    "OPENPROVIDER_SSL_APPROVER_EMAILS_UNCLEAR"
  );
  const emails = normalized.results.filter(value => typeof value === "string" && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value));
  return { emails: [...new Set(emails)], total: normalized.total };
}

async function listDomains({ limit = 100, maxPages = 2000 } = {}) {
  const pageSize = Number(limit);
  const pageCap = Number(maxPages);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000 ||
      !Number.isSafeInteger(pageCap) || pageCap < 1 || pageCap > 2000) {
    throw makeError("OPENPROVIDER_DOMAIN_LIST_OPTIONS_INVALID", "Openprovider domain inventory page options are invalid.", 400);
  }
  const results = [];
  let total = null;
  let previousPageSignature = "";
  for (let pageNumber = 0; pageNumber < pageCap; pageNumber += 1) {
    const offset = pageNumber * pageSize;
    let rawPage;
    try {
      rawPage = await request("GET", "mailcow/domains/list", {
        query: { limit: pageSize, offset }
      });
    } catch (error) {
      // Openprovider documents provider code 99 as "No data returned".
      // A new Mailcow account can legitimately have no domains yet. Treat
      // that response as an empty inventory only for this read-only list call;
      // all other provider errors must still stop provisioning.
      if (Number(error?.providerCode) === 99 && error?.responseReceived === true) {
        if (results.length === 0) return { results: [], total: 0 };
        break;
      }
      throw error;
    }
    const page = normalizeDomainListPage(rawPage);
    const signature = JSON.stringify(page.results);
    if (pageNumber > 0 && signature === previousPageSignature) break;
    previousPageSignature = signature;
    results.push(...page.results);
    if (page.total !== null) total = page.total;
    if (page.results.length < pageSize ||
        (total !== null && results.length >= total)) break;
  }
  return { results, total: total === null ? results.length : total };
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
  normalizeDomainListPage,
  normalizeSslListPage,
  normalizeSslProductListPage,
  listSslProducts,
  listSslOrders,
  listSslApproverEmails,
  listDomains,
  addDomain,
  createMailboxSeats,
  listOrders,
  assignMailbox,
  getDkim,
  getMailboxPassword,
  clearTokenCache
};
