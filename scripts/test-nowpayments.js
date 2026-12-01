"use strict";
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { verifyIpnSignature } = require("../lib/nowpayments");
const webhookSource = ["api-handlers/payments/nowpayments-webhook.js", "lib/nowpayments-apply.js"].map(f => require("node:fs").readFileSync(f, "utf8")).join("\n");
const nowpaymentsSource = require("node:fs").readFileSync("lib/nowpayments.js", "utf8");
const walletSource = require("node:fs").readFileSync("lib/wallet.js", "utf8");
const depositSource = require("node:fs").readFileSync("api-handlers/wallet/deposit.js", "utf8");
const paymentReturnSource = require("node:fs").readFileSync("payment-return.html", "utf8");

process.env.NOWPAYMENTS_IPN_SECRET = "verifyflow-test-ipn-secret";
const payload = {
  payment_id: 12345,
  payment_status: "finished",
  order_id: "VFWALLET_0123456789ABCDEF01234567",
  price_amount: 10,
  price_currency: "usd",
  fee: { serviceFee: 0, withdrawalFee: 0, depositFee: 0, currency: "btc" }
};
function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") return Object.keys(value).sort().reduce((out, key) => {
    out[key] = sortDeep(value[key]); return out;
  }, {});
  return value;
}
const signature = createHmac("sha512", process.env.NOWPAYMENTS_IPN_SECRET)
  .update(JSON.stringify(sortDeep(payload))).digest("hex");
assert.equal(verifyIpnSignature(payload, signature), true);
assert.equal(verifyIpnSignature(payload, signature.toUpperCase()), true);
assert.equal(verifyIpnSignature(payload, "0".repeat(128)), false);
assert.equal(verifyIpnSignature(payload, ""), false);
assert.ok(nowpaymentsSource.includes("signal: AbortSignal.timeout(15000)"),
  "NOWPayments invoice creation must time out instead of hanging a wallet checkout");
assert.ok(webhookSource.includes('type: "reversal"'));
assert.ok(webhookSource.includes('referenceType: "wallet_topup_reversal"'));
assert.ok(webhookSource.includes('topup.status === "paid"'));
assert.ok(webhookSource.includes("status='reversed'"));
assert.ok(webhookSource.includes("payment_reversed"));
assert.ok(walletSource.includes("ON CONFLICT (user_id, reference_type, reference_id) DO NOTHING"));
assert.ok(depositSource.includes("scope: \"wallet-deposit\"") && depositSource.includes("identityLimit: 10"),
  "Wallet deposit initialization must be rate-limited per account and IP");
assert.ok(paymentReturnSource.includes("async function verify(attempt=0)") &&
  paymentReturnSource.includes("window.setTimeout(()=>verify(attempt+1),5000)") &&
  paymentReturnSource.includes("attempt<24"),
  "Pending wallet deposits must automatically poll for provider webhook confirmation");
console.log("NOWPayments IPN signature and refund-reversal safety tests passed.");
