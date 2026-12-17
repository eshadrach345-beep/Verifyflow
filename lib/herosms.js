"use strict";

// HeroSMS one-time SMS numbers (WhatsApp by default) through its SMS-Activate
// compatible handler API. Prices are USD. An activation that gets no code is
// cancelled by HeroSMS after 20 minutes and its cost returned to the HeroSMS
// balance, so a VerifyFlow order only completes once a code exists.
const { otpRetailPriceCents } = require("./otp-pricing");

const BASE_URL = "https://hero-sms.com/stubs/handler_api.php";

function fail(code, message, status, extra = {}) {
  const error = new Error(message || "HeroSMS request failed.");
  error.code = code;
  if (status) error.status = status;
  return Object.assign(error, extra);
}

function apiKey() {
  const key = String(process.env.HEROSMS_API_KEY || "").trim();
  if (!key) throw fail("HEROSMS_API_KEY_MISSING", "HeroSMS API credentials are not configured.", 503);
  return key;
}

function activationRef(value) {
  const s = String(value || "").trim();
  if (!/^[0-9]{1,24}$/.test(s)) throw fail("HEROSMS_ORDER_ID_INVALID", "The HeroSMS order reference is invalid.", 400);
  return s;
}

function serviceCode(value) {
  const s = String(value || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(s)) throw fail("HEROSMS_SERVICE_INVALID", "The selected HeroSMS service is invalid.", 400);
  return s;
}

// Services sold through HeroSMS. Default: WhatsApp only ("wa").
function enabledServices() {
  const list = String(process.env.HEROSMS_OTP_SERVICES || "wa").split(",")
    .map(item => item.trim().toLowerCase()).filter(item => /^[a-z0-9_-]{1,32}$/.test(item));
  return list.length ? list : ["wa"];
}

const SERVICE_NAMES = { wa: "WhatsApp", tg: "Telegram", go: "Gmail", ig: "Instagram", fb: "Facebook", lf: "TikTok" };
function serviceName(code) { return SERVICE_NAMES[code] || code.toUpperCase(); }

// Plain-text answers that mean "nothing was bought".
const REFUSALS = {
  NO_NUMBERS: ["HEROSMS_NO_NUMBERS", "No numbers are available for this service right now.", 409],
  NO_BALANCE: ["SUPPLIER_INSUFFICIENT_BALANCE", "HeroSMS has insufficient balance for this activation.", 402],
  WRONG_MAX_PRICE: ["HEROSMS_PRICE_CHANGED", "HeroSMS's price is above the approved price.", 409],
  BAD_SERVICE: ["HEROSMS_PRODUCT_UNAVAILABLE", "That HeroSMS service is not available.", 409],
  WRONG_SERVICE: ["HEROSMS_PRODUCT_UNAVAILABLE", "That HeroSMS service is not available.", 409],
  BAD_COUNTRY: ["HEROSMS_PRODUCT_UNAVAILABLE", "That HeroSMS country is not available.", 409],
  WRONG_COUNTRY: ["HEROSMS_PRODUCT_UNAVAILABLE", "That HeroSMS country is not available.", 409],
  CHANNELS_LIMIT: ["HEROSMS_NO_NUMBERS", "HeroSMS has no free numbers for this account right now.", 409],
  ACCOUNT_INACTIVE: ["HEROSMS_ACCOUNT_RESTRICTED", "HeroSMS refused the purchase for this account.", 409],
  BANNED: ["HEROSMS_ACCOUNT_RESTRICTED", "HeroSMS refused the purchase for this account.", 409]
};

async function request(action, params = {}, options = {}) {
  const url = new URL(BASE_URL);
  url.searchParams.set("api_key", apiKey());
  url.searchParams.set("action", action);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(name, String(value));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(options.timeoutMs) || 15000);
  let response;
  try {
    response = await fetch(url, { method: "GET", headers: { Accept: "application/json, text/plain" }, signal: controller.signal });
  } catch (error) {
    const aborted = error?.name === "AbortError";
    throw fail(aborted ? "HEROSMS_TIMEOUT" : "HEROSMS_NETWORK_ERROR",
      aborted ? "HeroSMS did not respond before the request timed out." : "HeroSMS connection failed.");
  } finally {
    clearTimeout(timer);
  }
  const raw = (await response.text()).trim();
  if (!response.ok) throw fail("HEROSMS_HTTP_" + response.status, "HeroSMS returned HTTP " + response.status + ".", response.status);
  let data;
  try { data = JSON.parse(raw); } catch { data = raw; }
  if (typeof data === "string") {
    const head = data.split(":")[0].toUpperCase();
    if (head === "BAD_KEY" || head === "NO_KEY") throw fail("HEROSMS_BAD_KEY", "HeroSMS rejected the API key.", 401);
    if (head === "ERROR_SQL") throw fail("HEROSMS_HTTP_500", "HeroSMS had an internal error.", 502);
    if (REFUSALS[head]) {
      const [code, message, status] = REFUSALS[head];
      throw fail(code, message, status, { noPurchase: true });
    }
  } else if (data && typeof data === "object" && (data.status === "error" || data.title)) {
    const head = String(data.message || data.error || data.title || "").toUpperCase().replace(/[^A-Z_]/g, "");
    if (REFUSALS[head]) {
      const [code, message, status] = REFUSALS[head];
      throw fail(code, message, status, { noPurchase: true });
    }
    throw fail("HEROSMS_PROVIDER_ERROR", "HeroSMS rejected the request.", 502);
  }
  return data;
}

