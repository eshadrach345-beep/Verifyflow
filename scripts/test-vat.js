"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { calculateVat } = require("../lib/vat");

const configured = {
  VERIFYFLOW_VAT_ENABLED: "true",
  VERIFYFLOW_VAT_REGISTERED: "true",
  VERIFYFLOW_VAT_COUNTRY: "NG",
  VERIFYFLOW_VAT_RATE: "0.075",
  VERIFYFLOW_LEGAL_BUSINESS_NAME: "EMPLA",
  VERIFYFLOW_BUSINESS_ADDRESS: "Elepe Royal Estate, Aga, Ikorodu, Lagos, Nigeria",
  VERIFYFLOW_TAX_ID: "TIN-TEST-123",
  VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER: "BN-TEST-123"
};

assert.deepEqual(calculateVat(10000, "Nigeria", false, configured), {
  subtotalMinor: 10000,
  rate: 0.075,
  vatMinor: 750,
  totalUsdMinor: 10750,
  currency: "USD",
  taxCountry: "NG",
  billingCountry: "Nigeria",
  taxStatus: "standard_rated_ng",
  exportServiceConfirmed: false,
  invoiceDetails: {
    supplierName: "EMPLA",
    supplierAddress: "Elepe Royal Estate, Aga, Ikorodu, Lagos, Nigeria",
    supplierTaxId: "TIN-TEST-123",
    supplierRegistrationNumber: "BN-TEST-123"
  }
});
assert.equal(calculateVat(10000, "Nigeria", false, configured).vatMinor, 750);
assert.equal(calculateVat(1, "Nigeria", false, configured).vatMinor, 0);
assert.equal(calculateVat(10000, "United States", true, configured).vatMinor, 0);
assert.equal(calculateVat(10000, "United States", true, configured).taxStatus, "export_zero_rated_ng");
assert.throws(
  () => calculateVat(10000, "United States", false, configured),
  error => error.code === "EXPORT_SERVICE_DECLARATION_REQUIRED"
);
assert.throws(
  () => calculateVat(10000, "Nigeria", false, { ...configured, VERIFYFLOW_TAX_ID: "" }),
  error => error.code === "VAT_INVOICE_CONFIGURATION_REQUIRED"
);
assert.throws(
  () => calculateVat(10000, "Nigeria", false, { ...configured, VERIFYFLOW_VAT_ENABLED: "false" }),
  error => error.code === "VAT_SETUP_INCOMPLETE"
);
assert.throws(() => calculateVat(0, "Nigeria", false, configured), error => error.code === "VAT_SUBTOTAL_INVALID");
assert.throws(() => calculateVat(10000, "", false, configured), error => error.code === "VAT_COUNTRY_REQUIRED");

const catalogSource = fs.readFileSync(require.resolve("../api-handlers/catalog"), "utf8");
const checkoutSource = fs.readFileSync(require.resolve("../dashboard-checkout.js"), "utf8");
const orderSource = fs.readFileSync(require.resolve("../api-handlers/orders/create"), "utf8");
assert.match(catalogSource, /Nigeria VAT at 7\.5%/i);
assert.match(checkoutSource, /Nigeria VAT \(7\.5%\)/i);
assert.match(checkoutSource, /exportServiceConfirmed/);
assert.match(orderSource, /calculateVat\(quote\.salePriceCents, billingCountry, exportServiceConfirmed\)/);
assert.match(orderSource, /INSERT INTO vf_tax_invoices/);
console.log("Nigeria VAT and tax invoice tests passed.");
