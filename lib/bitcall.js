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
  if (!/^\/v1\/[a-z0-9/_%-]+$/i.test(path)) throw safeError("BITCALL_INVALID_PATH", 400);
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
    throw safeError(cause?.name === "AbortError" ? "BITCALL_TIMEOUT" : "BITCALL_NETWORK_ERROR", 502);
  } finally {
    clearTimeout(timeout);
  }
  let payload;
  try { payload = await response.json(); }
  catch { throw safeError("BITCALL_INVALID_RESPONSE", response.status); }
  if (!response.ok || payload?.error) {
    const code = String(payload?.error?.code || payload?.code || (response.status === 401 ? "INVALID_API_KEY" : "BITCALL_API_ERROR"));
    const error = safeError(code, response.status);
    const providerMessage = String(payload?.error?.message || payload?.message || (typeof payload?.error === "string" ? payload.error : "") || "").slice(0, 240);
    if (providerMessage) { error.providerMessage = providerMessage; error.message = providerMessage; }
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
    const payload = await request("GET", path, { ...options, query: { ...query, page, pageSize } });
    const data = unwrap(payload);
    const rows = Array.isArray(data) ? data :
      Array.isArray(data?.items) ? data.items :
      Array.isArray(data?.plans) ? data.plans :
      Array.isArray(data?.products) ? data.products : [];
    all.push(...rows);
    lastMeta = payload?.meta || data?.meta || null;
    const hasNext = lastMeta?.hasNext === true || Number(lastMeta?.totalPages) > page;
    if (!hasNext || rows.length === 0) break;
    page += 1;
    if (page > 100) throw safeError("BITCALL_PAGINATION_LIMIT", 502);
  } while (true);
  return { items: all, meta: lastMeta };
}

