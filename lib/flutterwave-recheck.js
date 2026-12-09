"use strict";
// Recovers Flutterwave top-ups whose webhook never arrived and whose customer closed the
// page before returning. Pending top-ups from the last 3 days are verified directly with
// Flutterwave through the same code as the webhook, so nothing is ever credited twice.
const { getPool } = require("./auth");
const { flutterwaveConfigured } = require("./flutterwave");
const { verifyAndApplyFlutterwavePayment } = require("./flutterwave-payment-service");

async function recheckPendingFlutterwave({ limit = 10, budgetMs = 20000, olderThanMinutes = 2 } = {}, deps = {}) {
  if (!deps.apply && !flutterwaveConfigured()) return { checked: 0, paid: 0, errors: 0 };
  const startedAt = Date.now();
  const rows = await (deps.pool || getPool()).query(
    "SELECT payment_reference FROM vf_wallet_topups WHERE provider='flutterwave' AND status='pending' " +
    "AND created_at < NOW() - ($1::int * INTERVAL '1 minute') AND created_at > NOW() - INTERVAL '3 days' " +
    "ORDER BY COALESCE(verified_at, created_at) ASC LIMIT $2",
    [Math.max(1, Number(olderThanMinutes) || 2), Math.min(50, Math.max(1, Number(limit) || 10))]
  );
  const apply = deps.apply || verifyAndApplyFlutterwavePayment;
  const summary = { checked: 0, paid: 0, errors: 0 };
  for (const row of rows.rows) {
    if (Date.now() - startedAt > budgetMs) break;
    summary.checked += 1;
    try {
      const result = await apply(row.payment_reference);
      if (result?.status === "paid") summary.paid += 1;
    } catch (error) {
      summary.errors += 1;
      console.error("[flutterwave-recheck]", error.code || "VERIFY_FAILED");
    }
  }
  return summary;
}

module.exports = { recheckPendingFlutterwave };