async function getBalanceCents() {
  const data = await request("getBalance", {}, { timeoutMs: 10000 });
  const match = typeof data === "string" && data.match(/^ACCESS_BALANCE:([0-9.]+)/);
  if (!match) throw fail("HEROSMS_RESPONSE_UNCLEAR", "HeroSMS did not return a readable balance.", 502);
  return Math.floor(Number(match[1]) * 100 + 1e-7);
}

function isoFromName(name) {
  const normalized = String(name || "").toLowerCase().replace(/[^a-z]/g, "");
  const aliases = {
    usa: "us", unitedstates: "us", usavirtual: "", unitedkingdom: "gb", england: "gb", uk: "gb",
    russia: "ru", southkorea: "kr", vietnam: "vn", ivorycoast: "ci", cotedivoire: "ci",
    drcongo: "cd", congo: "cg", laos: "la", moldova: "md", tanzania: "tz", bolivia: "bo",
    venezuela: "ve", iran: "ir", syria: "sy", taiwan: "tw", czech: "cz", czechia: "cz",
    macedonia: "mk", northmacedonia: "mk", bosniaandherzegovina: "ba", hongkong: "hk"
  };
  if (normalized in aliases) return aliases[normalized];
  if (typeof Intl.DisplayNames !== "function") return "";
  const display = new Intl.DisplayNames(["en"], { type: "region" });
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      let label;
      try { label = display.of(code); } catch { continue; }
      if (label && label !== code && label.toLowerCase().replace(/[^a-z]/g, "") === normalized) return code.toLowerCase();
    }
  }
  return "";
}

// [{ id, name, iso }] for countries HeroSMS shows.
async function getCountries(options = {}) {
  const data = await request("getCountries", {}, options);
  const rows = Array.isArray(data) ? data : Object.values(data && typeof data === "object" ? data : {});
  return rows.map(row => ({
    id: Number(row?.id),
    name: String(row?.eng || row?.name || ""),
    iso: isoFromName(row?.eng || row?.name || ""),
    visible: row?.visible !== 0 && row?.visible !== false
  })).filter(row => Number.isSafeInteger(row.id) && row.id >= 0 && row.visible && row.iso);
}

async function countryIdForIso(iso, options = {}) {
  const code = String(iso || "").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(code)) return null;
  const countries = await getCountries(options);
  return countries.find(row => row.iso === code)?.id ?? null;
}

// One offer per enabled service for a HeroSMS country: { product, name, supplierPriceCents, availableCount }.
async function getOtpOffers(countryId, options = {}) {
  if (!Number.isSafeInteger(Number(countryId)) || Number(countryId) < 0) return [];
  const data = await request("getPrices", { country: Number(countryId) }, options);
  const byCountry = data && typeof data === "object" ? (data[String(countryId)] || {}) : {};
  return enabledServices().map(code => {
    const row = byCountry[code];
    const cost = Number(row?.cost ?? row?.price);
    const count = Number(row?.count ?? 0);
    if (!Number.isFinite(cost) || cost <= 0) return null;
    return {
      product: code, name: serviceName(code),
      supplierPriceCents: Math.ceil(cost * 100 - 1e-7),
      availableCount: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
    };
  }).filter(Boolean);
}

async function quoteOtpProduct(product, isoCountry, countryId) {
  const code = serviceCode(product);
  const iso = String(isoCountry || "").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(iso) || !Number.isSafeInteger(Number(countryId))) throw fail("HEROSMS_COUNTRY_INVALID", "The selected country is invalid.", 400);
  const offer = (await getOtpOffers(Number(countryId))).find(row => row.product === code);
  if (!offer || offer.availableCount <= 0) {
    throw fail("HEROSMS_PRODUCT_UNAVAILABLE", "That number is sold out right now. Refresh the catalogue or choose another country.", 409);
  }
  return {
    provider: "herosms", productName: offer.name,
    supplierPriceCents: offer.supplierPriceCents, supplierCurrency: "USD",
    salePriceCents: otpRetailPriceCents(offer.supplierPriceCents),
    supplierInput: { service: code, countryId: Number(countryId), countryCode: iso, maxPriceCents: offer.supplierPriceCents },
    productSnapshot: {
      supplier: "herosms", service: offer.name, product: code, countryId: Number(countryId), countryCode: iso,
      supplierPriceCents: offer.supplierPriceCents, availableCount: offer.availableCount, quotedAt: new Date().toISOString()
    }
  };
}

