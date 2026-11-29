"use strict";

function paidCheckoutGateReason(env = process.env) {
  if (String(env.VERIFYFLOW_LIVE_ORDERS_ENABLED || "").trim() !== "true") {
    return "Wallet deposits are paused until VerifyFlow product checkout is enabled.";
  }
  if (String(env.VERIFYFLOW_POLICIES_REVIEWED || "").trim() !== "true") {
    return "Wallet deposits are paused until the Terms, Privacy Policy and Acceptable Use Policy have been reviewed.";
  }
  if (
    String(env.VERIFYFLOW_VAT_ENABLED || "").trim() !== "true" ||
    String(env.VERIFYFLOW_VAT_REGISTERED || "").trim() !== "true" ||
    String(env.VERIFYFLOW_TAX_SETUP_CONFIRMED || "").trim() !== "true" ||
    String(env.VERIFYFLOW_VAT_COUNTRY || "").trim().toUpperCase() !== "NG" ||
    String(env.VERIFYFLOW_VAT_RATE || "").trim() !== "0.075" ||
    !String(env.VERIFYFLOW_TAX_ID || "").trim() ||
    !String(env.VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER || "").trim() ||
    !String(env.VERIFYFLOW_LEGAL_BUSINESS_NAME || "").trim() ||
    !String(env.VERIFYFLOW_BUSINESS_ADDRESS || "").trim()
  ) {
    return "Wallet deposits are paused until EMPLA's VAT registration, tax ID, business registration number and tax-invoice settings are complete and reviewed.";
  }
  return null;
}

module.exports = { paidCheckoutGateReason };
