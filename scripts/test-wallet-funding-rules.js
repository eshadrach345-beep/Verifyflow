"use strict";
const assert = require("node:assert/strict");
const {
  WALLET_USD_MINIMUM_MINOR,
  WALLET_USD_MAXIMUM_MINOR,
  isNgnMethod,
  validateWalletFundingAmount,
  walletCentsForNaira,
  validateNairaFunding,
  minimumNairaKobo
} = require("../lib/wallet-funding-rules");

// Every method: $1 to $1,000
assert.equal(WALLET_USD_MINIMUM_MINOR, 100);
assert.equal(WALLET_USD_MAXIMUM_MINOR, 100000);
assert.equal(validateWalletFundingAmount(100, "nowpayments").ok, true, "$1 crypto is allowed");
assert.equal(validateWalletFundingAmount(99, "nowpayments").code, "WALLET_AMOUNT_INVALID");
assert.equal(validateWalletFundingAmount(100, "flutterwave").ok, true);
assert.equal(validateWalletFundingAmount(99, "banktransfer").ok, false);
assert.equal(validateWalletFundingAmount(100000, "nowpayments").ok, true);
assert.equal(validateWalletFundingAmount(100001, "nowpayments").ok, false);
assert.equal(validateWalletFundingAmount(1.5, "nowpayments").ok, false);

// Naira methods: the wallet credit must reach $1 (today's rate, rounded up to ₦10)
assert.equal(isNgnMethod("flutterwave"), true);
assert.equal(isNgnMethod("banktransfer"), true);
assert.equal(isNgnMethod("nowpayments"), false);
assert.equal(minimumNairaKobo(1480), 148000, "₦1,480 at ₦1,480/$");
assert.equal(minimumNairaKobo(1483.5), 149000, "₦1,483.50 rounds up to ₦1,490");
assert.equal(validateNairaFunding(148000, 1480).ok, true, "₦1,480 = $1 is allowed");
assert.equal(validateNairaFunding(148000, 1480).walletAmountMinor, 100);
assert.equal(validateNairaFunding(147900, 1480).code, "WALLET_NGN_MINIMUM", "below $1 is refused");
assert.match(validateNairaFunding(100000, 1480).message, /₦1,480 \(\$1\)/);
assert.equal(validateNairaFunding(148050, 1480).ok, false, "whole Naira only");
assert.equal(validateNairaFunding(148000000, 1480).ok, true, "₦1,480,000 = exactly $1,000");
assert.equal(validateNairaFunding(148150000, 1480).ok, false, "above $1,000 is refused");
assert.equal(validateNairaFunding(148000, 0).ok, false, "no rate, no payment");
assert.equal(walletCentsForNaira(1480000, 1480), 1000, "₦14,800 at ₦1,480/$ = $10.00");
console.log("Wallet funding rules passed: $1 minimum for every method, $1,000 cap.");
