"use strict";

function pricingError(code) {
  const error = new Error("OTP pricing is temporarily unavailable.");
  error.code = code;
  error.status = 503;
  return error;
}

// All amounts are USD cents. Under $1 cost: add $1 profit.
// At or above $1: apply a 100% markup. Used by both catalogue and checkout.
function otpRetailPriceCents(costUsdCents) {
  if (!Number.isSafeInteger(costUsdCents) || costUsdCents <= 0) {
    throw pricingError("OTP_PRICE_INVALID");
  }
  return costUsdCents < 100 ? costUsdCents + 100 : costUsdCents * 2;
}

module.exports = { otpRetailPriceCents };
