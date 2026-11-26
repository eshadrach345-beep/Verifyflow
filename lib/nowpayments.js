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
      ipn_callback_url: (process.env.PUBLIC_APP_URL || "https://verifyflow.us.ci").replace(/\/+$/, "") + "/api/webhooks/nowpayments",
      success_url: successUrl || (process.env.PUBLIC_APP_URL || "https://verifyflow.us.ci") + "/payment-return.html",
      cancel_url: cancelUrl || (process.env.PUBLIC_APP_URL || "https://verifyflow.us.ci") + "/account.html?panel=wallet"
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

module.exports = { createInvoice, verifyIpnSignature };
