"use strict";
const assert = require("node:assert/strict");
const {
  WALLET_USD_MINIMUM_MINOR,
  WALLET_USD_MAXIMUM_MINOR,
  NGN_WALLET_MINIMUM_KOBO,
  isNgnMethod,
  validateWalletFundingAmount,
  walletCentsForNaira,
  validateNairaFunding
} = require("../lib/wallet-funding-rules");

// Crypto: $5 to $1,000
assert.equal(WALLET_USD_MINIMUM_MINOR, 500);
assert.equal(WALLET_USD_MAXIMUM_MINOR, 100000);
assert.equal(validateWalletFundingAmount(500, "nowpayments").ok, true);
assert.equal(validateWalletFundingAmount(499, "nowpayments").code, "WALLET_AMOUNT_INVALID");
assert.equal(validateWalletFundingAmount(100000, "nowpayments").ok, true);
assert.equal(validateWalletFundingAmount(100001, "nowpayments").ok, false);
assert.equal(validateWalletFundingAmount(1.5, "nowpayments").ok, false);

// Naira methods (Squad, Flutterwave): minimum ₦1,000
assert.equal(NGN_WALLET_MINIMUM_KOBO, 100000);
assert.equal(isNgnMethod("squad"), true);
assert.equal(isNgnMethod("flutterwave"), true);
assert.equal(isNgnMethod("nowpayments"), false);
assert.equal(validateWalletFundingAmount(100, "squad").ok, true, "dollar links for Naira methods are checked against ₦1,000 after conversion");
assert.equal(validateNairaFunding(100000, 1480).ok, true, "₦1,000 is allowed");
assert.equal(validateNairaFunding(100000, 1480).walletAmountMinor, 67, "₦1,000 at ₦1,480/$ credits $0.67 (rounded down)");
assert.equal(validateNairaFunding(99900, 1480).code, "WALLET_NGN_MINIMUM", "₦999 is below the minimum");
assert.equal(validateNairaFunding(100050, 1480).ok, false, "whole Naira only");
assert.equal(validateNairaFunding(148000000, 1480).ok, true, "₦1,480,000 = exactly $1,000");
assert.equal(validateNairaFunding(148150000, 1480).ok, false, "above $1,000 is refused");
assert.equal(validateNairaFunding(100000, 0).ok, false, "no rate, no payment");
assert.equal(walletCentsForNaira(1480000, 1480), 1000, "₦14,800 at ₦1,480/$ = $10.00");
console.log("Wallet funding rules passed: ₦1,000 minimum for Naira payments, $5 for crypto, $1,000 cap.");
