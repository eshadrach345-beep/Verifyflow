"use strict";

const { getPool } = require("./auth");
const { refreshOrderFromSupplier, retryHeldSupplierOrders, refundHeldFiveSimOrders, reconcileUnknownFiveSimOrders } = require("./fulfilment");
const { keepAlive } = require("./memo-cache");
const { verifyAndApplySquadPayment } = require("./squad-payment-service");

// Orders already accepted by a supplier are normally refreshed while the customer
// watches their account page. If the customer leaves, an OTP that never receives
// an SMS (or a cancelled SMM/proxy order) would otherwise stay "processing" with
// no wallet refund. This sweep re-checks those orders with the supplier; the
// existing refresh logic completes them or refunds failed ones exactly once.
const SWEEP_PROVIDERS = ["fivesim", "herosms", "voidmob", "justanotherpanel", "proxycheap"];

async function sweepStaleSupplierOrders({ limit = 25, budgetMs = 45000, olderThanMinutes = 10 } = {}) {
  const startedAt = Date.now();
  const pool = getPool();
  const found = await pool.query(
    "SELECT o.id, o.user_id FROM vf_orders o JOIN vf_fulfilment_jobs j ON j.order_id = o.id " +
    "WHERE o.status = 'processing' AND j.status = 'submitted' AND o.provider = ANY($1::text[]) " +
    "AND o.updated_at < NOW() - ($2::int * INTERVAL '1 minute') " +
    "ORDER BY o.updated_at ASC LIMIT $3",
    [SWEEP_PROVIDERS, Math.max(1, Number(olderThanMinutes) || 10), Math.min(100, Math.max(1, Number(limit) || 25))]
  );
  const summary = { checked: 0, completed: 0, failedAndRefunded: 0, stillProcessing: 0, errors: 0, skippedForTime: 0 };
  for (const row of found.rows) {
    if (Date.now() - startedAt > budgetMs) { summary.skippedForTime += 1; continue; }
    summary.checked += 1;
    try {
      const result = await refreshOrderFromSupplier(row.id, row.user_id);
      if (result?.orderStatus === "completed") summary.completed += 1;
      else if (result?.orderStatus === "failed") summary.failedAndRefunded += 1;
      else summary.stillProcessing += 1;
    } catch (error) {
      summary.errors += 1;
      console.error("[order-sweep]", error.code || "REFRESH_FAILED");
    }
  }
  return summary;
}

// A customer can pay on Squad and close the tab before returning to VerifyFlow.
// The signed webhook normally credits them; if it was missed, this re-verifies
// the payment directly with Squad. verifyAndApplySquadPayment credits at most once.
async function sweepPendingSquadPayments({ limit = 25, budgetMs = 20000 } = {}) {
  const startedAt = Date.now();
  const found = await getPool().query(
    "SELECT payment_reference FROM (" +
    "SELECT payment_reference, created_at FROM vf_wallet_topups WHERE provider='squad' AND status IN ('pending','initiated') " +
    "AND created_at < NOW() - INTERVAL '5 minutes' AND created_at > NOW() - INTERVAL '3 days' " +
    "UNION ALL SELECT p.payment_reference, p.created_at FROM vf_payments p JOIN vf_orders o ON o.id=p.order_id " +
    "WHERE p.provider='squad' AND p.status IN ('pending','initiated') AND o.status='awaiting_payment' " +
    "AND p.created_at < NOW() - INTERVAL '5 minutes' AND p.created_at > NOW() - INTERVAL '3 days'" +
    ") pending ORDER BY created_at ASC LIMIT $1",
    [Math.min(100, Math.max(1, Number(limit) || 25))]
  );
  const summary = { checked: 0, paid: 0, notPaid: 0, errors: 0, skippedForTime: 0 };
  for (const row of found.rows) {
    if (Date.now() - startedAt > budgetMs) { summary.skippedForTime += 1; continue; }
    summary.checked += 1;
    try {
      const result = await verifyAndApplySquadPayment(row.payment_reference);
      if (result?.status === "paid") summary.paid += 1; else summary.notPaid += 1;
    } catch (error) {
      summary.errors += 1;
      console.error("[payment-sweep]", error.code || "VERIFY_FAILED");
    }
  }
  return summary;
}

// Retries paid orders waiting on supplier funds in the background, at most once
// per `everyMs` for each scope on this server instance. Used by busy endpoints
// so waiting orders go through soon after the supplier balance is topped up.
const lastHeldRetry = new Map();
let lastStaleSweep = 0;
function triggerHeldOrderRetry(scope, options = {}, everyMs = 3 * 60 * 1000) {
  // Only the live site may contact suppliers. Preview deployments share the
  // production database, so they must never process real orders.
  if (process.env.VERCEL_ENV !== "production") return false;
  const key = String(scope || "global");
  const now = Date.now();
  if (now - (lastHeldRetry.get(key) || 0) < everyMs) return false;
  if (lastHeldRetry.size > 5000) lastHeldRetry.clear();
  lastHeldRetry.set(key, now);
  // Old held 5SIM orders are refunded first; submitted orders that are stuck
  // (no SMS, cancelled by the supplier) are re-checked so they complete or are
  // refunded without waiting for the once-a-day cron.
  const sweepDue = now - lastStaleSweep >= everyMs;
  if (sweepDue) lastStaleSweep = now;
  const run = refundHeldFiveSimOrders({ limit: 5 })
    .catch(error => console.error("[held-fivesim-refund/" + key + "]", error.code || error.message))
    .then(() => reconcileUnknownFiveSimOrders({ limit: 5 }))
    .catch(error => console.error("[fivesim-reconcile/" + key + "]", error.code || error.message))
    .then(() => retryHeldSupplierOrders({ limit: 2, budgetMs: 60000, ...options }))
    .catch(error => console.error("[held-order-retry/" + key + "]", error.code || error.message))
    .then(() => sweepDue ? sweepStaleSupplierOrders({ limit: 5, budgetMs: 30000, olderThanMinutes: 10 }) : null)
    .catch(error => console.error("[order-sweep/" + key + "]", error.code || error.message));
  keepAlive(run);
  return true;
}

// Crypto payment re-checks and payment reminders ride on normal site traffic (Vercel Hobby crons run daily),
// at most once every 10 minutes per server instance, on the live site only.
let lastReminderRun = 0;
function triggerPaymentReminders(everyMs = 3 * 60 * 1000) {
  if (process.env.VERCEL_ENV !== "production") return false;
  const now = Date.now();
  if (now - lastReminderRun < everyMs) return false;
  lastReminderRun = now;
  const { sendDuePaymentReminders } = require("./payment-reminders");
  const { recheckPendingNowpayments } = require("./nowpayments-recheck");
  // Recover crypto payments first, so nobody gets a reminder for money already sent.
  const { recheckPendingFlutterwave } = require("./flutterwave-recheck");
  const run = recheckPendingFlutterwave({ limit: 10 })
    .catch(error => console.error("[flutterwave-recheck/trigger]", error.code || error.message))
    .then(() => recheckPendingNowpayments({ limit: 10 }))
    .catch(error => console.error("[nowpayments-recheck/trigger]", error.code || error.message))
    .then(() => sendDuePaymentReminders({ limit: 5, budgetMs: 45000 }))
    .catch(error => console.error("[payment-reminders/trigger]", error.code || error.message));
  keepAlive(run);
  return true;
}

module.exports = { sweepStaleSupplierOrders, sweepPendingSquadPayments, triggerHeldOrderRetry, triggerPaymentReminders, SWEEP_PROVIDERS };
