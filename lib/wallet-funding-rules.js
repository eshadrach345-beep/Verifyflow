"use strict";

const WALLET_USD_MINIMUM_MINOR = 100;            // $1 for every method (NOWPayments may still need more for some coins)
const WALLET_USD_MAXIMUM_MINOR = 100000;         // $1,000 per deposit, every method
const NGN_WALLET_MINIMUM_KOBO = 100;             // Naira payments: the wallet credit must reach $1 (checked below)
const NGN_METHODS = ["squad", "flutterwave", "zenithpay", "banktransfer"]; // methods charged in Naira

const isNgnMethod = method => NGN_METHODS.includes(String(method || "").toLowerCase());

// Dollar amounts (crypto, and older Naira-method links that still send dollars).
function validateWalletFundingAmount(amountMinor, paymentMethod) {
  const amount = Number(amountMinor);
  const ngn = isNgnMethod(paymentMethod);
  const minimum = WALLET_USD_MINIMUM_MINOR;
  if (!Number.isSafeInteger(amount) || amount < minimum || amount > WALLET_USD_MAXIMUM_MINOR) {
    return {
      ok: false,
      code: "WALLET_AMOUNT_INVALID",
      minimumAmountMinor: minimum,
      message: ngn
        ? "Deposits must be between $1 and $1,000 per deposit."
        : "Crypto deposits must be between $1 and $1,000 per deposit."
    };
  }
  return { ok: true, minimumAmountMinor: minimum };
}

// Naira payments: the customer pays exactly the Naira entered (whole Naira, worth at least $1) and the wallet
// is credited with its dollar value at today's rate, rounded down to the cent.
function walletCentsForNaira(amountKobo, usdNgnRate) {
  const kobo = Number(amountKobo), rate = Number(usdNgnRate);
  if (!Number.isSafeInteger(kobo) || kobo <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.floor(kobo / rate);
}

// The smallest whole-Naira amount (rounded up to ₦10) whose wallet credit reaches $1.
function minimumNairaKobo(usdNgnRate) {
  const rate = Number(usdNgnRate);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Math.ceil(rate * WALLET_USD_MINIMUM_MINOR / 1000) * 1000;
}

function validateNairaFunding(amountKobo, usdNgnRate) {
  const kobo = Number(amountKobo);
  if (!Number.isSafeInteger(kobo) || kobo % 100 !== 0) {
    return { ok: false, code: "WALLET_AMOUNT_INVALID", message: "Enter a whole Naira amount." };
  }
  const walletAmountMinor = walletCentsForNaira(kobo, usdNgnRate);
  if (!(Number(usdNgnRate) > 0)) return { ok: false, code: "FX_RATE_UNAVAILABLE", message: "Naira payments are temporarily unavailable." };
  if (walletAmountMinor < WALLET_USD_MINIMUM_MINOR) {
    const minimumKobo = minimumNairaKobo(usdNgnRate);
    return { ok: false, code: "WALLET_NGN_MINIMUM", minimumKobo, message: "The minimum deposit is ₦" + (minimumKobo / 100).toLocaleString("en-NG") + " ($1)." };
  }
  if (walletAmountMinor > WALLET_USD_MAXIMUM_MINOR) {
    return { ok: false, code: "WALLET_AMOUNT_INVALID", message: "The maximum is $1,000 per deposit." };
  }
  return { ok: true, walletAmountMinor };
}

module.exports = {
  WALLET_USD_MINIMUM_MINOR,
  WALLET_USD_MAXIMUM_MINOR,
  NGN_WALLET_MINIMUM_KOBO,
  NGN_METHODS,
  isNgnMethod,
  validateWalletFundingAmount,
  walletCentsForNaira,
  validateNairaFunding,
  minimumNairaKobo
};
