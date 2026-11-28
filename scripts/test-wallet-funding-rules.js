"use strict";
const assert = require("node:assert/strict");
const {
  WALLET_USD_MINIMUM_MINOR,
  WALLET_USD_MAXIMUM_MINOR,
  SQUAD_WALLET_MINIMUM_MINOR,
  validateWalletFundingAmount
} = require("../lib/wallet-funding-rules");

assert.equal(WALLET_USD_MINIMUM_MINOR, 500);
assert.equal(SQUAD_WALLET_MINIMUM_MINOR, 1000);
assert.equal(WALLET_USD_MAXIMUM_MINOR, 100000);
assert.equal(validateWalletFundingAmount(500, "nowpayments").ok, true);
assert.equal(validateWalletFundingAmount(999, "nowpayments").ok, true);
assert.equal(validateWalletFundingAmount(500, "squad").ok, false);
assert.equal(validateWalletFundingAmount(500, "squad").minimumAmountMinor, 1000);
assert.match(validateWalletFundingAmount(500, "squad").message, /choose Crypto/i);
assert.equal(validateWalletFundingAmount(1000, "squad").ok, true);
assert.equal(validateWalletFundingAmount(100000, "nowpayments").ok, true);
assert.equal(validateWalletFundingAmount(100001, "nowpayments").ok, false);
assert.equal(validateWalletFundingAmount(499, "nowpayments").code, "WALLET_AMOUNT_INVALID");
assert.equal(validateWalletFundingAmount(1.5, "squad").ok, false);
console.log("Wallet funding rules passed: $5 Crypto minimum, $10 Squad minimum, $1,000 cap.");