// countryCode must be passed exactly as Bitcall publishes it (for example US_1).
async function getBalance(options = {}) {
  return unwrap(await request("GET", "/v1/balance", options));
}
async function getOtpServices(countryCode, options = {}) {
  return getAllPages("/v1/otp/services", { country_code: countryCode || undefined }, options);
}
async function getOtpCountries(options = {}) {
  const result = await getAllPages("/v1/otp/countries", {}, options);
  return result.items;
}
function eurUsdRate(env = process.env) {
  const raw = String(env.VERIFYFLOW_EUR_USD_RATE || "").trim();
  const rate = Number(raw);
  if (!/^[0-9]+(?:\.[0-9]{1,6})?$/.test(raw) || !Number.isFinite(rate) || rate < 0.5 || rate > 3) {
    const error = safeError(raw ? "BITCALL_EUR_USD_RATE_INVALID" : "BITCALL_EUR_USD_RATE_MISSING", 503);
    error.message = "A valid EUR-to-USD conversion rate is required for Bitcall catalogue pricing.";
    throw error;
  }
  return rate;
}
function supplierPriceUsdCents(amount, currency, env = process.env) {
  const value = Number(amount);
  const code = String(currency || "").toUpperCase();
  if (!Number.isFinite(value) || value <= 0) throw safeError("BITCALL_PRICE_INVALID", 503);
  if (code === "USD") return Math.ceil(value * 100 - 1e-9);
  if (code === "EUR") return Math.ceil(value * eurUsdRate(env) * 100 - 1e-9);
  throw safeError("BITCALL_CURRENCY_UNSUPPORTED", 503);
}
function retailPriceCents(costUsdCents, env = process.env) {
  const percentValue = Number(env.VERIFYFLOW_SMS_MARKUP_PERCENT);
  const minimumValue = Number(env.VERIFYFLOW_SMS_MIN_MARKUP_CENTS);
  const percent = Number.isFinite(percentValue) && percentValue >= 0 && percentValue <= 5000 ? percentValue : 55;
  const minimum = Number.isSafeInteger(minimumValue) && minimumValue >= 0 ? minimumValue : 5;
  const percentage = Math.ceil(costUsdCents * (1 + percent / 100) - 1e-9);
  const normal = Math.max(percentage, costUsdCents + minimum);
  return normal < 100 ? Math.max(percentage, costUsdCents + Math.max(minimum, 70)) : normal;
}
// Minimum ₦1,000 profit per OTP or 150% profit-on-cost, whichever is greater.
function otpRetailPriceCents(costUsdCents, env = process.env) {
  if (!Number.isSafeInteger(costUsdCents) || costUsdCents <= 0) throw safeError("BITCALL_PRICE_INVALID", 503);
  const rawRate = String(env.VERIFYFLOW_USD_NGN_RATE || "").trim();
  const fxValue = Number(rawRate);
  if (!/^[0-9]+(?:\.[0-9]{1,4})?$/.test(rawRate) || !Number.isFinite(fxValue) || fxValue < 1 || fxValue > 100000) {
    throw safeError(rawRate ? "BITCALL_USD_NGN_RATE_INVALID" : "BITCALL_USD_NGN_RATE_MISSING", 503);
  }
  const usdNgnRate = fxValue;
  const minimumProfitUsdCents = Math.max(1, Math.ceil(100000 / usdNgnRate - 1e-9));
  return Math.max(Math.ceil(costUsdCents * 2.5 - 1e-9), costUsdCents + minimumProfitUsdCents);
}
function esimRetailPriceCents(costUsdCents) {
  if (!Number.isSafeInteger(costUsdCents) || costUsdCents <= 0) throw safeError("BITCALL_PRICE_INVALID", 503);
  // 80% profit on supplier cost: sale price = cost × 1.80.
  return Math.ceil(costUsdCents * 1.80 - 1e-9);
}
async function getOtpOffer(serviceId, options = {}) {
  if (!serviceId || typeof serviceId !== "string" || serviceId.length > 160) throw safeError("BITCALL_SERVICE_ID_REQUIRED", 400);
  const payload = await request("GET", "/v1/otp/services/" + encodeURIComponent(serviceId), {
    ...options, query: { page: 1, pageSize: 50 }
  });
  const data = unwrap(payload);
  const rows = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return rows.find(row => String(row?.serviceId || "") === serviceId) || null;
}
async function quoteOtpProduct(serviceId, countryCode, options = {}) {
  const offer = await getOtpOffer(serviceId, options);
  if (!offer || Number(offer.availableCount || 0) <= 0) {
    const error = safeError("BITCALL_PRODUCT_UNAVAILABLE", 409);
    error.message = "That OTP offer is no longer available. Refresh the catalogue.";
    throw error;
  }
  const amount = Number(offer.price?.amount);
  const currency = String(offer.price?.currency || "").toUpperCase();
  const publishedCountryCode = String(offer.country?.countryCode || countryCode || "");
  if (countryCode && publishedCountryCode && publishedCountryCode !== String(countryCode)) {
    const error = safeError("BITCALL_PRODUCT_UNAVAILABLE", 409);
    error.message = "That OTP offer no longer matches the selected country. Refresh the catalogue.";
    throw error;
  }
  const costUsdCents = supplierPriceUsdCents(amount, currency, options.env || process.env);
  return {
    provider: "bitcall",
    productName: String(offer.name || offer.slug || serviceId),
    supplierPriceCents: costUsdCents,
    supplierCurrency: "USD",
    salePriceCents: otpRetailPriceCents(costUsdCents, options.env || process.env),
    supplierInput: { serviceId: String(serviceId), countryCode: publishedCountryCode, maxPriceCents: costUsdCents, supplierCurrency: "USD" },
    productSnapshot: {
      service: String(offer.name || offer.slug || serviceId),
      serviceId: String(serviceId), countryCode: publishedCountryCode,
      supplierPriceAmount: amount, supplierCurrency: currency,
      supplierPriceUsdCents: costUsdCents, quotedAt: new Date().toISOString()
    }
  };
}

