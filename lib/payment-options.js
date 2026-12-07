"use strict";
// Payment methods by visitor location. Vercel adds the visitor's country (from
// their IP address) to every request as x-vercel-ip-country. Visitors in
// Nigeria get every Squad channel; visitors elsewhere get card and crypto only.
// If the country cannot be detected, all methods stay available.
const ALL_SQUAD_CHANNELS = ["card", "bank", "ussd", "transfer"];
const { flutterwaveConfigured } = require("./flutterwave");
const { zenithpayConfigured } = require("./zenithpay");
const { bankTransferEnabled } = require("./bank-transfer");

function visitorCountry(req) {
  const value = String(req?.headers?.["x-vercel-ip-country"] || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(value) ? value : null;
}

// VERIFYFLOW_SQUAD_PAUSED=true hides Squad / card everywhere (for example while
// the Squad account is waiting for approval) so customers pay with crypto.
function squadPaused(env = process.env) {
  return String(env.VERIFYFLOW_SQUAD_PAUSED || "").trim().toLowerCase() === "true";
}

// ZenithPay is switched off by default (unreliable); VERIFYFLOW_ZENITHPAY_ENABLED=true offers it again.
// Payments already started with ZenithPay are still confirmed by its webhook either way.
function zenithpayOffered(env = process.env) {
  return zenithpayConfigured(env) && String(env.VERIFYFLOW_ZENITHPAY_ENABLED || "").trim().toLowerCase() === "true";
}

function paymentOptionsFor(country, env = process.env) {
  const nigeria = !country || country === "NG";
  const paused = squadPaused(env);
  // Flutterwave appears once FLUTTERWAVE_SECRET_KEY and FLUTTERWAVE_SECRET_HASH are set, whether or not Squad is paused.
  const flutterwave = flutterwaveConfigured(env);
  // When switched on, ZenithPay bank transfer is offered whatever the IP country: it needs a Nigerian
  // bank account, not a Nigerian IP, and many Nigerian customers browse through a VPN (which hides their country).
  const zenithpay = zenithpayOffered(env);
  const squadMethods = paused ? [] : nigeria ? ["squad"] : ["card"];
  // Direct transfer into VerifyFlow's own bank account: offered whatever the IP country (it needs a Nigerian bank app, not a Nigerian IP).
  const bankTransfer = bankTransferEnabled(env);
  return {
    country: country || null,
    nigeria,
    squadPaused: paused,
    flutterwaveEnabled: flutterwave,
    zenithpayEnabled: zenithpay,
    bankTransferEnabled: bankTransfer,
    squadChannels: nigeria ? ALL_SQUAD_CHANNELS.slice() : ["card"],
    methods: [...(bankTransfer ? ["banktransfer"] : []), ...(zenithpay ? ["zenithpay"] : []), ...(flutterwave ? ["flutterwave"] : []), ...squadMethods, "nowpayments"]
  };
}

module.exports = { visitorCountry, paymentOptionsFor, squadPaused, zenithpayOffered, ALL_SQUAD_CHANNELS };
