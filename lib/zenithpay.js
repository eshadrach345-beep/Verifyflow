"use strict";
// ZenithPay "Pay With Transfer" (PWT) for Naira wallet top-ups: every deposit gets its own transfer
// account on ZenithPay's checkout page, and no customer BVN is needed.
// Docs: https://zenithpay.ng/docs and https://zenithpay.ng/integration-downloads/ZenithPay-PWT-DVA-Integration-Guide.html
//
// Needs ZENITHPAY_API_TOKEN (the Developer API token, including its "123|" prefix). ZenithPay also signs
// its webhooks with this same token, so there is no separate webhook secret.
// Optional: ZENITHPAY_FEE_BEARER = "merchant" (default) or "customer".
const { createHmac, timingSafeEqual } = require("node:crypto");

const API_BASE = "https://zenithpay.ng";
const SIGNATURE_WINDOW_SECONDS = 300;

function zenithpayConfigured(env = process.env) {
  return String(env.ZENITHPAY_API_TOKEN || "").trim().length >= 10;
}

function getZenithpayToken(env = process.env) {
  const token = String(env.ZENITHPAY_API_TOKEN || "").trim();
  if (token.length < 10) {
    const error = new Error("ZenithPay payment credentials are not configured.");
    error.code = "ZENITHPAY_CONFIG_MISSING";
    throw error;
  }
  return token;
}

function feeBearer(env = process.env) {
  return String(env.ZENITHPAY_FEE_BEARER || "").trim().toLowerCase() === "customer" ? "customer" : "merchant";
}

async function zenithpayRequest(path, body, options = {}) {
  const token = getZenithpayToken(options.env);
  const headers = { Authorization: "Bearer " + token, Accept: "application/json", "Content-Type": "application/json" };
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  let response;
  try {
    response = await fetch(API_BASE + path, { method: "POST", headers, body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(20000) });
  } catch (cause) {
    // A timeout means the outcome is unknown: never treat it as success, and never auto-retry an initialization.
    const error = new Error("ZenithPay did not respond.");
    error.code = "ZENITHPAY_UNREACHABLE";
    error.cause = cause;
    throw error;
  }
  const payload = await response.json().catch(() => null);
  // Legacy endpoints can answer HTTP 200 with {"status": false}: only status === true is a success.
  if (!response.ok || !payload || payload.status !== true) {
    const error = new Error("ZenithPay request failed.");
    error.code = "ZENITHPAY_API_ERROR";
    error.status = response.status;
    error.providerMessage = String((payload && (payload.message || payload.error)) || "No provider message returned").slice(0, 240);
    throw error;
  }
  return payload;
}

function trustedZenithpayUrl(value) {
  let parsed;
  try { parsed = new URL(String(value || "")); } catch { return null; }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || !(host === "zenithpay.ng" || host.endsWith(".zenithpay.ng"))) return null;
  return parsed.toString();
}

// amountKobo must be whole Naira (the wallet form only sends whole Naira).
async function initiateZenithpayPayment({ email, amountKobo, reference, callbackUrl, customerId, env = process.env }) {
  if (!Number.isSafeInteger(amountKobo) || amountKobo < 100 || amountKobo % 100 !== 0) throw new Error("Invalid ZenithPay payment amount.");
  const payload = await zenithpayRequest("/api/transaction/initialize", {
    amount: amountKobo / 100, // legacy Naira units, not kobo
    email,
    callback_url: callbackUrl,
    fee_bearer: feeBearer(env),
    meta_data: { order_id: reference, ...(customerId ? { customer_id: String(customerId) } : {}) }
  }, { idempotencyKey: reference, env });
  const orderNo = String(payload.orderNo || "").trim();
  const checkoutUrl = trustedZenithpayUrl(payload.checkout_link);
  if (!orderNo || !/^[A-Za-z0-9_\-.:]{3,120}$/.test(orderNo) || !checkoutUrl) {
    const error = new Error("ZenithPay did not return a usable checkout.");
    error.code = "ZENITHPAY_CHECKOUT_MISSING";
    throw error;
  }
  const data = payload.data || {};
  const account = data.account_details || {};
  return {
    checkoutUrl,
    orderNo,
    orderId: String(data.transaction_details?.order_id || "").slice(0, 120) || null,
    statusUrl: trustedZenithpayUrl(payload.status_url),
    bankName: String(account.bank_name || "").slice(0, 80) || null,
    accountNumber: String(account.account_number || "").slice(0, 20) || null
  };
}

