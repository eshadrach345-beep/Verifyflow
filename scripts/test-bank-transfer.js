"use strict";
// Legacy direct bank-transfer settlement helpers remain tested, but this provider is no longer offered to customers.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const stub = (rel, exports) => { const file = path.resolve(__dirname, "..", rel); require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
const credits = [];
const telegrams = [];
stub("lib/auth.js", { getPool: () => { throw new Error("tests pass their own pool"); }, sendJson: (res, s, b) => { res.statusCode = s; res.body = b; return res; } });
stub("lib/wallet.js", { postWalletTransaction: async (client, input) => { credits.push(input); return { applied: true }; } });
stub("lib/telegram.js", { notifyWalletDeposit: async () => {}, sendAdminTelegram: async m => { telegrams.push(m); return true; } });
stub("lib/customer-emails.js", { queueDepositEmail: () => {} });

const bt = require("../lib/bank-transfer");
const { paymentOptionsFor } = require("../lib/payment-options");
const { isNgnMethod } = require("../lib/wallet-funding-rules");

// Account
assert.deepEqual(bt.bankTransferAccount({}), { bankName: "Moniepoint MFB", accountNumber: "7010984750", accountName: "Ezekiel Shadrach" });
assert.equal(bt.bankTransferAccount({ VERIFYFLOW_BANK_TRANSFER_ENABLED: "false" }), null, "can be switched off");
assert.equal(bt.bankTransferAccount({ VERIFYFLOW_BANK_ACCOUNT_NUMBER: "123" }), null, "a bad account number hides it");
assert.ok(!paymentOptionsFor("NG", {}).methods.includes("banktransfer"), "direct bank transfer is not a customer payment option");
assert.deepEqual(paymentOptionsFor("NG", {}).methods, ["nowpayments"], "only Crypto is listed when Flutterwave is not configured");
assert.equal(paymentOptionsFor("US", {}).bankTransferEnabled, false, "direct bank transfer remains disabled for every country");
assert.ok(isNgnMethod("banktransfer"));
for (let i = 0; i < 200; i++) assert.match(bt.transferCode(), /^VF-[2-9A-HJ-NP-Z]{6}$/);

// Migration file and inline SQL stay the same
assert.equal(require("../lib/bank-transfer-schema").SQL, fs.readFileSync(path.join(__dirname, "..", "db", "migrations", "041_bank_transfer_payment_provider.sql"), "utf8"));

// A tiny fake database for one top-up
function fakePool(row) {
  const state = { row: { ...row } };
  const run = async (sql, params) => {
    if (/^UPDATE vf_wallet_topups SET provider_status='CUSTOMER_MARKED_SENT'/.test(sql)) {
      if (state.row.status !== "pending" || state.row.provider_status === "CUSTOMER_MARKED_SENT" || params[1] !== state.row.user_id) return { rowCount: 0, rows: [] };
      state.row.provider_status = "CUSTOMER_MARKED_SENT";
      return { rowCount: 1, rows: [state.row] };
    }
    if (/FOR UPDATE OF t/.test(sql)) return { rowCount: 1, rows: [{ ...state.row, email: "c@x.com", full_name: "Customer" }] };
    if (/SET status='paid'/.test(sql)) { state.row.status = "paid"; return { rowCount: 1 }; }
    if (/SET status='failed'/.test(sql)) { state.row.status = "failed"; return { rowCount: 1 }; }
    return { rowCount: 0, rows: [] };
  };
  return { state, query: run, connect: async () => ({ query: run, release() {} }) };
}
const base = { id: 7, user_id: 3, payment_reference: "VFWALLET_" + "A".repeat(24), payment_amount_minor: 1550000, wallet_amount_minor: 1000, status: "pending", provider_status: null, transaction_reference: "VF-ABCDEF" };

(async () => {
  // "I've sent it" alerts the owner once
  const p1 = fakePool(base);
  const user = { id: 3, email: "c@x.com", full_name: "Customer" };
  assert.deepEqual(await bt.markTransferSent(base.payment_reference, user, { pool: p1 }), { notified: true });
  assert.equal(telegrams.length, 1);
  assert.match(telegrams[0], /₦15,500\.00/);
  assert.match(telegrams[0], /VF-ABCDEF/);
  assert.deepEqual(await bt.markTransferSent(base.payment_reference, user, { pool: p1 }), { notified: false }, "second tap: no second alert");
  assert.deepEqual(await bt.markTransferSent(base.payment_reference, { ...user, id: 99 }, { pool: fakePool(base) }), { notified: false }, "someone else's transfer");

  // Confirm credits the wallet exactly once
  const p2 = fakePool(base);
  assert.equal((await bt.settleBankTransfer(base.payment_reference, "confirm", "admin@x.com", { pool: p2, skipNotifications: true })).status, "paid");
  assert.equal(credits.length, 1);
  assert.equal(credits[0].amountMinor, 1000);
  assert.equal(credits[0].userId, 3);
  const again = await bt.settleBankTransfer(base.payment_reference, "confirm", "admin@x.com", { pool: p2, skipNotifications: true });
  assert.equal(again.alreadyDone, true);
  assert.equal(credits.length, 1, "confirming twice never credits twice");
  const late = await bt.settleBankTransfer(base.payment_reference, "reject", "admin@x.com", { pool: p2, skipNotifications: true });
  assert.equal(late.status, "paid", "a credited transfer cannot be rejected afterwards");

  // Reject never credits
  const p3 = fakePool(base);
  assert.equal((await bt.settleBankTransfer(base.payment_reference, "reject", "admin@x.com", { pool: p3 })).status, "failed");
  assert.equal(credits.length, 1);
  await assert.rejects(bt.settleBankTransfer(base.payment_reference, "maybe", "a", { pool: p3 }), /confirm or reject/);

  console.log("bank transfer: all checks passed");
})().catch(e => { console.error(e); process.exit(1); });
