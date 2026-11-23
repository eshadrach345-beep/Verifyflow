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

function safeId(value, label = "identifier") {
  const id = String(value || "").trim();
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(id)) {
    const error = new Error("Invalid Proxy-Cheap " + label + ".");
    error.code = "PROXYCHEAP_INVALID_INPUT";
    throw error;
  }
  return id;
}

async function call(method, path, body) {
  const verb = String(method || "GET").toUpperCase();
  if (!["GET", "POST"].includes(verb)) throw Object.assign(new Error("Unsupported Proxy-Cheap method."), { code: "PROXYCHEAP_INVALID_METHOD" });
  const route = String(path || "").replace(/^\/+/, "");
  if (!route || route.includes("..") || /^https?:/i.test(route)) {
    throw Object.assign(new Error("Invalid Proxy-Cheap route."), { code: "PROXYCHEAP_INVALID_ROUTE" });
  }
  const headers = { Accept: "application/json", ...credentials() };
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
  return call("GET", "v2/order?withMetadata=true");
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
  return call("GET", "account/balance");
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

module.exports = {
  call, getServices, getSetup, getPrice, executeOrder, getOrder, getOrderProxies,
  getBalance, quotePrice, safeId, MARGIN_PERCENT
};
