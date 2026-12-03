"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { calculateVat } = require("../lib/vat");

const configured = {
  VERIFYFLOW_VAT_ENABLED: "true",
  VERIFYFLOW_VAT_REGISTERED: "true",
  VERIFYFLOW_VAT_COUNTRY: "NG",
  VERIFYFLOW_VAT_RATE: "0.075",
  VERIFYFLOW_TAX_SETUP_CONFIRMED: "true",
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
assert.throws(
  () => calculateVat(10000, "Nigeria", false, { ...configured, VERIFYFLOW_TAX_SETUP_CONFIRMED: "false" }),
  error => error.code === "VAT_SETUP_INCOMPLETE"
);
assert.throws(() => calculateVat(0, "Nigeria", false, configured), error => error.code === "VAT_SUBTOTAL_INVALID");
assert.throws(() => calculateVat(10000, "", false, configured), error => error.code === "VAT_COUNTRY_REQUIRED");
assert.throws(() => calculateVat(10000, "Atlantis", true, configured), error => error.code === "VAT_COUNTRY_REQUIRED");
assert.equal(calculateVat(10000, "NG", false, configured).billingCountry, "Nigeria");

const catalogSource = fs.readFileSync(require.resolve("../api-handlers/catalog"), "utf8");
const checkoutSource = fs.readFileSync(require.resolve("../dashboard-checkout.js"), "utf8");
assert.match(checkoutSource, /not VAT-registered/);
const orderSource = fs.readFileSync(require.resolve("../api-handlers/orders/create"), "utf8");
const ordersApiSource = fs.readFileSync(require.resolve("../api-handlers/orders"), "utf8");
const invoiceApiSource = fs.readFileSync(require.resolve("../api-handlers/account/invoice"), "utf8");
const accountSource = fs.readFileSync(require.resolve("../account.html"), "utf8");
const invoicePageSource = fs.readFileSync(require.resolve("../invoice.html"), "utf8");
const routerSource = fs.readFileSync(require.resolve("../api/index"), "utf8");
const migrationSource = fs.readFileSync(require.resolve("../db/migrations/036_vat_invoices_and_builder_usage_index.sql"), "utf8");
assert.match(catalogSource, /Nigeria VAT at 7\.5%/i);
assert.match(checkoutSource, /Nigeria VAT \(7\.5%\)/i);
assert.match(checkoutSource, /exportServiceConfirmed/);
const nonVat = { VERIFYFLOW_VAT_ENABLED: "false", VERIFYFLOW_VAT_REGISTERED: "false", VERIFYFLOW_LEGAL_BUSINESS_NAME: "EMPLA", VERIFYFLOW_BUSINESS_ADDRESS: "Lagos, Nigeria" };
const ordinaryInvoice = calculateVat(10000, "Nigeria", false, nonVat);
assert.equal(ordinaryInvoice.vatMinor, 0);
assert.equal(ordinaryInvoice.totalUsdMinor, 10000);
assert.equal(ordinaryInvoice.taxStatus, "not_vat_registered");
assert.equal(ordinaryInvoice.invoiceDetails.supplierTaxId, null);
assert.equal(calculateVat(10000, "United States", false, nonVat).vatMinor, 0);
assert.throws(() => calculateVat(10000, "Nigeria", false, { ...nonVat, VERIFYFLOW_VAT_ENABLED: "true" }), error => error.code === "VAT_CONFIGURATION_CONFLICT");
assert.match(orderSource, /calculateVat\(quote\.salePriceCents, billingCountry, exportServiceConfirmed\)/);
assert.match(orderSource, /VERIFYFLOW_POLICIES_REVIEWED !== "true"/);
assert.match(orderSource, /INSERT INTO vf_tax_invoices/);
assert.match(orderSource, /nextval\('vf_tax_invoice_number_seq'\)/);
assert.match(ordersApiSource, /AS tax_invoice_number/);
assert.match(invoiceApiSource, /i\.user_id=\$2/);
assert.match(accountSource, /invoice(\.html)?\?orderId=/);
assert.match(invoicePageSource, /Print \/ Save PDF/);
assert.match(invoicePageSource, /Not VAT-registered · no VAT charged/);
assert.match(invoicePageSource, /No VAT charged/);
assert.match(invoicePageSource, /documentTitle=ordinary\?"Invoice"/);
assert.match(routerSource, /"account\/invoice": require\("\.\.\/api-handlers\/account\/invoice"\)/);
assert.match(migrationSource, /CREATE TABLE IF NOT EXISTS vf_tax_invoices/);
const nonVatMigration = fs.readFileSync(require.resolve("../db/migrations/037_non_vat_commercial_invoices.sql"), "utf8");
assert.match(nonVatMigration, /DROP NOT NULL/);
assert.match(nonVatMigration, /not_vat_registered/);
assert.match(migrationSource, /vf_website_builder_usage_project_idx/);
console.log("Nigeria VAT and tax invoice tests passed.");