const PAID_WORDS = new Set(["success", "successful", "paid", "completed"]);

// Reads a paid amount if ZenithPay includes one (field names are not documented, so several are tried).
function paidAmountKobo(data) {
  for (const key of ["amount_paid", "amountPaid", "paid_amount", "amount_received"]) {
    const value = Number(data?.[key]);
    if (Number.isFinite(value) && value > 0) return Math.round(value * 100);
  }
  return null;
}

// Asks ZenithPay directly what happened to an order. Status values: success, pending, failed, expired.
async function queryZenithpayStatus(orderNo, env = process.env) {
  let payload;
  try {
    payload = await zenithpayRequest("/api/transaction/status", { order_no: orderNo }, { env });
  } catch (error) {
    if (error.code === "ZENITHPAY_API_ERROR" && error.status === 404) return { orderNo, status: "unknown", paidKobo: null, orderId: null };
    throw error;
  }
  const data = payload.data || {};
  const raw = String(data.status || data.payment_status || "pending").trim().toLowerCase();
  return {
    orderNo: String(data.order_no || "").trim(),
    orderId: data.order_id != null ? String(data.order_id).slice(0, 120) : null,
    status: PAID_WORDS.has(raw) ? "success" : ["failed", "expired", "pending"].includes(raw) ? raw : "pending",
    rawStatus: raw.slice(0, 40),
    paidKobo: paidAmountKobo(data)
  };
}

// Webhooks: HMAC-SHA256(timestamp + "." + exact raw body, Developer token), hex, in X-Zenithpay-Signature,
// with the Unix time in X-Zenithpay-Timestamp. Checked on the raw bytes, before JSON parsing.
function verifyZenithpaySignature(rawBody, timestampHeader, signatureHeader, env = process.env, nowSeconds = Math.floor(Date.now() / 1000)) {
  const token = String(env.ZENITHPAY_API_TOKEN || "").trim();
  const timestamp = String(timestampHeader || "").trim();
  const supplied = String(signatureHeader || "").trim().toLowerCase().replace(/^sha256=/, "");
  if (!token || !/^\d{9,12}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_WINDOW_SECONDS) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
  const expected = createHmac("sha256", token).update(Buffer.concat([Buffer.from(timestamp + ".", "utf8"), body])).digest();
  return timingSafeEqual(expected, Buffer.from(supplied, "hex"));
}

// The callback body shape is not documented: collect our own wallet reference and any order numbers in it.
function callbackReferences(payload) {
  const references = new Set();
  const orderNos = new Set();
  const walk = (value, key, depth) => {
    if (depth > 5 || value == null) return;
    if (typeof value === "string") {
      const text = value.trim();
      if (/^VFWALLET_[A-F0-9]{24}$/.test(text)) references.add(text);
      else if (/order_?no|order_?number|orderno/i.test(key || "") && /^[A-Za-z0-9_\-.:]{3,120}$/.test(text)) orderNos.add(text);
      return;
    }
    if (typeof value === "number" && /order_?no|order_?number/i.test(key || "")) { orderNos.add(String(value)); return; }
    if (Array.isArray(value)) { value.slice(0, 20).forEach(item => walk(item, key, depth + 1)); return; }
    if (typeof value === "object") for (const [k, v] of Object.entries(value).slice(0, 60)) walk(v, k, depth + 1);
  };
  walk(payload, "", 0);
  return { references: [...references].slice(0, 5), orderNos: [...orderNos].slice(0, 5) };
}

// Optional extra check: ZENITHPAY_WEBHOOK_IPS (comma separated). The signature is the real proof; a peer
// address outside the list is only logged, so a ZenithPay IP change never blocks genuine payments.
function webhookPeerIp(req) {
  const forwarded = String(req?.headers?.["x-vercel-forwarded-for"] || req?.headers?.["x-real-ip"] || req?.headers?.["x-forwarded-for"] || "");
  return forwarded.split(",")[0].trim() || null;
}
function expectedWebhookIps(env = process.env) {
  return String(env.ZENITHPAY_WEBHOOK_IPS || "").split(",").map(s => s.trim()).filter(Boolean);
}

module.exports = {
  API_BASE,
  SIGNATURE_WINDOW_SECONDS,
  zenithpayConfigured,
  feeBearer,
  zenithpayRequest,
  trustedZenithpayUrl,
  initiateZenithpayPayment,
  queryZenithpayStatus,
  paidAmountKobo,
  verifyZenithpaySignature,
  callbackReferences,
  webhookPeerIp,
  expectedWebhookIps
};
