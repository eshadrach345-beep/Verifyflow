"use strict";

const BASE_URL = "https://api.proxy-cheap.com/";
const rawMargin = Number(process.env.PROXYCHEAP_MARGIN_PERCENT || 65);
const MARGIN_PERCENT = Number.isFinite(rawMargin) && rawMargin >= 0 && rawMargin <= 500 ? rawMargin : 65;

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

function apiKeyOnly() {\n  const key = String(process.env.PROXYCHEAP_API_KEY || "").trim();\n  if (!key) { const error = new Error("Proxy-Cheap API key is required."); error.code = "PROXYCHEAP_NOT_CONFIGURED"; throw error; }\n  return { "X-Api-Key": key };\n}\n\nfunction safeId(value, label = "identifier") {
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
  const route = String(path || "").replace(/^\\/+/, "");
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
    throw error;
  }
  return data;
}

function getServices() {
  return call("GET", "v2/order");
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

function buildMobileConfig(input = {}, planId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Object.assign(new Error("Choose a valid mobile proxy configuration."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  const traffic = Number(input.traffic);
  if (!Number.isFinite(traffic) || traffic <= 0 || traffic > 1000) {
    throw Object.assign(new Error("Choose a traffic allowance greater than 0 GB and no more than 1,000 GB."), { code: "PROXYCHEAP_INVALID_INPUT" });
  }
  const config = { traffic: Math.round(traffic * 1000) / 1000 };
  const resolvedPlanId = planId || input.planId;\n  if (resolvedPlanId) config.planId = safeId(resolvedPlanId, "plan ID");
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
  const connection = proxy?.connection && typeof proxy.connection === "object" ? proxy.connection : {};
  const authentication = proxy?.authentication && typeof proxy.authentication === "object" ? proxy.authentication : {};
  const host = String(connection.connectIp || connection.publicIp || connection.host || "").trim();
  const protocol = String(proxy.proxyType || "HTTP").toUpperCase();\n  const port = Number(protocol === "SOCKS5" ? (connection.socks5Port || connection.port) : protocol === "HTTPS" ? (connection.httpsPort || connection.httpPort || connection.port) : (connection.httpPort || connection.port));
  const username = String(authentication.username || "").trim();
  const password = String(authentication.password || "").trim();
  if (!host || !Number.isSafeInteger(port) || port < 1 || port > 65535 || !username || !password) return null;
  const protocol = String(proxy.proxyType || "HTTP").toUpperCase();
  return { host, port, username, password, protocol: ["HTTP", "HTTPS", "SOCKS5"].includes(protocol) ? protocol : "HTTP" };
}

function summarizeProxies(order, proxies) {
  const rows = Array.isArray(proxies) ? proxies : Array.isArray(proxies?.items) ? proxies.items : [];
  const statuses = rows.map(row => String(row?.status || "").toLowerCase()).filter(Boolean);
  const failed = statuses.some(status => ["failed", "cancelled", "canceled", "rejected", "error"].includes(status));
  const active = rows.length > 0 && rows.every(row => ["active", "expired", "exhausted"].includes(String(row?.status || "").toLowerCase()));
  const status = failed ? "failed" : active ? "active" : String(order?.status || "pending").toLowerCase();
  const first = rows[0] || null;
  return {
    status,
    order: order || {},
    proxies: rows,
    gateway: first ? normalizeGateway(first) : null
  };
}

module.exports = {
  call, getServices, getSetup, getPrice, executeOrder, getOrder, getOrderProxies, getBalance,
  buildMobileConfig, quotePrice, extractOrderId, normalizeGateway, summarizeProxies, safeId, MARGIN_PERCENT
};
