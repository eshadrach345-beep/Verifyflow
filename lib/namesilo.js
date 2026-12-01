"use strict";

const BASE = "https://www.namesilo.com/api/";
const PRICE_CACHE_TTL_MS = 60 * 60 * 1000;
const PRICE_ERROR_CACHE_TTL_MS = 60 * 1000;
let priceCache = null;
let priceCacheUntil = 0;
let priceCacheUpdatedAt = null;
let priceCacheStale = false;
let priceRequest = null;

function apiKey() {
  return String(process.env.NAMESILO_API_KEY || "").trim();
}
function configured() { return Boolean(apiKey()); }

async function call(operation, params = {}) {
  const key = apiKey();
  if (!key) {
    const error = new Error("NameSilo is not configured.");
    error.code = "NAMESILO_NOT_CONFIGURED";
    throw error;
  }
  const url = new URL(operation, BASE);
  url.searchParams.set("version", "1");
  url.searchParams.set("type", "json");
  url.searchParams.set("key", key);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(name, String(value));
    }
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.reply) {
      const httpStatus = Number(response.status) || 0;
      const serverFailure = httpStatus >= 500;
      const error = new Error("NameSilo returned an invalid response.");
      error.code = serverFailure ? "NAMESILO_HTTP_" + httpStatus : "NAMESILO_BAD_RESPONSE";
      error.status = serverFailure ? 502 : 422;
      error.httpStatus = httpStatus;
      error.responseReceived = true;
      error.outcomeUnknown = serverFailure || response.ok;
      throw error;
    }
    const reply = payload.reply;
    const code = Number(reply.code);
    if (code !== 300 && code !== 301 && code !== 302) {
      const error = new Error(String(reply.detail || reply.message || "NameSilo request failed."));
      const providerCode = Number.isFinite(code) ? String(code) : "API_ERROR";
      const serverFailure = Number.isFinite(code) && code >= 500 || response.status >= 500;
      error.code = "NAMESILO_" + providerCode;
      error.status = serverFailure ? 502 : 422;
      error.providerCode = Number.isFinite(code) ? code : null;
      error.httpStatus = Number(response.status) || 0;
      error.responseReceived = true;
      error.outcomeUnknown = serverFailure;
      throw error;
    }
    return reply;
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("NameSilo request timed out.");
      timeoutError.code = "NAMESILO_TIMEOUT";
      throw timeoutError;
    }
    if (!error.code) error.code = "NAMESILO_NETWORK_ERROR";
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function isOutcomeUnknown(error) {
  const code = String(error?.code || "");
  const providerCode = Number(error?.providerCode);
  const codeMatch = code.match(/^NAMESILO_(?:HTTP_)?([0-9]{3})$/);
  const numericCode = Number(codeMatch?.[1]);
  return error?.outcomeUnknown === true ||
    ["NAMESILO_TIMEOUT", "NAMESILO_BAD_RESPONSE", "NAMESILO_NETWORK_ERROR"].includes(code) ||
    Number(error?.httpStatus || 0) >= 500 ||
    (Number.isFinite(providerCode) && providerCode >= 500) ||
    (Number.isFinite(numericCode) && numericCode >= 500);
}

function normalizePrices(reply) {
  const source = reply?.prices || reply?.price || reply;
  const rows = [];
  if (Array.isArray(source)) {
    for (const item of source) rows.push(item);
  } else if (source && typeof source === "object") {
    for (const [tld, value] of Object.entries(source)) {
      if (value && typeof value === "object") rows.push({ tld, ...value });
    }
  }
  return rows.map(row => {
    const tld = String(row.tld || row.extension || row.domain_extension || "").replace(/^\./, "").toLowerCase();
    const registration = Number(row.registration ?? row.register ?? row.registration_price);
    const renewal = Number(row.renew ?? row.renewal ?? row.renewal_price);
    const transfer = Number(row.transfer ?? row.transfer_price);
    if (!/^(?:[a-z0-9-]{1,63}\.)*[a-z0-9-]{2,63}$/.test(tld) || !Number.isFinite(registration) || registration <= 0) return null;
    return {
      tld: "." + tld,
      registrationUsd: registration,
      renewalUsd: Number.isFinite(renewal) && renewal > 0 ? renewal : null,
      transferUsd: Number.isFinite(transfer) && transfer > 0 ? transfer : null
    };
  }).filter(Boolean).sort((a, b) => a.tld.localeCompare(b.tld));
}

