"use strict";
const { createHmac, timingSafeEqual } = require("node:crypto");

const API_BASE = "https://api.nowpayments.io/v1";

async function createInvoice({ amountMinor, orderId, description, successUrl, cancelUrl }) {
  const apiKey = String(process.env.NOWPAYMENTS_API_KEY || "").trim();
  if (!apiKey) throw Object.assign(new Error("NOWPayments API key is missing."), { code: "NOWPAYMENTS_CONFIG_MISSING" });
  if (!Number.isSafeInteger(Number(amountMinor)) || Number(amountMinor) <= 0) {
    throw Object.assign(new Error("Invalid invoice amount."), { code: "NOWPAYMENTS_AMOUNT_INVALID" });
  }
  const response = await fetch(API_BASE + "/invoice", {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      price_amount: (Number(amountMinor) / 100).toFixed(2),
      price_currency: "usd",
      order_id: String(orderId),
      order_description: String(description || "VerifyFlow payment").slice(0, 180),
      ipn_callback_url: (process.env.PUBLIC_APP_URL || "https://www.verifyflow.live").replace(/\/+$/, "") + "/api/webhooks/nowpayments",
      success_url: successUrl || (process.env.PUBLIC_APP_URL || "https://www.verifyflow.live") + "/payment-return.html",
      cancel_url: cancelUrl || (process.env.PUBLIC_APP_URL || "https://www.verifyflow.live") + "/account.html?panel=wallet"
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.invoice_url || !data.id) {
    const error = new Error("NOWPayments could not create the invoice.");
    error.code = "NOWPAYMENTS_INVOICE_FAILED";
    error.status = response.status;
    error.providerMessage = String(data.message || data.error || "").slice(0, 240);
    throw error;
  }
  return { invoiceUrl: data.invoice_url, invoiceId: String(data.id), raw: data };
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    return Object.keys(value).sort().reduce((out, key) => {
      out[key] = sortDeep(value[key]);
      return out;
    }, {});
  }
  return value;
}

function verifyIpnSignature(payload, signature) {
  const secret = String(process.env.NOWPAYMENTS_IPN_SECRET || "").trim();
  const received = String(signature || "").trim().toLowerCase();
  if (!secret || !/^[a-f0-9]{128}$/.test(received)) return false;
  const expected = createHmac("sha512", secret).update(JSON.stringify(sortDeep(payload))).digest();
  const actual = Buffer.from(received, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const API = "https://api.nowpayments.io/v1";
function apiKeyOrThrow() {
  const apiKey = String(process.env.NOWPAYMENTS_API_KEY || "").trim();
  if (!apiKey) throw Object.assign(new Error("NOWPayments API key is missing."), { code: "NOWPAYMENTS_CONFIG_MISSING" });
  return apiKey;
}
async function npFetch(path, { token, method = "GET", body } = {}) {
  const headers = { "x-api-key": apiKeyOrThrow(), Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error("NOWPayments request failed (" + response.status + ")."), { code: "NOWPAYMENTS_HTTP_" + response.status, status: response.status });
  return data;
}

// Status of one payment. Needs only the API key.
async function getPayment(paymentId) {
  const id = String(paymentId || "").trim();
  if (!/^\d{4,20}$/.test(id)) throw Object.assign(new Error("Invalid NOWPayments payment id."), { code: "NOWPAYMENTS_ID_INVALID" });
  return npFetch("/payment/" + id);
}

// Payments made against an invoice. NOWPayments only lists payments for a
// signed-in merchant, so this needs NOWPAYMENTS_EMAIL and NOWPAYMENTS_PASSWORD.
let tokenCache = { token: null, until: 0 };
function listCredentialsConfigured() {
  return Boolean(String(process.env.NOWPAYMENTS_EMAIL || "").trim() && String(process.env.NOWPAYMENTS_PASSWORD || ""));
}
async function authToken() {
  if (tokenCache.token && tokenCache.until > Date.now()) return tokenCache.token;
  const data = await npFetch("/auth", { method: "POST", body: { email: String(process.env.NOWPAYMENTS_EMAIL).trim(), password: String(process.env.NOWPAYMENTS_PASSWORD) } });
  if (!data.token) throw Object.assign(new Error("NOWPayments sign-in failed."), { code: "NOWPAYMENTS_AUTH_FAILED" });
  tokenCache = { token: data.token, until: Date.now() + 4 * 60 * 1000 };
  return data.token;
}
async function listInvoicePayments(invoiceId) {
  if (!listCredentialsConfigured()) return null;
  const id = String(invoiceId || "").trim();
  if (!/^\d{4,20}$/.test(id)) return [];
  const token = await authToken();
  const data = await npFetch("/payment/?limit=10&page=0&sortBy=created_at&orderBy=desc&invoiceId=" + encodeURIComponent(id), { token });
  return Array.isArray(data.data) ? data.data : [];
}

module.exports = { createInvoice, verifyIpnSignature, getPayment, listInvoicePayments, listCredentialsConfigured };
