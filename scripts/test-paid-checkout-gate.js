"use strict";
const assert = require("node:assert/strict");
const { paidCheckoutGateReason } = require("../lib/paid-checkout-gate");

const base = {
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  VERIFYFLOW_POLICIES_REVIEWED: "true",
  VERIFYFLOW_VAT_ENABLED: "false",
  VERIFYFLOW_VAT_REGISTERED: "false",
  VERIFYFLOW_LEGAL_BUSINESS_NAME: "EMPLA (Eloquent Marketplace)",
  VERIFYFLOW_BUSINESS_ADDRESS: "Elepe Royal Estate, Aga, Ikorodu, Lagos, Nigeria"
};
assert.equal(paidCheckoutGateReason(base), null);
assert.match(paidCheckoutGateReason({ ...base, VERIFYFLOW_POLICIES_REVIEWED: "false" }), /Terms.*Privacy Policy.*Acceptable Use Policy.*reviewed/i);
assert.match(paidCheckoutGateReason({ ...base, VERIFYFLOW_VAT_ENABLED: "true" }), /not VAT-registered/i);
assert.match(paidCheckoutGateReason({ ...base, VERIFYFLOW_LEGAL_BUSINESS_NAME: "" }), /business identity/i);

const registered = {
  ...base, VERIFYFLOW_VAT_ENABLED: "true", VERIFYFLOW_VAT_REGISTERED: "true",
  VERIFYFLOW_TAX_SETUP_CONFIRMED: "true", VERIFYFLOW_VAT_COUNTRY: "NG",
  VERIFYFLOW_VAT_RATE: "0.075", VERIFYFLOW_TAX_ID: "TIN-TEST",
  VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER: "BN-TEST"
};
assert.equal(paidCheckoutGateReason(registered), null);
assert.match(paidCheckoutGateReason({ ...registered, VERIFYFLOW_TAX_ID: "" }), /registered VAT business tax details/i);

const depositHandler = require("node:fs").readFileSync(require.resolve("../api-handlers/wallet/deposit"), "utf8");
assert.match(depositHandler, /paidCheckoutGateReason\(process\.env\)/);
console.log("Paid checkout funding gate tests passed.");
