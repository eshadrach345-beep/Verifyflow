"use strict";
// Wallet funding intentionally exposes only Flutterwave and Crypto (NOWPayments).
const { flutterwaveConfigured } = require("./flutterwave");

function visitorCountry(req) {
  const value = String(req?.headers?.["x-vercel-ip-country"] || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(value) ? value : null;
}

function paymentOptionsFor(country, env = process.env) {
  const nigeria = !country || country === "NG";
  const flutterwave = flutterwaveConfigured(env);
  return {
    country: country || null,
    nigeria,
    squadPaused: true,
    flutterwaveEnabled: flutterwave,
    zenithpayEnabled: false,
    bankTransferEnabled: false,
    squadChannels: [],
    methods: [...(flutterwave ? ["flutterwave"] : []), "nowpayments"]
  };
}

module.exports = { visitorCountry, paymentOptionsFor, squadPaused: () => true, zenithpayOffered: () => false, ALL_SQUAD_CHANNELS: [] };
