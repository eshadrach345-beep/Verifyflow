"use strict";
const assert = require("node:assert/strict");
const { calculateVat } = require("../lib/vat");
const disabled = { VERIFYFLOW_VAT_ENABLED: "false", VERIFYFLOW_VAT_REGISTERED: "true" };
assert.deepEqual(calculateVat(10000, disabled), {
  subtotalMinor: 10000, rate: 0, vatMinor: 0, totalUsdMinor: 10000,
  currency: "USD", taxStatus: "not_assessed"
});
assert.throws(() => calculateVat(10000, {
  VERIFYFLOW_VAT_ENABLED: "true", VERIFYFLOW_VAT_REGISTERED: "true"
}), error => error.code === "VAT_JURISDICTION_REQUIRED");
assert.throws(() => calculateVat(0, disabled), error => error.code === "VAT_SUBTOTAL_INVALID");
const fs = require("node:fs");
const catalogSource = fs.readFileSync(require.resolve("../api-handlers/catalog"), "utf8");
const checkoutSource = fs.readFileSync(require.resolve("../dashboard-checkout.js"), "utf8");
assert.match(catalogSource, /not currently calculating or collecting VAT or other transaction taxes at checkout/i);
assert.match(checkoutSource, /not currently calculated or collected at checkout/i);
assert.doesNotMatch(checkoutSource, /confirms the server-side price and applicable tax before payment/i);
console.log("VAT safety tests passed.");
