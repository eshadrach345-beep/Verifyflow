"use strict";

const WALLET_USD_MINIMUM_MINOR = 500;
const WALLET_USD_MAXIMUM_MINOR = 100000;
const SQUAD_WALLET_MINIMUM_MINOR = WALLET_USD_MINIMUM_MINOR;

function validateWalletFundingAmount(amountMinor, paymentMethod) {
  const amount = Number(amountMinor);
  if (!Number.isSafeInteger(amount) || amount < WALLET_USD_MINIMUM_MINOR || amount > WALLET_USD_MAXIMUM_MINOR) {
    return {
      ok: false,
      code: "WALLET_AMOUNT_INVALID",
      minimumAmountMinor: WALLET_USD_MINIMUM_MINOR,
      message: "Wallet funding must be between $5 and $1,000 per deposit."
    };
  }
  const minimumAmountMinor = paymentMethod === "squad"
    ? SQUAD_WALLET_MINIMUM_MINOR
    : WALLET_USD_MINIMUM_MINOR;
  if (amount < minimumAmountMinor) {
    return {
      ok: false,
      code: "WALLET_PROVIDER_MINIMUM",
      minimumAmountMinor,
      message: "Wallet funding must be at least $5 with either payment method."
    };
  }
  return { ok: true, minimumAmountMinor };
}

module.exports = {
  WALLET_USD_MINIMUM_MINOR,
  WALLET_USD_MAXIMUM_MINOR,
  SQUAD_WALLET_MINIMUM_MINOR,
  validateWalletFundingAmount
};
