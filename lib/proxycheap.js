"use strict";

const BASE_URL = "https://api.proxy-cheap.com/";
// Fixed 80% profit on supplier cost; do not allow environment overrides.
const MARGIN_PERCENT = 80;

function credentials() {
  const key = String(process.env.PROXYCHEAP_API_KEY || "").trim();
  const secret = String(process.env.PROXYCHEAP_API_SECRET || "").trim();
  if (!key || !secret) {
    const error = new Error("Proxy-Cheap API key and secret are both required.");
    error.code = "PROXYCHEAP_NOT_CONFIGURED";
    throw error;
  }
  return { "X-Api-Key": key, "X-Api-Secret": secret };
}

function apiKeyOnly() {
  const key = String(process.env.PROXYCHEAP_API_KEY || "").trim();
  if (!key) { const error = new Error("Proxy-Cheap API key is required."); error.code = "PROXYCHEAP_NOT_CONFIGURED"; throw error; }
  return { "X-Api-Key": key };
}

function safeId(value, label = "identifier") {
  const id = String(value || "").trim();
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(id)) {
    const error = new Error("Invalid Proxy-Cheap " + label + ".");
    error.code = "PROXYCHEAP_INVALID_INPUT";
    throw error;
  }
  return id;
}

async function call(method, path, body, authHeaders = credentials()) {
  const verb = String(method || "GET").toUpperCase();
  if (!["GET", "POST"].includes(verb)) throw Object.assign(new Error("Unsupported Proxy-Cheap method."), { code: "PROXYCHEAP_INVALID_METHOD" });
  const route = String(path || "").replace(/^\/+/, "");
  if (!route || route.includes("..") || /^https?:/i.test(route)) {
    throw Object.assign(new Error("Invalid Proxy-Cheap route."), { code: "PROXYCHEAP_INVALID_ROUTE" });
  }
  const headers = { Accept: "application/json", ...authHeaders };
  const options = { method: verb, headers, signal: AbortSignal.timeout(15000) };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(new URL(route, BASE_URL), options);
  } catch (cause) {
    const error = new Error("Proxy-Cheap network request failed.");
    error.code = cause?.name === "TimeoutError" ? "PROXYCHEAP_TIMEOUT" : "PROXYCHEAP_NETWORK_ERROR";
    error.cause = cause;
    throw error;
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error("Proxy-Cheap request failed (" + response.status + ").");
    error.code = "PROXYCHEAP_HTTP_" + response.status;
    error.status = response.status;
    error.providerCode = String(data?.code || data?.errorCode || "").slice(0, 80) || null;
    const providerMessage = String(data?.message || data?.detail || data?.error?.message || (typeof data?.error === "string" ? data.error : "") || "").slice(0, 240);
    if (providerMessage) { error.providerMessage = providerMessage; error.message = providerMessage; }
    throw error;
  }
  return data;
}

async function getServices() {
  // The provider's executable v2 example uses POST with JSON content type.
  // Send an explicit empty JSON object; omitting the body also omits the
  // Content-Type header and can be rejected by their API gateway.
  try {
    return await call("POST", "v2/order", {});
  } catch (error) {
    if (error.status !== 405) throw error;
    return call("GET", "v2/order");
  }
}
function getSetup(serviceId, planId) {
  const service = safeId(serviceId, "service ID");
  const payload = planId ? { planId: safeId(planId, "plan ID") } : {};
  return call("POST", "v2/order/" + encodeURIComponent(service), payload);
}
function getPrice(serviceId, payload) {
  const service = safeId(serviceId, "service ID");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw Object.assign(new Error("A valid proxy configuration is required."), { code: "PROXYCHEAP_INVALID_INPUT" });
  return call("POST", "v2/order/" + encodeURIComponent(service) + "/price", payload);
}
function executeOrder(serviceId, payload) {
  const service = safeId(serviceId, "service ID");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw Object.assign(new Error("A valid proxy configuration is required."), { code: "PROXYCHEAP_INVALID_INPUT" });
  return call("POST", "v2/order/" + encodeURIComponent(service) + "/execute", payload);
}
function getOrder(orderId) {
  return call("GET", "orders/" + encodeURIComponent(safeId(orderId, "order ID")));
}
function getOrderProxies(orderId) {
  return call("GET", "orders/" + encodeURIComponent(safeId(orderId, "order ID")) + "/proxies");
}
function getBalance() {
  // The documented balance endpoint is GET /account/balance.
  return call("GET", "account/balance", undefined, apiKeyOnly());
}

