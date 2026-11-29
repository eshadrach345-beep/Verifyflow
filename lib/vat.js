"use strict";

const { normalizeCountryName } = require("./countries");

const NIGERIA_VAT_RATE = 0.075;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function invoiceBusinessDetails(env) {
  const details = {
    supplierName: String(env.VERIFYFLOW_LEGAL_BUSINESS_NAME || "").trim(),
    supplierAddress: String(env.VERIFYFLOW_BUSINESS_ADDRESS || "").trim(),
    supplierTaxId: String(env.VERIFYFLOW_TAX_ID || "").trim(),
    supplierRegistrationNumber: String(env.VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER || "").trim()
  };
  if (!details.supplierName || !details.supplierAddress ||
      !details.supplierTaxId || !details.supplierRegistrationNumber) {
    throw fail(
      "VAT_INVOICE_CONFIGURATION_REQUIRED",
      "VerifyFlow cannot issue the required tax invoice until the registered business TIN and business registration number are configured."
    );
  }
  return details;
}

function calculateVat(subtotalMinor, billingCountry, exportServiceConfirmed = false, env = process.env) {
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor <= 0) {
    throw fail("VAT_SUBTOTAL_INVALID", "A valid pre-tax retail amount is required.");
  }

  const country = normalizeCountryName(billingCountry);
  if (!country) {
    throw fail("VAT_COUNTRY_REQUIRED", "Choose a valid billing country from the supported country list.");
  }

  const isNigeria = country === "Nigeria";
  const enabled = String(env.VERIFYFLOW_VAT_ENABLED || "").trim().toLowerCase() === "true";
  const registered = String(env.VERIFYFLOW_VAT_REGISTERED || "").trim().toLowerCase() === "true";
  const taxCountry = String(env.VERIFYFLOW_VAT_COUNTRY || "NG").trim().toUpperCase();
  const configuredRate = String(env.VERIFYFLOW_VAT_RATE || "0.075").trim();

  const ownerTaxReviewConfirmed = String(env.VERIFYFLOW_TAX_SETUP_CONFIRMED || "").trim().toLowerCase() === "true";
  if (!enabled || !registered || !ownerTaxReviewConfirmed || taxCountry !== "NG" || configuredRate !== "0.075") {
    throw fail(
      "VAT_SETUP_INCOMPLETE",
      "VerifyFlow's Nigerian VAT settings are not fully configured. Checkout has been stopped so tax is not silently omitted."
    );
  }

  const invoiceDetails = invoiceBusinessDetails(env);
  let rate = 0;
  let vatMinor = 0;
  let taxStatus = "export_zero_rated_ng";

  if (isNigeria) {
    rate = NIGERIA_VAT_RATE;
    vatMinor = Math.round(subtotalMinor * 750 / 10000);
    taxStatus = "standard_rated_ng";
  } else if (exportServiceConfirmed !== true) {
    throw fail(
      "EXPORT_SERVICE_DECLARATION_REQUIRED",
      "For a non-Nigerian country, confirm that the recipient is a non-resident person outside Nigeria and the service is supplied to that person outside Nigeria, not to a Nigerian permanent establishment."
    );
  }

  return {
    subtotalMinor,
    rate,
    vatMinor,
    totalUsdMinor: subtotalMinor + vatMinor,
    currency: "USD",
    taxCountry: "NG",
    billingCountry: isNigeria ? "Nigeria" : country,
    taxStatus,
    exportServiceConfirmed: !isNigeria && exportServiceConfirmed === true,
    invoiceDetails
  };
}

module.exports = { calculateVat, NIGERIA_VAT_RATE };
