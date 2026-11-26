"use strict";

const { createHmac, randomUUID } = require("node:crypto");

function config() {
  const mode = String(process.env.DYNADOT_MODE || "production").trim().toLowerCase();
  if (!["production", "sandbox"].includes(mode)) {
    const error = new Error("DYNADOT_MODE must be production or sandbox.");
    error.code = "DYNADOT_INVALID_MODE";
    throw error;
  }
  const sandbox = mode === "sandbox";
  const apiKey = String(process.env[sandbox ? "DYNADOT_SANDBOX_API_KEY" : "DYNADOT_API_KEY"] || "").trim();
  const apiSecret = String(process.env[sandbox ? "DYNADOT_SANDBOX_API_SECRET" : "DYNADOT_API_SECRET"] || "").trim();
  // Dynadot publishes fixed REST API hosts. Do not accept an environment
  // override here: a URL with the correct hostname but an extra path prefix
  // silently changes every signed endpoint path and can cause auth failures.
  const baseUrl = sandbox ? "https://api-sandbox.dynadot.com" : "https://api.dynadot.com";
  return { apiKey, apiSecret, baseUrl, mode };
}
function configured() {
  const { apiKey, apiSecret } = config();
  return Boolean(apiKey && apiSecret);
}
function signature(apiKey, secret, pathAndQuery, requestId, body) {
  const stringToSign = [apiKey, pathAndQuery, requestId || "", body || ""].join("\n");
  return createHmac("sha256", secret).update(stringToSign, "utf8").digest("base64");
}
function safePath(path) {
  if (typeof path !== "string" || !path.startsWith("/restful/v2/") || path.includes("..")) {
    const error = new Error("Invalid Dynadot API path.");
    error.code = "DYNADOT_INVALID_PATH";
    throw error;
  }
  return path;
}
async function request(method, path, body) {
  const { apiKey, apiSecret, baseUrl } = config();
  if (!apiKey || !apiSecret) {
    const error = new Error("Dynadot API is not configured.");
    error.code = "DYNADOT_NOT_CONFIGURED";
    throw error;
  }
  const url = new URL(baseUrl + safePath(path));
  const requestId = randomUUID();
  const serializedBody = body === undefined ? "" : JSON.stringify(body);
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: "Bearer " + apiKey,
    "X-Request-ID": requestId
  };
  headers["X-Signature"] = signature(apiKey, apiSecret, url.pathname + url.search, requestId, serializedBody);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: String(method || "GET").toUpperCase(),
      headers,
      ...(serializedBody ? { body: serializedBody } : {}),
      signal: controller.signal
    });
    const rawBody = await response.text();
    let payload = null;
    try {
      payload = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      payload = null;
    }
    if (!response.ok || !payload || (payload.code != null && Number(payload.code) >= 400)) {
      const error = new Error(String(payload?.message || "Dynadot API request failed."));
      error.code = "DYNADOT_HTTP_" + response.status;
      error.status = response.status;
      // Keep a bounded copy for restricted server-side diagnostics only.
      // Never return this provider response body to public API callers.
      error.rawBody = String(rawBody || "").slice(0, 1000);
      error.providerCode = Number.isFinite(Number(payload?.code)) ? Number(payload.code) : null;
      error.definite = [400, 401, 402, 403, 404, 422, 429].includes(response.status) ||
        [400, 401, 402, 403, 404, 422, 429].includes(error.providerCode);
      throw error;
    }
    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("Dynadot API request timed out.");
      timeoutError.code = "DYNADOT_TIMEOUT";
      throw timeoutError;
    }
    if (!error.code) error.code = "DYNADOT_NETWORK_ERROR";
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
function domainPath(domain, action) {
  const value = String(domain || "").trim().toLowerCase();
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) {
    const error = new Error("Enter a valid fully qualified domain name.");
    error.code = "DYNADOT_INVALID_DOMAIN";
    throw error;
  }
  return "/restful/v2/domains/" + encodeURIComponent(value) + (action ? "/" + action : "");
}
function getAccountInfo() {
  return request("GET", "/restful/v2/accounts/info");
}
function searchDomain(domain, options = {}) {
  const query = new URLSearchParams();
  if (options.showPrice === true) query.set("show_price", "true");
  if (options.currency) query.set("currency", String(options.currency).toLowerCase());
  return request("GET", domainPath(domain, "search") + (query.size ? "?" + query.toString() : ""));
}
function registerDomain(domain, details) {
  return request("POST", domainPath(domain, "register"), details || {});
}
function transferDomain(domain, details) {
  return request("POST", domainPath(domain, "transfer_in"), details || {});
}
function renewDomain(domain, details) {
  return request("POST", domainPath(domain, "renew"), details || {});
}
function getDomain(domain) {
  return request("GET", domainPath(domain));
}
function getOrder(orderId) {
  const id = String(orderId || "").trim();
  if (!/^\d{1,30}$/.test(id)) {
    const error = new Error("Invalid Dynadot order ID.");
    error.code = "DYNADOT_INVALID_ORDER_ID";
    throw error;
  }
  return request("GET", "/restful/v2/orders/" + encodeURIComponent(id));
}
function getTransferStatus(domain, transferType = "transfer_in") {
  if (!["transfer_in", "transfer_away"].includes(transferType)) {
    const error = new Error("Invalid Dynadot transfer type.");
    error.code = "DYNADOT_INVALID_TRANSFER_TYPE";
    throw error;
  }
  const query = new URLSearchParams({ transfer_type: transferType });
  return request("GET", domainPath(domain, "transfer_status") + "?" + query.toString());
}
function getDomainRecords(domain) {
  return request("GET", domainPath(domain, "records"));
}
function addDomainRecords(domain, records) {
  if (!records || typeof records !== "object" ||
      (!Array.isArray(records.dns_main_list) && !Array.isArray(records.dns_sub_list)) ||
      (!records.dns_main_list?.length && !records.dns_sub_list?.length)) {
    const error = new Error("At least one valid DNS record is required.");
    error.code = "DYNADOT_DNS_RECORDS_INVALID";
    throw error;
  }
  return request("POST", domainPath(domain, "records"), {
    dns_main_list: Array.isArray(records.dns_main_list) ? records.dns_main_list : [],
    dns_sub_list: Array.isArray(records.dns_sub_list) ? records.dns_sub_list : [],
    ttl: Number.isSafeInteger(Number(records.ttl)) && Number(records.ttl) > 0 ? Number(records.ttl) : 3600,
    add_dns_to_current_setting: records.add_dns_to_current_setting === true
  });
}
function getTldPrices(options = {}) {
  const query = new URLSearchParams();
  query.set("currency", String(options.currency || "usd").toLowerCase());
  query.set("page", String(Math.max(0, Number(options.page) || 0)));
  query.set("page_size", String(Math.min(100, Math.max(1, Number(options.pageSize) || 100))));
  if (options.showMultiYear === true) query.set("show_multi_year_price", "true");
  if (options.tlds) {
    const tlds = Array.isArray(options.tlds) ? options.tlds.join(",") : String(options.tlds);
    if (tlds) query.set("tlds", tlds);
  }
  return request("GET", "/restful/v2/domains/get_tld_price?" + query.toString());
}

module.exports = {
  configured, request, signature, getAccountInfo, searchDomain, registerDomain, transferDomain, renewDomain, getDomain, getOrder, getTransferStatus, getTldPrices, getDomainRecords, addDomainRecords
};
