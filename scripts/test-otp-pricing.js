"use strict";

const assert = require("node:assert/strict");
const { otpRetailPriceCents } = require("../lib/otp-pricing");

assert.equal(otpRetailPriceCents(50, { VERIFYFLOW_USD_NGN_RATE: "1400" }), 125);
assert.equal(otpRetailPriceCents(10, { VERIFYFLOW_USD_NGN_RATE: "1400" }), 82);
assert.equal(otpRetailPriceCents(99, { VERIFYFLOW_USD_NGN_RATE: "1400" }), 248);
assert.equal(otpRetailPriceCents(100, { VERIFYFLOW_USD_NGN_RATE: "1400" }), 250);
assert.equal(otpRetailPriceCents(10, { VERIFYFLOW_USD_NGN_RATE: "1400.5" }), 82);
assert.throws(
  () => otpRetailPriceCents(10, {}),
  error => error.code === "OTP_USD_NGN_RATE_MISSING" && error.status === 503
);
assert.throws(
  () => otpRetailPriceCents(10, { VERIFYFLOW_USD_NGN_RATE: "0" }),
  error => error.code === "OTP_USD_NGN_RATE_INVALID" && error.status === 503
);
assert.throws(() => otpRetailPriceCents(0, { VERIFYFLOW_USD_NGN_RATE: "1400" }),
  error => error.code === "OTP_PRICE_INVALID");
console.log("Generic FiveSIM OTP pricing tests passed (markup, minimum NGN profit and strict FX validation).");
