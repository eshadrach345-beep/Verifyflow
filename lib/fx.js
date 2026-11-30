"use strict";
// USD -> NGN rate for Naira wallet top-ups through Squad.
// VERIFYFLOW_USD_NGN_RATE (a fixed rate, e.g. 1600) always wins when set.
// Otherwise the live market rate is fetched and VERIFYFLOW_NGN_RATE_MARGIN_PERCENT
// (default 3) is added so exchange movement and gateway fees are covered.
const { cached } = require("./memo-cache");

const MIN_SANE_RATE = 300;
const MAX_SANE_RATE = 10000;
const DEFAULT_MARGIN_PERCENT = 3;

function rateError(message) {
  const error = new Error(message);
  error.code = "FX_RATE_UNAVAILABLE";
  return error;
}

function marginPercent(env = process.env) {
  const value = Number(env.VERIFYFLOW_NGN_RATE_MARGIN_PERCENT);
  return Number.isFinite(value) && value >= 0 && value <= 25 ? value : DEFAULT_MARGIN_PERCENT;
}

async function fetchMarketRate() {
  const response = await fetch("https://open.er-api.com/v6/latest/USD", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6000)
  });
  const data = await response.json().catch(() => ({}));
  const rate = Number(data?.rates?.NGN);
  if (!response.ok || data?.result !== "success" || !Number.isFinite(rate) || rate < MIN_SANE_RATE || rate > MAX_SANE_RATE) {
    throw rateError("The live USD to NGN rate could not be read.");
  }
  return rate;
}

async function getUsdNgnRate(env = process.env, loadMarketRate = fetchMarketRate) {
  const fixed = Number(env.VERIFYFLOW_USD_NGN_RATE);
  if (String(env.VERIFYFLOW_USD_NGN_RATE || "").trim()) {
    if (!Number.isFinite(fixed) || fixed < MIN_SANE_RATE || fixed > MAX_SANE_RATE) throw rateError("VERIFYFLOW_USD_NGN_RATE is not a valid rate.");
    return { rate: fixed, source: "fixed", marketRate: null, marginPercent: 0 };
  }
  const market = await cached("fx:usd-ngn", { ttlMs: 60 * 60 * 1000, staleMs: 3 * 60 * 60 * 1000, staleOnErrorMs: 24 * 60 * 60 * 1000, failTtlMs: 60 * 1000 }, loadMarketRate);
  if (!Number.isFinite(Number(market))) throw rateError("The live USD to NGN rate is unavailable.");
  const margin = marginPercent(env);
  return { rate: Math.round(Number(market) * (1 + margin / 100) * 100) / 100, source: "market", marketRate: Number(market), marginPercent: margin };
}

// USD cents -> NGN kobo, rounded up to a whole naira.
function usdCentsToNgnKobo(usdCents, rate) {
  const cents = Number(usdCents), value = Number(rate);
  if (!Number.isSafeInteger(cents) || cents <= 0 || !Number.isFinite(value) || value <= 0) throw rateError("A valid amount and rate are required.");
  return Math.ceil((cents * value) / 100) * 100;
}

module.exports = { getUsdNgnRate, usdCentsToNgnKobo, fetchMarketRate, marginPercent };