async function getPrices(options = {}) {
  const forceRefresh = options && options.forceRefresh === true;
  if (!forceRefresh && priceCache && Date.now() < priceCacheUntil) return priceCache;
  if (!forceRefresh && priceRequest) return priceRequest;
  priceRequest = call("getPrices").then(reply => {
    const rows = normalizePrices(reply);
    if (!rows.length) {
      const error = new Error("NameSilo returned an empty domain price catalogue.");
      error.code = "NAMESILO_EMPTY_PRICE_CATALOGUE";
      throw error;
    }
    priceCache = rows;
    priceCacheUntil = Date.now() + PRICE_CACHE_TTL_MS;
    priceCacheUpdatedAt = new Date();
    priceCacheStale = false;
    return priceCache;
  }).catch(error => {
    // Price display may use a previously verified snapshot while NameSilo is
    // unavailable. Domain purchase endpoints still re-check the live price.
    if (priceCache && priceCache.length) {
      priceCacheStale = true;
      priceCacheUntil = Date.now() + PRICE_ERROR_CACHE_TTL_MS;
      return priceCache;
    }
    throw error;
  }).finally(() => { priceRequest = null; });
  return priceRequest;
}

function getPriceCacheInfo() {
  return {
    updatedAt: priceCacheUpdatedAt ? priceCacheUpdatedAt.toISOString() : null,
    stale: priceCacheStale,
    count: priceCache ? priceCache.length : 0
  };
}
async function checkAvailability(domain) {
  return call("checkRegisterAvailability", { domains: domain });
}
async function checkTransferAvailability(domain) {
  return call("checkTransferAvailability", { domains: domain });
}
async function transferDomain({ domain, authCode }) {
  const code = String(authCode || "").trim();
  if (!code || code.length > 256 || /[\\r\\n]/.test(code)) {
    const error = new Error("A valid domain transfer authorization code is required.");
    error.code = "NAMESILO_INVALID_TRANSFER_CODE";
    error.status = 400;
    throw error;
  }
  const encodedAuth = "base64:" + Buffer.from(code, "utf8").toString("base64");
  return call("transferDomain", { domain, auth: encodedAuth, private: 1, auto_renew: 0 });
}
async function checkTransferStatus(domain) {
  return call("checkTransferStatus", { domain });
}
async function getDomainInfo(domain) {
  return call("getDomainInfo", { domain });
}
async function renewDomain({ domain, years }) {
  const term = Number(years);
  if (!Number.isInteger(term) || term < 1 || term > 10) {
    const error = new Error("Choose a renewal term from 1 to 10 years.");
    error.code = "NAMESILO_INVALID_RENEWAL_TERM";
    error.status = 400;
    throw error;
  }
  return call("renewDomain", { domain, years: term });
}

async function registerDomain({ domain, years, contact }) {
  return call("registerDomain", {
    domain, years,
    private: 1,
    auto_renew: 0,
    fn: contact.firstName,
    ln: contact.lastName,
    ad: contact.address,
    cy: contact.city,
    st: contact.state,
    zp: contact.postalCode,
    ct: contact.country,
    em: contact.email,
    ph: contact.phone
  });
}

async function listDnsRecords(domain) {
  return call("dnsListRecords", { domain });
}

async function addDnsRecord({ domain, type, host, value, priority, ttl }) {
  return call("dnsAddRecord", {
    domain,
    rrtype: String(type || "").toUpperCase(),
    rrhost: host,
    rrvalue: value,
    rrdistance: priority,
    rrttl: ttl
  });
}

async function deleteDnsRecord({ domain, recordId }) {
  if (!/^[A-Za-z0-9]{6,64}$/.test(String(recordId || ""))) {
    throw Object.assign(new Error("Invalid DNS record id."), { code: "NAMESILO_DNS_RECORD_INVALID" });
  }
  return call("dnsDeleteRecord", { domain, rrid: recordId });
}

module.exports = { configured, call, isOutcomeUnknown, getPrices, getPriceCacheInfo, checkAvailability, checkTransferAvailability, transferDomain, checkTransferStatus, getDomainInfo, renewDomain, registerDomain, listDnsRecords, addDnsRecord, deleteDnsRecord };
