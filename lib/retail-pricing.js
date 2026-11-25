"use strict";

function retailPriceCents(costUsdCents, env = process.env) {
  if (!Number.isSafeInteger(costUsdCents) || costUsdCents <= 0) {
    throw new Error("Supplier retail pricing requires a positive USD-cent cost.");
  }
  const percentValue = Number(env.VERIFYFLOW_SMS_MARKUP_PERCENT);
  const minimumValue = Number(env.VERIFYFLOW_SMS_MIN_MARKUP_CENTS);
  const percent = Number.isFinite(percentValue) && percentValue >= 0 && percentValue <= 5000 ? percentValue : 55;
  const minimum = Number.isSafeInteger(minimumValue) && minimumValue >= 0 ? minimumValue : 5;
  const percentage = Math.ceil(costUsdCents * (1 + percent / 100) - 1e-9);
  const normal = Math.max(percentage, costUsdCents + minimum);
  return normal < 100 ? Math.max(percentage, costUsdCents + Math.max(minimum, 70)) : normal;
}

module.exports = { retailPriceCents };
