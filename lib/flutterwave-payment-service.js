"use strict";
// Credits a Flutterwave wallet top-up only after Flutterwave itself confirms the payment
// (status "successful", same reference, exact amount and currency). Safe to call many times:
// the top-up row is locked and the wallet is credited at most once.
const { verifyFlutterwaveTransaction } = require("./flutterwave");
const { getPool } = require("./auth");
const { postWalletTransaction } = require("./wallet");
const { notifyWalletDeposit, sendAdminTelegram } = require("./telegram");
const { queueDepositEmail } = require("./customer-emails");

function nextStatus(verified, topup) {
  const success = verified.status === "successful";
  const exact = success &&
    verified.reference === topup.payment_reference &&
    verified.amountMinor === Number(topup.payment_amount_minor) &&
    verified.currency === String(topup.payment_currency || "").trim().toUpperCase();
  if (exact) return "paid";
  if (success) return "amount_mismatch";
  if (verified.status === "failed" || verified.status === "cancelled") return "failed";
  return "pending";
}

async function verifyAndApplyFlutterwavePayment(reference, deps = {}) {
  const verify = deps.verify || verifyFlutterwaveTransaction;
  const pool = deps.pool || getPool();
  const credit = deps.postWalletTransaction || postWalletTransaction;
  const verified = await verify(reference);
  if (verified.status === "successful" && verified.reference !== reference) {
    throw Object.assign(new Error("Flutterwave reference mismatch."), { code: "PAYMENT_REFERENCE_MISMATCH" });
  }
  const client = await pool.connect();
  let credited = null;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT t.*,u.email,u.full_name FROM vf_wallet_topups t JOIN vf_users u ON u.id=t.user_id WHERE t.payment_reference=$1 AND t.provider='flutterwave' FOR UPDATE OF t",
      [reference]
    );
    if (!found.rowCount) throw Object.assign(new Error("Payment not found."), { code: "PAYMENT_NOT_FOUND" });
    const topup = found.rows[0];
    const next = nextStatus(verified, topup);
    const alreadyPaid = topup.status === "paid";
    if (!alreadyPaid) {
      await client.query(
        "UPDATE vf_wallet_topups SET status=$2, provider_status=$3, transaction_reference=$4, provider_response=COALESCE(provider_response,'{}'::jsonb) || $5::jsonb, verified_at=NOW(), updated_at=NOW() WHERE id=$1",
        [topup.id, next, verified.status, verified.transactionId,
          JSON.stringify({ status: verified.status, amountMinor: verified.amountMinor, currency: verified.currency, flwRef: verified.flwRef })]
      );
    }
    const newMismatch = next === "amount_mismatch" && !alreadyPaid && topup.status !== "amount_mismatch";
    if (next === "paid" && !alreadyPaid) {
      await credit(client, {
        userId: topup.user_id,
        amountMinor: Number(topup.wallet_amount_minor),
        type: "deposit",
        referenceType: "wallet_topup",
        referenceId: topup.id,
        description: "Flutterwave wallet deposit",
        metadata: { paymentReference: reference, flutterwaveTransactionId: verified.transactionId }
      });
      credited = topup;
    }
    const account = await client.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1", [topup.user_id]);
    await client.query("COMMIT");
    if (newMismatch && !deps.skipNotifications) {
      // Paid, but not the amount this top-up asked for: nothing is credited automatically.
      await sendAdminTelegram([
        "⚠️ VERIFYFLOW — FLUTTERWAVE AMOUNT MISMATCH",
        "",
        "Customer: " + (topup.full_name || "") + " <" + topup.email + ">",
        "Expected: " + topup.payment_currency + " " + (Number(topup.payment_amount_minor) / 100).toFixed(2),
        "Received: " + verified.currency + " " + (Number(verified.amountMinor) / 100).toFixed(2),
        "Reference: " + reference,
        "",
        "The wallet was NOT credited. Check Flutterwave and credit or refund the customer manually."
      ].join("\n")).catch(() => false);
    }
    if (credited && !deps.skipNotifications) {
      queueDepositEmail(credited, "Flutterwave (card, bank transfer or USSD)");
      await notifyWalletDeposit(credited, "Flutterwave").catch(() => {});
    }
    return {
      paymentReference: reference,
      status: alreadyPaid ? "paid" : next,
      providerStatus: verified.status,
      walletBalanceMinor: Number(account.rows[0]?.balance_minor || 0)
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { verifyAndApplyFlutterwavePayment, nextStatus };
