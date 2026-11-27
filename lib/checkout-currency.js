"use strict";

/**
 * VerifyFlow's wallet ledger and every Squad wallet top-up are USD-denominated.
 * Country is retained as billing context only; it never changes the payment
 * currency or the amount sent to Squad.
 */
function getCheckoutAmount(usdAmountMinor, billingCountry) {
  if (!Number.isSafeInteger(usdAmountMinor) || usdAmountMinor <= 0) {
    const error = new Error("A valid USD selling price is required.");
    error.code = "CHECKOUT_AMOUNT_INVALID";
    throw error;
  }

  const country = String(billingCountry || "").trim();
  if (!country) {
    const error = new Error("A billing country is required.");
    error.code = "CHECKOUT_BILLING_COUNTRY_REQUIRED";
    throw error;
  }

  return {
    currency: "USD",
    amountMinor: usdAmountMinor,
    usdAmountMinor,
    usdNgnRate: null
  };
}

module.exports = { getCheckoutAmount };
