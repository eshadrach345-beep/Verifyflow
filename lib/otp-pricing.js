"use strict";

function pricingError(code) {
  const error = new Error("OTP pricing is temporarily unavailable.");
  error.code = code;
  error.status = 503;
  return error;
}

function otpRetailPriceCents(costUsdCents, env = process.env) {
  if (!Number.isSafeInteger(costUsdCents) || costUsdCents <= 0) {
    throw pricingError("OTP_PRICE_INVALID");
  }
  const rawRate = String(env.VERIFYFLOW_USD_NGN_RATE || "").trim();
  const fxValue = Number(rawRate);
  if (!/^[0-9]+(?:\\.[0-9]{1,4})?$/.test(rawRate) ||
      !Number.isFinite(fxValue) || fxValue < 1 || fxValue > 100000) {
    throw pricingError(rawRate ? "OTP_USD_NGN_RATE_INVALID" : "OTP_USD_NGN_RATE_MISSING");
  }
  const minimumProfitUsdCents = Math.max(1, Math.ceil(100000 / fxValue - 1e-9));
  return Math.max(
    Math.ceil(costUsdCents * 2.5 - 1e-9),
    costUsdCents + minimumProfitUsdCents
  );
}

module.exports = { otpRetailPriceCents };
