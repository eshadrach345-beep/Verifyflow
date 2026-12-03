"use strict";
// Credits a ZenithPay transfer only after ZenithPay itself reports the order as "success" (and, when it
// reports a paid amount, at least the amount we asked for). Safe to call many times: the top-up row is
// locked and the wallet is credited at most once.
const { queryZenithpayStatus } = require("./zenithpay");
const { getPool } = require("./auth");
const { postWalletTransaction } = require("./wallet");
const { notifyWalletDeposit } = require("./telegram");
const { queueDepositEmail } = require("./customer-emails");

function nextStatus(verified, topup) {
  if (String(topup.payment_currency || "").trim().toUpperCase() !== "NGN") return "amount_mismatch";
  if (verified.status === "success") {
    const expected = Number(topup.payment_amount_minor);
    if (verified.paidKobo != null && verified.paidKobo < expected) return "amount_mismatch";
    return "paid";
  }
  if (verified.status === "failed") return "failed";
  if (verified.status === "expired") return "expired";
  return "pending";
}

async function verifyAndApplyZenithpayPayment(reference, deps = {}) {
  const query = deps.query || queryZenithpayStatus;
  const pool = deps.pool || getPool();
  const credit = deps.postWalletTransaction || postWalletTransaction;
  const lookup = await pool.query("SELECT transaction_reference FROM vf_wallet_topups WHERE payment_reference=$1 AND provider='zenithpay' LIMIT 1", [reference]);
  if (!lookup.rowCount) throw Object.assign(new Error("Payment not found."), { code: "PAYMENT_NOT_FOUND" });
  const orderNo = String(lookup.rows[0].transaction_reference || "").trim();
  if (!orderNo) throw Object.assign(new Error("ZenithPay order number missing."), { code: "PAYMENT_NOT_STARTED" });
  const verified = await query(orderNo);
  if (verified.orderNo && verified.orderNo !== orderNo) {
    throw Object.assign(new Error("ZenithPay order mismatch."), { code: "PAYMENT_REFERENCE_MISMATCH" });
  }
  const client = await pool.connect();
  let credited = null;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT t.*,u.email,u.full_name FROM vf_wallet_topups t JOIN vf_users u ON u.id=t.user_id WHERE t.payment_reference=$1 AND t.provider='zenithpay' FOR UPDATE OF t",
      [reference]
    );
    if (!found.rowCount) throw Object.assign(new Error("Payment not found."), { code: "PAYMENT_NOT_FOUND" });
    const topup = found.rows[0];
    const next = nextStatus(verified, topup);
    const alreadyPaid = topup.status === "paid";
    // A confirmed payment never goes back to pending/expired because of a later, stale answer.
    if (!alreadyPaid && !(topup.status === next)) {
      await client.query(
        "UPDATE vf_wallet_topups SET status=$2, provider_status=$3, provider_response=COALESCE(provider_response,'{}'::jsonb) || $4::jsonb, verified_at=NOW(), updated_at=NOW() WHERE id=$1",
        [topup.id, next, verified.rawStatus || verified.status, JSON.stringify({ zenithpayStatus: verified.rawStatus || verified.status, paidKobo: verified.paidKobo })]
      );
    }
    if (next === "paid" && !alreadyPaid) {
      await credit(client, {
        userId: topup.user_id,
        amountMinor: Number(topup.wallet_amount_minor),
        type: "deposit",
        referenceType: "wallet_topup",
        referenceId: topup.id,
        description: "Bank transfer wallet deposit (ZenithPay)",
        metadata: { paymentReference: reference, zenithpayOrderNo: orderNo }
      });
      credited = topup;
    }
    const account = await client.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1", [topup.user_id]);
    await client.query("COMMIT");
    if (credited && !deps.skipNotifications) {
      queueDepositEmail(credited, "Bank transfer (ZenithPay)");
      await notifyWalletDeposit(credited, "ZenithPay").catch(() => {});
    }
    return {
      paymentReference: reference,
      status: alreadyPaid ? "paid" : next,
      providerStatus: verified.rawStatus || verified.status,
      walletBalanceMinor: Number(account.rows[0]?.balance_minor || 0)
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { verifyAndApplyZenithpayPayment, nextStatus };
