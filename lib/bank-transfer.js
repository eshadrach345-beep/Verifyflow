"use strict";
// Direct bank transfer into VerifyFlow's own account (no payment provider).
// The customer sees the account details, the exact Naira amount and a payment code, pays from their bank app
// and taps "I've sent it". The owner gets a Telegram alert and confirms the money arrived in the admin page;
// only then is the wallet credited (once, inside a locked transaction).
const { randomInt } = require("node:crypto");
const { getPool } = require("./auth");
const { postWalletTransaction } = require("./wallet");
const { sendAdminTelegram, notifyWalletDeposit } = require("./telegram");
const { queueDepositEmail } = require("./customer-emails");

// Shown at checkout. Override with VERIFYFLOW_BANK_NAME / _ACCOUNT_NUMBER / _ACCOUNT_NAME; VERIFYFLOW_BANK_TRANSFER_ENABLED=false hides it.
const DEFAULT_ACCOUNT = { bankName: "Moniepoint MFB", accountNumber: "7010984750", accountName: "Ezekiel Shadrach" };

function bankTransferAccount(env = process.env) {
  if (String(env.VERIFYFLOW_BANK_TRANSFER_ENABLED || "").trim().toLowerCase() === "false") return null;
  const account = {
    bankName: String(env.VERIFYFLOW_BANK_NAME || DEFAULT_ACCOUNT.bankName).trim(),
    accountNumber: String(env.VERIFYFLOW_BANK_ACCOUNT_NUMBER || DEFAULT_ACCOUNT.accountNumber).replace(/\D/g, ""),
    accountName: String(env.VERIFYFLOW_BANK_ACCOUNT_NAME || DEFAULT_ACCOUNT.accountName).trim()
  };
  return account.bankName && /^\d{10}$/.test(account.accountNumber) && account.accountName ? account : null;
}

const bankTransferEnabled = (env = process.env) => !!bankTransferAccount(env);

// "VF-7K3Q9M": easy to read out and type into a transfer narration (no 0/O, 1/I).
const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function transferCode() {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return "VF-" + s;
}

const naira = kobo => "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = cents => "$" + (Number(cents) / 100).toFixed(2);

// What the customer's payment page shows. Only the owner of the top-up may see it.
async function transferDetails(reference, userId, deps = {}) {
  const pool = deps.pool || getPool();
  const r = await pool.query(
    "SELECT payment_reference,payment_amount_minor,wallet_amount_minor,status,provider_status,transaction_reference,provider_response,created_at FROM vf_wallet_topups WHERE payment_reference=$1 AND user_id=$2 AND provider='banktransfer' LIMIT 1",
    [reference, userId]
  );
  if (!r.rowCount) return null;
  const t = r.rows[0];
  const saved = t.provider_response?.bankTransfer || {};
  return {
    paymentReference: t.payment_reference,
    code: t.transaction_reference,
    amountKobo: Number(t.payment_amount_minor),
    walletAmountMinor: Number(t.wallet_amount_minor),
    status: t.status,
    customerMarkedSent: t.provider_status === "CUSTOMER_MARKED_SENT" || !!saved.markedSentAt,
    bankName: saved.bankName, accountNumber: saved.accountNumber, accountName: saved.accountName,
    createdAt: t.created_at
  };
}

