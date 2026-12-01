"use strict";
// Recovers crypto payments whose final NOWPayments notification never reached
// us. Pending top-ups and order payments from the last 3 days are checked
// directly with NOWPayments and applied through the same code as the webhook,
// so nothing is ever credited twice.
const { getPool } = require("./auth");
const nowpayments = require("./nowpayments");
const { applyNowpaymentsUpdate } = require("./nowpayments-apply");

const FINAL = new Set(["finished", "failed", "expired", "refunded", "partially_paid"]);

function asPayload(payment, reference) {
  return {
    payment_id: payment.payment_id, payment_status: payment.payment_status,
    order_id: payment.order_id || reference, price_amount: payment.price_amount,
    price_currency: payment.price_currency, pay_currency: payment.pay_currency,
    actually_paid: payment.actually_paid, parent_payment_id: payment.parent_payment_id || null
  };
}

// Looks up one reference. `paymentIdHint` comes from the NOWPayments return link when present.
async function recheckReference(row, paymentIdHint) {
  const candidates = [];
  const known = row.provider_payment_id || (/^\d{4,20}$/.test(String(paymentIdHint || "")) ? String(paymentIdHint) : "");
  if (known) candidates.push(await nowpayments.getPayment(known));
  else if (row.invoice_id && nowpayments.listCredentialsConfigured()) {
    const listed = await nowpayments.listInvoicePayments(row.invoice_id);
    for (const p of listed || []) candidates.push(p);
  }
  let applied = null;
  for (const payment of candidates) {
    if (!payment || String(payment.order_id || row.reference) !== row.reference) continue;   // never apply someone else's payment
    if (!FINAL.has(String(payment.payment_status || "").toLowerCase()) && payment.payment_status !== "confirmed" && payment.payment_status !== "sending") continue;
    applied = await applyNowpaymentsUpdate(asPayload(payment, row.reference), { source: "recheck" });
  }
  return applied;
}

async function pendingRows(limit) {
  const pool = getPool();
  const topups = await pool.query(
    "SELECT payment_reference AS reference, provider_response->>'payment_id' AS provider_payment_id, " +
    "CASE WHEN transaction_reference ~ '^[0-9]{4,20}$' AND provider_response->>'payment_id' IS NULL THEN transaction_reference END AS invoice_id " +
    "FROM vf_wallet_topups WHERE provider='nowpayments' AND status='pending' " +
    "AND created_at > NOW()-INTERVAL '3 days' AND updated_at < NOW()-INTERVAL '3 minutes' ORDER BY created_at DESC LIMIT $1",
    [limit]
  );
  const orders = await pool.query(
    "SELECT p.payment_reference AS reference, p.provider_response->>'payment_id' AS provider_payment_id, NULL AS invoice_id " +
    "FROM vf_payments p WHERE p.provider='nowpayments' AND p.status='pending' AND p.provider_response->>'payment_id' IS NOT NULL " +
    "AND p.created_at > NOW()-INTERVAL '3 days' AND p.updated_at < NOW()-INTERVAL '3 minutes' ORDER BY p.created_at DESC LIMIT $1",
    [limit]
  );
  return topups.rows.concat(orders.rows).filter(r => r.provider_payment_id || r.invoice_id);
}

async function recheckPendingNowpayments({ limit = 15 } = {}) {
  if (process.env.VERCEL_ENV === "preview") return { checked: 0, skipped: "preview" };
  if (!String(process.env.NOWPAYMENTS_API_KEY || "").trim()) return { checked: 0, skipped: "not_configured" };
  const rows = await pendingRows(limit);
  let checked = 0, credited = 0;
  for (const row of rows) {
    try {
      const result = await recheckReference(row);
      checked += 1;
      if (result && result.credited) credited += 1;
    } catch (error) {
      console.error("[nowpayments-recheck]", row.reference, error.code || error.message);
    }
  }
  return { checked, credited };
}

// Used by the payment status page for one top-up the customer owns.
async function recheckTopup(reference, paymentIdHint) {
  if (process.env.VERCEL_ENV === "preview" || !String(process.env.NOWPAYMENTS_API_KEY || "").trim()) return null;
  const q = await getPool().query(
    "SELECT payment_reference AS reference, provider_response->>'payment_id' AS provider_payment_id, " +
    "CASE WHEN transaction_reference ~ '^[0-9]{4,20}$' AND provider_response->>'payment_id' IS NULL THEN transaction_reference END AS invoice_id " +
    "FROM vf_wallet_topups WHERE payment_reference=$1 AND provider='nowpayments' AND status='pending'", [reference]
  );
  if (!q.rowCount) return null;
  return recheckReference(q.rows[0], paymentIdHint);
}

module.exports = { recheckPendingNowpayments, recheckTopup, recheckReference, asPayload };