async function createOtpActivation(serviceId, options = {}) {
  if (!serviceId || typeof serviceId !== "string") throw safeError("BITCALL_SERVICE_ID_REQUIRED", 400);
  // This POST is chargeable. Never retry it automatically after a timeout.
  return unwrap(await request("POST", "/v1/otp/activations", { ...options, body: { serviceId } }));
}
async function getOtpActivation(activationId, options = {}) {
  if (!/^ord_[A-Za-z0-9_-]{20,128}$/.test(String(activationId || ""))) throw safeError("BITCALL_ACTIVATION_ID_INVALID", 400);
  return unwrap(await request("GET", "/v1/otp/activations/" + encodeURIComponent(activationId), options));
}
async function cancelOtpActivation(activationId, options = {}) {
  if (!/^ord_[A-Za-z0-9_-]{20,128}$/.test(String(activationId || ""))) throw safeError("BITCALL_ACTIVATION_ID_INVALID", 400);
  return unwrap(await request("POST", "/v1/otp/activations/" + encodeURIComponent(activationId) + "/cancel", options));
}
async function resendOtpActivation(activationId, options = {}) {
  if (!/^ord_[A-Za-z0-9_-]{20,128}$/.test(String(activationId || ""))) throw safeError("BITCALL_ACTIVATION_ID_INVALID", 400);
  return unwrap(await request("POST", "/v1/otp/activations/" + encodeURIComponent(activationId) + "/resend", options));
}
async function getEsimPlans(query = {}, options = {}) {
  return getAllPages("/v1/esim/plans", query, options);
}
async function getEsimCountries(options = {}) {
  const result = await getAllPages("/v1/esim/countries", {}, options);
  return result.items;
}
async function quoteEsimProduct(planId, options = {}) {
  const plans = await getEsimPlans({}, options);
  const plan = plans.items.find(item => String(item.planId) === String(planId));
  if (!plan) {
    const error = safeError("BITCALL_PRODUCT_UNAVAILABLE", 409);
    error.message = "That eSIM plan is no longer available. Refresh the catalogue.";
    throw error;
  }
  const amount = Number(plan.price?.amount);
  const currency = String(plan.price?.currency || "").toUpperCase();
  const costUsdCents = supplierPriceUsdCents(amount, currency, options.env || process.env);
  const capabilities = {
    data: plan.capabilities?.data !== false,
    voice: plan.capabilities?.voice === true,
    sms: plan.capabilities?.sms === true,
    fiveG: plan.capabilities?.fiveG === true
  };
  const planName = String(plan.name || "eSIM plan");
  const smsMatch = planName.match(/(\d+)\s*(?:sms|texts?)/i);
  const voiceMatch = planName.match(/(\d+)\s*(?:mins?|minutes?)/i);
  const smsCount = smsMatch ? Number(smsMatch[1]) : null;
  const voiceMinutes = voiceMatch ? Number(voiceMatch[1]) : null;
  return {
    provider: "bitcall",
    productName: planName,
    supplierPriceCents: costUsdCents,
    supplierCurrency: "USD",
    salePriceCents: esimRetailPriceCents(costUsdCents),
    supplierInput: { planId: String(planId), supplierCurrency: currency },
    productSnapshot: {
      planId: String(planId), name: planName,
      countries: Array.isArray(plan.countries) ? plan.countries : [],
      dataMb: plan.dataMb ?? null, unlimitedData: Boolean(plan.unlimitedData),
      validityDays: plan.validityDays ?? null, network: plan.network || null,
      capabilities, smsCount, voiceMinutes,
      region: plan.region || null, supplierPriceAmount: amount,
      supplierCurrency: currency, supplierPriceUsdCents: costUsdCents,
      quotedAt: new Date().toISOString()
    }
  };
}
async function createEsimOrder(planId, options = {}) {
  if (!/^pln_[A-Za-z0-9_-]{20,128}$/.test(String(planId || ""))) throw safeError("BITCALL_PLAN_ID_INVALID", 400);
  // This POST purchases a plan. Never retry it automatically after an ambiguous response.
  return unwrap(await request("POST", "/v1/esim/orders", { ...options, body: { planId } }));
}
async function getEsimOrder(orderId, options = {}) {
  if (!/^[A-Za-z0-9_-]{10,160}$/.test(String(orderId || ""))) throw safeError("BITCALL_ESIM_ORDER_ID_INVALID", 400);
  return unwrap(await request("GET", "/v1/esim/orders/" + encodeURIComponent(orderId), options));
}
async function getEsimProfile(iccid, options = {}) {
  if (!/^[0-9]{18,22}$/.test(String(iccid || ""))) throw safeError("BITCALL_ICCID_INVALID", 400);
  // Profile responses contain installation credentials: callers must use private, no-store responses and never log them.
  return unwrap(await request("GET", "/v1/esim/profiles/" + encodeURIComponent(iccid), options));
}
async function getHlrProducts(options = {}) {
  const result = await getAllPages("/v1/hlr/products", {}, options);
  return result.items;
}
async function quoteHlrProduct(productCode, numbers, options = {}) {
  const normalized = [...new Set((Array.isArray(numbers) ? numbers : []).map(value => String(value || "").trim()).filter(Boolean))];
  if (!normalized.length || normalized.length > 100 || normalized.some(number => !/^\+?[1-9]\d{5,14}$/.test(number))) {
    throw safeError("BITCALL_HLR_NUMBERS_INVALID", 400);
  }
  const products = await getHlrProducts(options);
  const product = products.find(item => String(item.productCode) === String(productCode) &&
    ["hlr", "mnp", "nt"].includes(String(item.category || "").toLowerCase()));
  if (!product) throw safeError("BITCALL_PRODUCT_UNAVAILABLE", 409);
  const category = String(product.category || String(productCode).split(":")[0] || "hlr").toLowerCase();
  if (!["hlr", "mnp", "nt"].includes(category)) throw safeError("BITCALL_PRODUCT_UNAVAILABLE", 409);
  const amount = Number(product.price?.amount);
  const currency = String(product.price?.currency || "").toUpperCase();
  const unitCostUsdCents = supplierPriceUsdCents(amount, currency, options.env || process.env);
  const unitRetailUsdCents = esimRetailPriceCents(unitCostUsdCents);
  const categoryLabel = category === "mnp" ? "MNP number portability" :
    category === "nt" ? "Number type lookup" : "HLR number lookup";
  return {
    provider: "bitcall",
    productName: categoryLabel,
    supplierPriceCents: unitCostUsdCents * normalized.length,
    supplierCurrency: "USD",
    salePriceCents: unitRetailUsdCents * normalized.length,
    supplierInput: {
      productCode: String(productCode), numbers: normalized,
      lookupType: category + (normalized.length === 1 ? "-single" : "-batch")
    },
    productSnapshot: {
      productType: "hlr_lookup", lookupCategory: category,
      productCode: String(productCode), quantity: normalized.length,
      supplierUnitPriceAmount: amount, supplierCurrency: currency,
      supplierUnitPriceUsdCents: unitCostUsdCents,
      quotedAt: new Date().toISOString()
    }
  };
}
async function getHlrLookup(lookupId, options = {}) {
  if (!/^[A-Za-z0-9_-]{10,160}$/.test(String(lookupId || ""))) throw safeError("BITCALL_HLR_LOOKUP_ID_INVALID", 400);
  return unwrap(await request("GET", "/v1/hlr/lookups/" + encodeURIComponent(lookupId), options));
}
async function getHlrResults(lookupId, options = {}) {
  if (!/^[A-Za-z0-9_-]{10,160}$/.test(String(lookupId || ""))) throw safeError("BITCALL_HLR_LOOKUP_ID_INVALID", 400);
  return getAllPages("/v1/hlr/lookups/" + encodeURIComponent(lookupId) + "/results", {}, options);
}
async function submitHlrLookup(body, options = {}) {
  if (!body || typeof body !== "object") throw safeError("BITCALL_HLR_BODY_INVALID", 400);
  // Single-number lookups are billed and not deduplicated. The caller must reconcile before retrying.
  return unwrap(await request("POST", "/v1/hlr/lookups", { ...options, body }));
}

module.exports = {
  request, getBalance, getOtpServices, getOtpCountries, getOtpOffer, eurUsdRate, supplierPriceUsdCents, retailPriceCents, otpRetailPriceCents, esimRetailPriceCents, quoteOtpProduct, createOtpActivation, getOtpActivation,
  cancelOtpActivation, resendOtpActivation, getEsimPlans, getEsimCountries,
  quoteEsimProduct, createEsimOrder, getEsimOrder, getEsimProfile, getHlrProducts, quoteHlrProduct, getHlrLookup, getHlrResults, submitHlrLookup
};