// The customer says they have paid: tell the owner (once).
async function markTransferSent(reference, user, deps = {}) {
  const pool = deps.pool || getPool();
  const r = await pool.query(
    "UPDATE vf_wallet_topups SET provider_status='CUSTOMER_MARKED_SENT', provider_response=COALESCE(provider_response,'{}'::jsonb) || jsonb_build_object('bankTransfer', COALESCE(provider_response->'bankTransfer','{}'::jsonb) || jsonb_build_object('markedSentAt', to_jsonb(NOW()))), updated_at=NOW() " +
    "WHERE payment_reference=$1 AND user_id=$2 AND provider='banktransfer' AND status='pending' AND COALESCE(provider_status,'') <> 'CUSTOMER_MARKED_SENT' RETURNING payment_amount_minor,wallet_amount_minor,transaction_reference",
    [reference, user.id]
  );
  if (!r.rowCount) return { notified: false };
  const t = r.rows[0];
  const base = require("./public-url").publicAppUrl();
  const send = deps.sendAdminTelegram || sendAdminTelegram;
  // Make sure Telegram replies (/confirm, /reject) reach the site.
  if (!deps.sendAdminTelegram) require("./support-telegram").ensureTelegramWebhook().catch(() => {});
  await send([
    "🏦 VERIFYFLOW — BANK TRANSFER TO CHECK",
    "",
    "Customer: " + (user.full_name || "") + " <" + user.email + ">",
    "Amount: " + naira(t.payment_amount_minor) + " (wallet " + usd(t.wallet_amount_minor) + ")",
    "Payment code: " + t.transaction_reference,
    "",
    "Ref: " + reference,
    "",
    "Check your Moniepoint account, then reply to this message with /confirm (credits the wallet) or /reject (money not received).",
    "Or use the admin page: " + base + "/admin.html#bank-transfers"
  ].join("\n")).catch(() => false);
  return { notified: true };
}

// Owner confirms (credits the wallet once) or rejects (no money arrived).
async function settleBankTransfer(reference, action, adminEmail, deps = {}) {
  if (action !== "confirm" && action !== "reject") throw Object.assign(new Error("Choose confirm or reject."), { code: "BAD_ACTION" });
  const pool = deps.pool || getPool();
  const credit = deps.postWalletTransaction || postWalletTransaction;
  const client = await pool.connect();
  let credited = null;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT t.*,u.email,u.full_name FROM vf_wallet_topups t JOIN vf_users u ON u.id=t.user_id WHERE t.payment_reference=$1 AND t.provider='banktransfer' FOR UPDATE OF t",
      [reference]
    );
    if (!found.rowCount) throw Object.assign(new Error("Transfer not found."), { code: "PAYMENT_NOT_FOUND" });
    const topup = found.rows[0];
    if (topup.status === "paid") {
      await client.query("COMMIT");
      return { status: "paid", alreadyDone: true };
    }
    if (action === "reject") {
      await client.query(
        "UPDATE vf_wallet_topups SET status='failed', provider_status='REJECTED_BY_ADMIN', provider_response=COALESCE(provider_response,'{}'::jsonb) || $2::jsonb, updated_at=NOW() WHERE id=$1",
        [topup.id, JSON.stringify({ bankTransferDecision: { action, by: adminEmail, at: new Date().toISOString() } })]
      );
      await client.query("COMMIT");
      return { status: "failed" };
    }
    await client.query(
      "UPDATE vf_wallet_topups SET status='paid', provider_status='CONFIRMED_BY_ADMIN', verified_at=NOW(), provider_response=COALESCE(provider_response,'{}'::jsonb) || $2::jsonb, updated_at=NOW() WHERE id=$1",
      [topup.id, JSON.stringify({ bankTransferDecision: { action, by: adminEmail, at: new Date().toISOString() } })]
    );
    await credit(client, {
      userId: topup.user_id,
      amountMinor: Number(topup.wallet_amount_minor),
      type: "deposit",
      referenceType: "wallet_topup",
      referenceId: topup.id,
      description: "Bank transfer wallet deposit",
      metadata: { paymentReference: reference, transferCode: topup.transaction_reference, confirmedBy: adminEmail }
    });
    credited = topup;
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  if (credited && !deps.skipNotifications) {
    queueDepositEmail(credited, "Bank transfer");
    await notifyWalletDeposit(credited, "Bank transfer").catch(() => {});
  }
  return { status: "paid" };
}

module.exports = { bankTransferAccount, bankTransferEnabled, transferCode, transferDetails, markTransferSent, settleBankTransfer, DEFAULT_ACCOUNT };
