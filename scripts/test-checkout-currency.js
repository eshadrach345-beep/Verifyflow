"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { getCheckoutAmount } = require("../lib/checkout-currency");

const countryCases = [
  "Nigeria", "United States", "United Kingdom", "Ghana",
  "Kenya", "South Africa", "India", "Canada", "Australia"
];
for (const country of countryCases) {
  for (const env of [
    {},
    { SQUAD_INTERNATIONAL_ENABLED: "false", VERIFYFLOW_USD_NGN_RATE: "1400" },
    { SQUAD_INTERNATIONAL_ENABLED: "true", VERIFYFLOW_USD_NGN_RATE: "2500" }
  ]) {
    assert.deepEqual(
      getCheckoutAmount(1234, country, env),
      { currency: "USD", amountMinor: 1234, usdAmountMinor: 1234, usdNgnRate: null },
      country + " must be charged in USD without exchange conversion"
    );
  }
}

assert.throws(
  () => getCheckoutAmount(100, "", {}),
  error => error.code === "CHECKOUT_BILLING_COUNTRY_REQUIRED"
);
assert.throws(
  () => getCheckoutAmount(0, "Nigeria", {}),
  error => error.code === "CHECKOUT_AMOUNT_INVALID"
);

const depositSource = fs.readFileSync(
  path.join(__dirname, "../api-handlers/wallet/deposit.js"), "utf8"
);
assert.ok(depositSource.includes("currency:checkout.currency"));
assert.ok(!depositSource.includes('checkout.currency!=="NGN"'));
assert.ok(!depositSource.includes("Squad wallet deposits currently require NGN"));

console.log("Squad wallet deposit currency tests passed (USD for every billing country; no NGN conversion).");
