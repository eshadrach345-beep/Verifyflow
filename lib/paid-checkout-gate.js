"use strict";

function paidCheckoutGateReason(env = process.env) {
  if (String(env.VERIFYFLOW_LIVE_ORDERS_ENABLED || "").trim() !== "true") {
    return "Wallet deposits are paused until VerifyFlow product checkout is enabled.";
  }
  if (String(env.VERIFYFLOW_POLICIES_REVIEWED || "").trim() !== "true") {
    return "Wallet deposits are paused until the Terms, Privacy Policy and Acceptable Use Policy have been reviewed.";
  }
  const vatRegistered = String(env.VERIFYFLOW_VAT_REGISTERED || "").trim().toLowerCase() === "true";
  if (vatRegistered) {
    if (
      String(env.VERIFYFLOW_VAT_ENABLED || "").trim().toLowerCase() !== "true" ||
      String(env.VERIFYFLOW_TAX_SETUP_CONFIRMED || "").trim().toLowerCase() !== "true" ||
      String(env.VERIFYFLOW_VAT_COUNTRY || "").trim().toUpperCase() !== "NG" ||
      String(env.VERIFYFLOW_VAT_RATE || "").trim() !== "0.075" ||
      !String(env.VERIFYFLOW_TAX_ID || "").trim() ||
      !String(env.VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER || "").trim()
    ) {
      return "Wallet deposits are paused until the registered VAT business tax details and tax-invoice settings are complete and reviewed.";
    }
  } else if (String(env.VERIFYFLOW_VAT_ENABLED || "").trim().toLowerCase() === "true") {
    return "VAT collection cannot be enabled while the business is configured as not VAT-registered.";
  }
  if (!String(env.VERIFYFLOW_LEGAL_BUSINESS_NAME || "").trim() ||
      !String(env.VERIFYFLOW_BUSINESS_ADDRESS || "").trim()) {
    return "Wallet deposits are paused until the business identity and address are configured.";
  }
  return null;
}

module.exports = { paidCheckoutGateReason };