const TRAFFIC_SERVICE_IDS = new Set(["rotating-mobile", "rotating-residential"]);
function buildProxyConfig(serviceId, input = {}, planId) {
  const service = safeId(serviceId, "service ID").toLowerCase();
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Object.assign(new Error("Choose a valid proxy configuration."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  const resolvedPlanId = planId || input.planId;
  const config = {};
  if (resolvedPlanId) config.planId = safeId(resolvedPlanId, "plan ID");
  if (TRAFFIC_SERVICE_IDS.has(service)) {
    const traffic = Number(input.traffic ?? 1);
    if (!Number.isSafeInteger(traffic) || traffic < 1 || traffic > 1000) {
      throw Object.assign(new Error("Choose a whole-number traffic allowance from 1 to 1,000 GB."), { code: "PROXYCHEAP_INVALID_INPUT" });
    }
    config.traffic = traffic;
  } else {
    const quantity = Number(input.quantity ?? 1);
    const months = Number(input.period?.value ?? input.months ?? 1);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100 ||
        !Number.isSafeInteger(months) || months < 1 || months > 12) {
      throw Object.assign(new Error("Choose a quantity from 1 to 100 and a rental period from 1 to 12 months."), { code: "PROXYCHEAP_INVALID_INPUT" });
    }
    config.quantity = quantity;
    config.period = { unit: "months", value: months };
  }
  // Location targeting is optional and can be used by any service family
  // that exposes those options in its supplier setup response.
  const country = String(input.country || "").trim().toUpperCase();
  const region = String(input.region || "").trim();
  const city = String(input.city || "").trim();
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw Object.assign(new Error("Choose a valid two-letter proxy country."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  if ((region || city || input.ispId) && !country) {
    throw Object.assign(new Error("Choose a country before narrowing the proxy location."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  if (country) config.country = country;
  if (region) config.region = safeLocation(region, "region");
  if (city) config.city = safeLocation(city, "city");
  if (input.ispId) config.ispId = safeId(input.ispId, "ISP ID");
  return config;
}
function safeLocation(value, label) {
  const text = String(value || "").trim();
  if (!text || text.length > 100 || /[\r\n<>]/.test(text)) {
    throw Object.assign(new Error("Choose a valid proxy " + label + "."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  return text;
}

function buildMobileConfig(input = {}, planId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Object.assign(new Error("Choose a valid mobile proxy configuration."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  const traffic = Number(input.traffic);
  if (!Number.isSafeInteger(traffic) || traffic < 1 || traffic > 1000) {
    throw Object.assign(new Error("Choose a whole-number traffic allowance from 1 to 1,000 GB."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  const config = { traffic };
  const resolvedPlanId = planId || input.planId;
  if (resolvedPlanId) config.planId = safeId(resolvedPlanId, "plan ID");
  return config;
}

function quotePrice(priceResponse) {
  const amount = Number(priceResponse?.finalPrice);
  const currency = String(priceResponse?.currency || "USD").toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0 || currency !== "USD") {
    const error = new Error("Proxy-Cheap returned an invalid or unsupported price.");
    error.code = "PROXYCHEAP_INVALID_PRICE";
    throw error;
  }
  const supplierPriceCents = Math.ceil(amount * 100 - 1e-9);
  const salePriceCents = Math.ceil(supplierPriceCents * (1 + MARGIN_PERCENT / 100));
  return { supplierPriceCents, salePriceCents, supplierCurrency: "USD" };
}

function extractOrderId(value) {
  const id = String(value?.id || value?.orderId || value?.order_id || "").trim();
  return /^[A-Za-z0-9._-]{1,120}$/.test(id) ? id : null;
}

function normalizeGateway(proxy) {
  if (String(proxy?.status || "").toLowerCase() !== "active") return null;
  const connection = proxy?.connection && typeof proxy.connection === "object" ? proxy.connection : {};
  const authentication = proxy?.authentication && typeof proxy.authentication === "object" ? proxy.authentication : {};
  const host = String(connection.connectIp || connection.publicIp || connection.host || "").trim();
  const protocol = String(proxy.proxyType || "HTTP").toUpperCase();
  const port = Number(protocol === "SOCKS5" ? (connection.socks5Port || connection.port) : protocol === "HTTPS" ? (connection.httpsPort || connection.httpPort || connection.port) : (connection.httpPort || connection.port));
  const username = String(authentication.username || "").trim();
  const password = String(authentication.password || "").trim();
  if (!host || !Number.isSafeInteger(port) || port < 1 || port > 65535 || !username || !password) return null;
  return { host, port, username, password, protocol: ["HTTP", "HTTPS", "SOCKS5"].includes(protocol) ? protocol : "HTTP" };
}

function summarizeProxies(order, proxies) {
  const rows = Array.isArray(proxies) ? proxies : Array.isArray(proxies?.items) ? proxies.items : [];
  const statuses = rows.map(row => String(row?.status || "").toLowerCase()).filter(Boolean);
  const failed = statuses.some(status => ["failed", "cancelled", "canceled", "rejected", "error"].includes(status));
  const allActive = rows.length > 0 && statuses.length === rows.length && statuses.every(status => status === "active");
  const allExpired = rows.length > 0 && statuses.length === rows.length && statuses.every(status => status === "expired");
  const allExhausted = rows.length > 0 && statuses.length === rows.length && statuses.every(status => status === "exhausted");
  const fallbackStatus = String(order?.status || "pending").toLowerCase();
  const status = failed ? "failed" : allActive ? "active" : allExpired ? "expired" : allExhausted ? "exhausted" :
    statuses.some(value => ["pending", "provisioning", "created"].includes(value)) ? "pending" : fallbackStatus;
  const gateway = rows.map(normalizeGateway).find(Boolean) || null;
  return { status, order: order || {}, proxies: rows, gateway };
}

module.exports = {
  call, getServices, getSetup, getPrice, executeOrder, getOrder, getOrderProxies, getBalance,
  buildMobileConfig, buildProxyConfig, quotePrice, extractOrderId, normalizeGateway, summarizeProxies, safeId, MARGIN_PERCENT
};
