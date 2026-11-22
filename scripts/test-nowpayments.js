"use strict";
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { verifyIpnSignature } = require("../lib/nowpayments");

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
console.log("NOWPayments IPN signature tests passed.");
