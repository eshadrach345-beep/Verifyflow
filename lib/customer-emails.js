"use strict";
// Customer activity emails (welcome, security notices, wallet deposits and
// order updates). Every function here is fire-and-forget: it never throws and
// never delays the caller. On Vercel the send is kept alive with waitUntil, so
// the customer's request returns immediately while the email goes out.
//
// Set VERIFYFLOW_ACTIVITY_EMAILS=false to pause welcome, deposit and order
// emails (for example if the email plan's daily limit is reached). Sign-up
// verification, password reset and password-changed security notices are
// always sent.
const { getPool } = require("./auth");
const mail = require("./email");
const { keepAlive } = require("./memo-cache");

function activityEmailsEnabled() {
  if (String(process.env.VERIFYFLOW_ACTIVITY_EMAILS || "").trim().toLowerCase() === "false") return false;
  return mail.isEmailConfigured();
}

function inBackground(label, task) {
  const run = (async () => {
    try {
      return await task();
    } catch (error) {
      console.error("[customer-email/" + label + "]", error?.code || "EMAIL_SEND_FAILED");
      return null;
    }
  })();
  keepAlive(run);
  return run;
}

function queueWelcomeEmail(user) {
  if (!user?.email || !activityEmailsEnabled()) return Promise.resolve(null);
  return inBackground("welcome", () => mail.sendWelcomeEmail({ email: user.email, name: user.full_name, userId: user.id }));
}

function queuePasswordChangedEmail(user) {
  if (!user?.email || !mail.isEmailConfigured()) return Promise.resolve(null);
  const changedAt = new Date().toISOString();
  return inBackground("password-changed", () => mail.sendPasswordChangedEmail({ email: user.email, name: user.full_name, userId: user.id, changedAt }));
}

function queueDepositEmail(topup, method) {
  if (!topup?.email || !activityEmailsEnabled()) return Promise.resolve(null);
  const amountMinor = Number(topup.wallet_amount_minor);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return Promise.resolve(null);
  return inBackground("deposit", () => mail.sendDepositCreditedEmail({
    email: topup.email,
    name: topup.full_name,
    amountMinor,
    currency: "USD",
    method,
    reference: topup.payment_reference,
    creditedAt: new Date()
  }));
}

const ORDER_EMAIL_KINDS = new Set(["confirmed", "completed", "refunded"]);
function queueOrderEmail(orderId, kind, extra = {}) {
  if (!orderId || !ORDER_EMAIL_KINDS.has(kind) || !activityEmailsEnabled()) return Promise.resolve(null);
  return inBackground("order-" + kind, async () => {
    const result = await getPool().query(
      "SELECT o.order_number,o.product_name,o.product_type,o.total_minor,o.currency,o.created_at,o.metadata,u.email,u.full_name " +
      "FROM vf_orders o JOIN vf_users u ON u.id=o.user_id WHERE o.id=$1 LIMIT 1",
      [orderId]
    );
    const row = result.rows[0];
    if (!row?.email) return null;
    const checkout = row.metadata?.checkout || {};
    const usdTotal = String(row.currency || "").trim().toUpperCase() === "USD"
      ? Number(row.total_minor)
      : Number(checkout.retailTotalCents ?? checkout.retailPriceCents);
    const refundMinor = Number(extra.refundMinor ?? row.metadata?.walletRefund?.amountMinor ?? usdTotal);
    return mail.sendOrderEmail(kind, {
      email: row.email,
      name: row.full_name,
      orderNumber: row.order_number,
      productName: row.product_name,
      productType: row.product_type,
      amountMinor: Number.isSafeInteger(usdTotal) ? usdTotal : null,
      currency: "USD",
      refundMinor: Number.isSafeInteger(refundMinor) ? refundMinor : null,
      at: kind === "confirmed" ? row.created_at : null
    });
  });
}

// Invoice sent the moment a customer starts a wallet payment, before paying.
function queueInvoiceEmail(user, topup) {
  if (!user?.email || !topup?.reference || !activityEmailsEnabled()) return Promise.resolve(null);
  return inBackground("invoice", () => mail.sendPaymentInvoiceEmail({
    email: user.email,
    name: user.full_name || user.fullName,
    reference: topup.reference,
    walletAmountMinor: topup.walletAmountMinor,
    paymentAmountMinor: topup.paymentAmountMinor,
    paymentCurrency: topup.paymentCurrency,
    method: topup.method,
    payUrl: topup.payUrl,
    createdAt: new Date()
  }));
}

module.exports = { queueInvoiceEmail, activityEmailsEnabled, queueWelcomeEmail, queuePasswordChangedEmail, queueDepositEmail, queueOrderEmail };
