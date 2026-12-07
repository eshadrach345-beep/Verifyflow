"use strict";
// Reminders for wallet payments that were started but never completed.
// Schedule after the invoice: 1 hour, 1 day, 3 days and 7 days, then stop.
// Only the customer's latest top-up is reminded, never one they have since
// paid or replaced with a newer payment. Squad payments are re-checked with
// Squad first, so a customer who paid is credited instead of reminded.
const { getPool } = require("./auth");
const mail = require("./email");
const { activityEmailsEnabled } = require("./customer-emails");
const { verifyAndApplySquadPayment } = require("./squad-payment-service");

const REMINDER_AFTER_HOURS = [1, 24, 72, 168];
const MAX_AGE_DAYS = 8;

function resumeUrlFor(row) {
  const base = (process.env.PUBLIC_APP_URL || "https://www.verifyflow.live").replace(/\/+$/, "");
  if (row.provider === "banktransfer" && row.checkout_url) return row.checkout_url; // the same account details and code
  const amount = (Number(row.wallet_amount_minor) / 100).toFixed(2);
  const method = row.provider === "nowpayments" ? "nowpayments" : row.provider === "flutterwave" ? "flutterwave" : row.provider === "zenithpay" ? "zenithpay" : "squad";
  return base + "/account.html?panel=wallet&amount=" + encodeURIComponent(amount) + "&method=" + method + "#panel-wallet";
}

async function findDueReminders(pool, limit) {
  const result = await pool.query(
    "SELECT t.id,t.user_id,t.payment_reference,t.checkout_url,t.provider_status,t.payment_currency,t.payment_amount_minor,t.wallet_amount_minor,t.provider,t.created_at,t.status," +
    "COALESCE((t.provider_response->>'remindersSent')::int,0) AS reminders_sent,u.email,u.full_name " +
    "FROM vf_wallet_topups t JOIN vf_users u ON u.id=t.user_id " +
    "WHERE (t.status IN ('initiated','pending') OR (t.status='failed' AND COALESCE(t.provider_status,'') <> 'INITIALIZATION_FAILED')) " +
    "AND t.checkout_url IS NOT NULL AND u.status='active' " +
    "AND t.created_at > NOW() - ($2::int * INTERVAL '1 day') " +
    "AND COALESCE((t.provider_response->>'remindersSent')::int,0) < $3 " +
    "AND t.created_at <= NOW() - ((($4::int[])[COALESCE((t.provider_response->>'remindersSent')::int,0)+1]) * INTERVAL '1 hour') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_wallet_topups n WHERE n.user_id=t.user_id AND n.created_at>t.created_at AND n.checkout_url IS NOT NULL) " +
    "ORDER BY t.created_at ASC LIMIT $1",
    [limit, MAX_AGE_DAYS, REMINDER_AFTER_HOURS.length, REMINDER_AFTER_HOURS]
  );
  return result.rows;
}

async function claimReminder(pool, row) {
  const next = Number(row.reminders_sent) + 1;
  const claimed = await pool.query(
    "UPDATE vf_wallet_topups SET provider_response=COALESCE(provider_response,'{}'::jsonb) || jsonb_build_object('remindersSent',$2::int,'lastReminderAt',NOW()) " +
    "WHERE id=$1 AND status IN ('initiated','pending','failed') AND COALESCE((provider_response->>'remindersSent')::int,0)=$3 RETURNING id",
    [row.id, next, Number(row.reminders_sent)]
  );
  return claimed.rowCount ? next : null;
}

async function sendDuePaymentReminders({ limit = 10, budgetMs = 30000 } = {}) {
  const summary = { checked: 0, sent: 0, paidNow: 0, skipped: 0, errors: 0 };
  if (!activityEmailsEnabled()) return summary;
  const pool = getPool();
  const started = Date.now();
  const rows = await findDueReminders(pool, limit);
  for (const row of rows) {
    if (Date.now() - started > budgetMs) break;
    summary.checked += 1;
    try {
      if (row.provider === "squad" || row.provider === "flutterwave" || row.provider === "zenithpay") {
        // The customer may have paid after all (or the webhook was missed): the provider confirms and credits it.
        const apply = row.provider === "flutterwave"
          ? require("./flutterwave-payment-service").verifyAndApplyFlutterwavePayment
          : row.provider === "zenithpay"
            ? require("./zenithpay-payment-service").verifyAndApplyZenithpayPayment
            : verifyAndApplySquadPayment;
        const verified = await apply(row.payment_reference).catch(() => null);
        const current = await pool.query("SELECT status FROM vf_wallet_topups WHERE id=$1", [row.id]);
        const status = current.rows[0]?.status;
        if (status === "paid" || verified?.status === "paid") { summary.paidNow += 1; continue; }
        if (status && !["initiated", "pending", "failed"].includes(status)) { summary.skipped += 1; continue; }
      }
      // Bank transfer the customer says they have sent: it is waiting for the owner's check, not for the customer.
      if (row.provider === "banktransfer" && row.provider_status === "CUSTOMER_MARKED_SENT") { summary.skipped += 1; continue; }
      const reminderNumber = await claimReminder(pool, row);
      if (!reminderNumber) { summary.skipped += 1; continue; }
      await mail.sendPaymentReminderEmail({
        email: row.email, name: row.full_name, reference: row.payment_reference,
        walletAmountMinor: Number(row.wallet_amount_minor), paymentAmountMinor: Number(row.payment_amount_minor),
        paymentCurrency: row.payment_currency, method: row.provider, resumeUrl: resumeUrlFor(row),
        createdAt: row.created_at, reminderNumber, finalReminder: reminderNumber >= REMINDER_AFTER_HOURS.length
      });
      summary.sent += 1;
    } catch (error) {
      summary.errors += 1;
      console.error("[payment-reminders]", error?.code || "REMINDER_FAILED");
    }
  }
  return summary;
}

module.exports = { sendDuePaymentReminders, findDueReminders, resumeUrlFor, REMINDER_AFTER_HOURS };
