"use strict";
// Flutterwave Standard (hosted checkout) for wallet top-ups.
// The amount is sent with each payment from the server, so no products or prices live in Flutterwave.
// Needs FLUTTERWAVE_SECRET_KEY (live secret key) and FLUTTERWAVE_SECRET_HASH (the webhook "secret hash").

const { timingSafeEqual, createHash } = require("node:crypto");

const API_BASE = "https://api.flutterwave.com/v3";

// Test keys contain "_TEST". Test payments use fake cards, so a test key on the live site would let anyone
// "pay" with a test card and receive real wallet balance: the live (production) site refuses them.
function isTestKey(key) {
  return /_TEST/i.test(String(key || ""));
}

function flutterwaveConfigured(env = process.env) {
  const key = String(env.FLUTTERWAVE_SECRET_KEY || "").trim();
  const hash = String(env.FLUTTERWAVE_SECRET_HASH || "").trim();
  if (!key || !hash) return false;
  if (env.VERCEL_ENV === "production" && isTestKey(key)) return false;
  return true;
}

function getFlutterwaveConfig(env = process.env) {
  const secretKey = String(env.FLUTTERWAVE_SECRET_KEY || "").trim();
  const secretHash = String(env.FLUTTERWAVE_SECRET_HASH || "").trim();
  if (env.VERCEL_ENV === "production" && isTestKey(secretKey)) {
    const error = new Error("Flutterwave test keys are not accepted on the live site.");
    error.code = "FLUTTERWAVE_TEST_KEY_IN_PRODUCTION";
    throw error;
  }
  if (!secretKey || !secretHash) {
    const error = new Error("Flutterwave payment credentials are not configured.");
    error.code = "FLUTTERWAVE_CONFIG_MISSING";
    throw error;
  }
  return { secretKey, secretHash };
}

async function flutterwaveRequest(path, options = {}) {
  const { secretKey } = getFlutterwaveConfig();
  const response = await fetch(API_BASE + path, {
    method: options.method || "GET",
    headers: { Authorization: "Bearer " + secretKey, Accept: "application/json", "Content-Type": "application/json" },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || String(payload.status || "").toLowerCase() !== "success") {
    const error = new Error("Flutterwave request failed.");
    error.code = "FLUTTERWAVE_API_ERROR";
    error.status = response.status;
    // Useful diagnostics without logging credentials or the whole provider payload.
    error.providerMessage = String(payload.message || "No provider message returned").slice(0, 240);
    throw error;
  }
  return payload;
}

// Nigeria (by IP): card, bank transfer and USSD. Elsewhere: card only.
function flutterwaveOptionsFor(nigeria) {
  return nigeria ? "card,banktransfer,ussd" : "card";
}

async function initiateFlutterwavePayment({ email, customerName, amountMinor, currency, reference, redirectUrl, paymentOptions, meta }) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 100) throw new Error("Invalid Flutterwave payment amount.");
  const payload = await flutterwaveRequest("/payments", {
    method: "POST",
    body: {
      tx_ref: reference,
      amount: (amountMinor / 100).toFixed(2),
      currency,
      redirect_url: redirectUrl,
      // No payment_options: Flutterwave shows every method switched on in the dashboard
      // (card, bank transfer, USSD, OPay, account, etc.), wherever the customer is.
      ...(paymentOptions ? { payment_options: paymentOptions } : {}),
      customer: { email, name: customerName || undefined },
      customizations: { title: "VerifyFlow wallet top-up", logo: "https://www.verifyflow.live/apple-touch-icon.png" },
      meta: meta || {}
    }
  });
  const link = payload.data?.link;
  let parsed;
  try { parsed = new URL(String(link || "")); } catch {
    const error = new Error("Flutterwave did not return a checkout link.");
    error.code = "FLUTTERWAVE_CHECKOUT_URL_MISSING";
    throw error;
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || !(host === "flutterwave.com" || host.endsWith(".flutterwave.com"))) {
    throw new Error("Flutterwave returned an untrusted checkout link.");
  }
  return { checkoutUrl: parsed.toString() };
}

// Asks Flutterwave directly what happened to a payment. A reference Flutterwave has no transaction for yet
// (the customer has not paid) is reported as pending, never as paid.
async function verifyFlutterwaveTransaction(reference) {
  let payload;
  try {
    payload = await flutterwaveRequest("/transactions/verify_by_reference?tx_ref=" + encodeURIComponent(reference));
  } catch (error) {
    if (error.code === "FLUTTERWAVE_API_ERROR" && (error.status === 400 || error.status === 404) && /no transaction|not found/i.test(error.providerMessage || "")) {
      return { reference, status: "pending", amountMinor: 0, currency: "", transactionId: null, flwRef: null };
    }
    throw error;
  }
  const data = payload.data || {};
  const amount = Number(data.amount);
  return {
    reference: String(data.tx_ref || ""),
    status: String(data.status || "pending").toLowerCase(),
    amountMinor: Number.isFinite(amount) ? Math.round(amount * 100) : NaN,
    currency: String(data.currency || "").toUpperCase(),
    transactionId: data.id != null ? String(data.id) : null,
    flwRef: data.flw_ref ? String(data.flw_ref).slice(0, 120) : null
  };
}

// Flutterwave sends the secret hash you set in its dashboard in the "verif-hash" header.
function verifyFlutterwaveWebhook(headerValue, env = process.env) {
  const expected = String(env.FLUTTERWAVE_SECRET_HASH || "").trim();
  const supplied = String(headerValue || "").trim();
  if (!expected || !supplied) return false;
  // Compare fixed-length digests so neither the length nor the content leaks through timing.
  const a = createHash("sha256").update(supplied).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

module.exports = {
  API_BASE,
  isTestKey,
  flutterwaveConfigured,
  getFlutterwaveConfig,
  flutterwaveRequest,
  flutterwaveOptionsFor,
  initiateFlutterwavePayment,
  verifyFlutterwaveTransaction,
  verifyFlutterwaveWebhook
};