// Buys one number. maxPriceCents is the supplier price the customer paid against; HeroSMS
// refuses (WRONG_MAX_PRICE) rather than charge more, and a dearer answer is cancelled at once.
async function createOtpActivation(service, countryId, maxPriceCents) {
  const code = serviceCode(service);
  const cap = Number(maxPriceCents);
  if (!Number.isSafeInteger(cap) || cap <= 0) throw fail("HEROSMS_PRICE_CAP_INVALID", "The approved supplier price is invalid.", 400);
  if (!Number.isSafeInteger(Number(countryId)) || Number(countryId) < 0) throw fail("HEROSMS_COUNTRY_INVALID", "The selected country is invalid.", 400);
  const data = await request("getNumberV2", { service: code, country: Number(countryId), maxPrice: (cap / 100).toFixed(2) }, { timeoutMs: 25000 });
  if (!data || typeof data !== "object") throw fail("SUPPLIER_RESPONSE_UNCLEAR", "HeroSMS did not return a readable activation.", 502);
  const activationId = String(data.activationId ?? data.id ?? "");
  const rawPhone = String(data.phoneNumber ?? data.phone ?? "").replace(/[^0-9]/g, "");
  const cost = Number(data.activationCost ?? data.cost ?? data.price);
  if (!/^[0-9]{1,24}$/.test(activationId) || !/^[0-9]{6,20}$/.test(rawPhone)) {
    throw fail("SUPPLIER_RESPONSE_UNCLEAR", "HeroSMS did not return a valid activation reference.", 502);
  }
  const chargedPriceCents = Number.isFinite(cost) && cost > 0 ? Math.ceil(cost * 100 - 1e-7) : null;
  if (chargedPriceCents != null && chargedPriceCents > cap) {
    try { await setStatus(activationId, 8); }
    catch { /* could not cancel: deliver the number rather than waste it */
      return activationResult(activationId, rawPhone, chargedPriceCents, data);
    }
    throw fail("HEROSMS_PRICE_CHANGED", "The only available number costs more than this order allows.", 409, { noPurchase: true });
  }
  return activationResult(activationId, rawPhone, chargedPriceCents, data);
}

function activationResult(activationId, rawPhone, chargedPriceCents, data) {
  return {
    supplierOrderId: activationId,
    status: "waiting_code",
    chargedPriceCents,
    supplierData: {
      activationId, phoneNumber: "+" + rawPhone, status: "waiting_code",
      activationEndTime: data.activationEndTime || null, countryCode: data.countryCode ?? null
    }
  };
}

// { status: waiting_code | code_received | cancelled, code? }
async function getOtpActivation(id) {
  const ref = activationRef(id);
  const data = await request("getStatus", { id: ref });
  const text = typeof data === "string" ? data : "";
  if (/^STATUS_OK:/.test(text) || /^STATUS_WAIT_RETRY:/.test(text)) {
    const code = text.slice(text.indexOf(":") + 1).trim().slice(0, 200);
    return code ? { activationId: ref, status: "code_received", code } : { activationId: ref, status: "waiting_code" };
  }
  if (/^STATUS_CANCEL/.test(text)) return { activationId: ref, status: "cancelled" };
  if (/^STATUS_WAIT_(CODE|RESEND)/.test(text)) return { activationId: ref, status: "waiting_code" };
  if (/^NO_ACTIVATION|^WRONG_ACTIVATION_ID/.test(text)) return { activationId: ref, status: "cancelled" };
  throw fail("HEROSMS_RESPONSE_UNCLEAR", "HeroSMS returned an unreadable status.", 502);
}

async function setStatus(id, status) {
  const data = await request("setStatus", { id: activationRef(id), status: Number(status) });
  const text = typeof data === "string" ? data : "";
  if (/^ACCESS_/.test(text)) return text;
  if (/^EARLY_CANCEL_DENIED/.test(text)) throw fail("HEROSMS_EARLY_CANCEL_DENIED", "HeroSMS allows cancelling only after 2 minutes.", 409);
  throw fail("HEROSMS_SET_STATUS_REFUSED", "HeroSMS refused the status change.", 409);
}

async function finishOtpActivation(id) { return setStatus(id, 6); }
async function cancelOtpActivation(id) { return setStatus(id, 8); }

function isUncertainError(error = {}) {
  const code = String(error?.code || "");
  return code === "HEROSMS_TIMEOUT" || code === "HEROSMS_NETWORK_ERROR" || /^HEROSMS_HTTP_5/.test(code) || Number(error?.status || 0) >= 500;
}

module.exports = {
  request, getBalanceCents, getCountries, countryIdForIso, getOtpOffers, quoteOtpProduct,
  createOtpActivation, getOtpActivation, finishOtpActivation, cancelOtpActivation,
  isUncertainError, isoFromName, enabledServices, serviceName
};
