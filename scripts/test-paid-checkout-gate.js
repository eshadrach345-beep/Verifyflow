"use strict";
const assert = require("node:assert/strict");
const { paidCheckoutGateReason } = require("../lib/paid-checkout-gate");

const ready = {
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  VERIFYFLOW_POLICIES_REVIEWED: "true",
  VERIFYFLOW_VAT_ENABLED: "true",
  VERIFYFLOW_VAT_REGISTERED: "true",
  VERIFYFLOW_TAX_SETUP_CONFIRMED: "true",
  VERIFYFLOW_VAT_COUNTRY: "NG",
  VERIFYFLOW_VAT_RATE: "0.075",
  VERIFYFLOW_TAX_ID: "TIN-TEST",
  VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER: "BN-TEST",
  VERIFYFLOW_LEGAL_BUSINESS_NAME: "EMPLA",
  VERIFYFLOW_BUSINESS_ADDRESS: "Lagos, Nigeria"
};

assert.equal(paidCheckoutGateReason(ready), null);
assert.match(paidCheckoutGateReason({ ...ready, VERIFYFLOW_POLICIES_REVIEWED: "false" }), /Policies.*reviewed/i);
assert.match(paidCheckoutGateReason({ ...ready, VERIFYFLOW_TAX_ID: "" }), /tax ID.*business registration number/i);
assert.match(paidCheckoutGateReason({ ...ready, VERIFYFLOW_TAX_SETUP_CONFIRMED: "false" }), /VAT registration/i);
assert.match(paidCheckoutGateReason({ ...ready, VERIFYFLOW_LIVE_ORDERS_ENABLED: "false" }), /product checkout is enabled/i);

const depositHandler = require("node:fs").readFileSync(require.resolve("../api-handlers/wallet/deposit"), "utf8");
assert.match(depositHandler, /paidCheckoutGateReason\(process\.env\)/);
console.log("Paid checkout funding gate tests passed.");
