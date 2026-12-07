"use strict";

const WALLET_USD_MINIMUM_MINOR = 500;            // $5: crypto (NOWPayments has its own per-coin minimums)
const WALLET_USD_MAXIMUM_MINOR = 100000;         // $1,000 per deposit, every method
const NGN_WALLET_MINIMUM_KOBO = 100000;          // ₦1,000 minimum for Flutterwave NGN checkout
// Retain legacy provider IDs here for historical validation compatibility; the wallet deposit API only accepts Flutterwave and NOWPayments.
const NGN_METHODS = ["squad", "flutterwave", "zenithpay", "banktransfer"];

const isNgnMethod = method => NGN_METHODS.includes(String(method || "").toLowerCase());

// USD-denominated amounts: Crypto and Flutterwave checkout outside Nigeria.
function validateWalletFundingAmount(amountMinor, paymentMethod) {
  const amount = Number(amountMinor);
  const method = String(paymentMethod || "").toLowerCase();
  const ngn = isNgnMethod(method);
  const minimum = method === "flutterwave" ? 100 : ngn ? 1 : WALLET_USD_MINIMUM_MINOR;
  if (!Number.isSafeInteger(amount) || amount < minimum || amount > WALLET_USD_MAXIMUM_MINOR) {
    return {
      ok: false,
      code: "WALLET_AMOUNT_INVALID",
      minimumAmountMinor: minimum,
      message: ngn
        ? method === "flutterwave"
          ? "Flutterwave deposits must be between $1 and $1,000 per deposit (or at least ₦1,000 when paying in Naira)."
          : "Legacy Naira-provider deposits must be between ₦1,000 and $1,000 per deposit."
        : method === "flutterwave"
          ? "Flutterwave deposits must be between $1 and $1,000 per deposit."
          : "Crypto deposits must be between $5 and $1,000 per deposit."
    };
  }
  return { ok: true, minimumAmountMinor: minimum };
}

// Naira payments: the customer pays exactly the Naira entered (whole Naira, at least ₦1,000) and the wallet
// is credited with its dollar value at today's rate, rounded down to the cent.
function walletCentsForNaira(amountKobo, usdNgnRate) {
  const kobo = Number(amountKobo), rate = Number(usdNgnRate);
  if (!Number.isSafeInteger(kobo) || kobo <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.floor(kobo / rate);
}

function validateNairaFunding(amountKobo, usdNgnRate) {
  const kobo = Number(amountKobo);
  if (!Number.isSafeInteger(kobo) || kobo % 100 !== 0) {
    return { ok: false, code: "WALLET_AMOUNT_INVALID", message: "Enter a whole Naira amount." };
  }
  if (kobo < NGN_WALLET_MINIMUM_KOBO) {
    return { ok: false, code: "WALLET_NGN_MINIMUM", minimumKobo: NGN_WALLET_MINIMUM_KOBO, message: "The minimum deposit is ₦1,000." };
  }
  const walletAmountMinor = walletCentsForNaira(kobo, usdNgnRate);
  if (walletAmountMinor < 1) return { ok: false, code: "FX_RATE_UNAVAILABLE", message: "Naira payments are temporarily unavailable." };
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
  validateNairaFunding
};
