"use strict";
// Checkout must show exactly the VAT the server charges: zero while the business is not VAT-registered.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { calculateVat } = require("../lib/vat");
const { vatChargedAtCheckout } = require("../api-handlers/catalog");
const base = { VERIFYFLOW_LEGAL_BUSINESS_NAME: "EMPLA", VERIFYFLOW_BUSINESS_ADDRESS: "Lagos" };
const notRegistered = { ...base, VERIFYFLOW_VAT_REGISTERED: "false", VERIFYFLOW_VAT_ENABLED: "false" };
assert.equal(vatChargedAtCheckout(notRegistered), false);
assert.equal(calculateVat(95, "Nigeria", false, notRegistered).vatMinor, 0, "not VAT-registered: server charges no VAT");
assert.equal(calculateVat(95, "Nigeria", false, notRegistered).totalUsdMinor, 95);
const registered = { ...base, VERIFYFLOW_VAT_REGISTERED: "true", VERIFYFLOW_VAT_ENABLED: "true", VERIFYFLOW_TAX_SETUP_CONFIRMED: "true",
  VERIFYFLOW_VAT_COUNTRY: "NG", VERIFYFLOW_VAT_RATE: "0.075", VERIFYFLOW_TAX_ID: "1", VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER: "RC1" };
assert.equal(vatChargedAtCheckout(registered), true);
assert.equal(calculateVat(95, "Nigeria", false, registered).vatMinor, 7, "registered: 7.5% Nigerian VAT");
const checkout = fs.readFileSync(path.join(__dirname, "../dashboard-checkout.js"), "utf8");
assert.ok(checkout.includes("catalogue?.tax?.vatCharged === true"), "checkout follows the server VAT flag");
assert.ok(/if \(!vatChargedAtCheckout\(\)\) \{[\s\S]{0,900}return \{ vat: 0, total: base \};/.test(checkout), "no VAT is added to the estimate or wallet check when VAT is off");
const catalog = fs.readFileSync(path.join(__dirname, "../api-handlers/catalog.js"), "utf8");
assert.ok(catalog.includes("tax: vatChargedAtCheckout()"), "catalogue reports the VAT flag");
console.log("Checkout VAT tests passed (order total shows zero VAT while not VAT-registered; wallet check matches the charge).");
