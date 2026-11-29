"use strict";

const { normalizeCountryName } = require("./countries");
const NIGERIA_VAT_RATE = 0.075;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function calculateVat(subtotalMinor, billingCountry, exportServiceConfirmed = false, env = process.env) {
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor <= 0) {
    throw fail("VAT_SUBTOTAL_INVALID", "A valid retail amount is required.");
  }
  const country = normalizeCountryName(billingCountry);
  if (!country) throw fail("VAT_COUNTRY_REQUIRED", "Choose a valid billing country from the supported country list.");

  const isNigeria = country === "Nigeria";
  const registered = String(env.VERIFYFLOW_VAT_REGISTERED || "").trim().toLowerCase() === "true";
  const enabled = String(env.VERIFYFLOW_VAT_ENABLED || "").trim().toLowerCase() === "true";
  const supplierName = String(env.VERIFYFLOW_LEGAL_BUSINESS_NAME || "").trim();
  const supplierAddress = String(env.VERIFYFLOW_BUSINESS_ADDRESS || "").trim();
  if (!supplierName || !supplierAddress) {
    throw fail("INVOICE_BUSINESS_CONFIGURATION_REQUIRED", "Business name and address must be configured before checkout.");
  }

  if (!registered) {
    if (enabled) throw fail("VAT_CONFIGURATION_CONFLICT", "VAT collection is enabled for a business configured as not VAT-registered.");
    return {
      subtotalMinor, rate: 0, vatMinor: 0, totalUsdMinor: subtotalMinor,
      currency: "USD", taxCountry: "NG", billingCountry: isNigeria ? "Nigeria" : country,
      taxStatus: "not_vat_registered", exportServiceConfirmed: false,
      invoiceDetails: {
        supplierName, supplierAddress, supplierTaxId: null, supplierRegistrationNumber: null
      }
    };
  }

  const ownerTaxReviewConfirmed = String(env.VERIFYFLOW_TAX_SETUP_CONFIRMED || "").trim().toLowerCase() === "true";
  const taxCountry = String(env.VERIFYFLOW_VAT_COUNTRY || "NG").trim().toUpperCase();
  const configuredRate = String(env.VERIFYFLOW_VAT_RATE || "0.075").trim();
  if (!enabled || !ownerTaxReviewConfirmed || taxCountry !== "NG" || configuredRate !== "0.075") {
    throw fail("VAT_SETUP_INCOMPLETE", "Nigerian VAT settings are incomplete. Checkout has been stopped so tax is not silently omitted.");
  }
  const supplierTaxId = String(env.VERIFYFLOW_TAX_ID || "").trim();
  const supplierRegistrationNumber = String(env.VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER || "").trim();
  if (!supplierTaxId || !supplierRegistrationNumber) {
    throw fail("VAT_INVOICE_CONFIGURATION_REQUIRED", "The registered business tax ID and registration number are required for a VAT invoice.");
  }
  let rate = 0, vatMinor = 0, taxStatus = "export_zero_rated_ng";
  if (isNigeria) {
    rate = NIGERIA_VAT_RATE;
    vatMinor = Math.round(subtotalMinor * 750 / 10000);
    taxStatus = "standard_rated_ng";
  } else if (exportServiceConfirmed !== true) {
    throw fail("EXPORT_SERVICE_DECLARATION_REQUIRED", "Confirm the applicable exported-service declaration before continuing.");
  }
  return {
    subtotalMinor, rate, vatMinor, totalUsdMinor: subtotalMinor + vatMinor,
    currency: "USD", taxCountry: "NG", billingCountry: isNigeria ? "Nigeria" : country,
    taxStatus, exportServiceConfirmed: !isNigeria && exportServiceConfirmed === true,
    invoiceDetails: { supplierName, supplierAddress, supplierTaxId, supplierRegistrationNumber }
  };
}

module.exports = { calculateVat, NIGERIA_VAT_RATE };
