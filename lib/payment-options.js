"use strict";
// Payment methods by visitor location. Vercel adds the visitor's country (from
// their IP address) to every request as x-vercel-ip-country. Visitors in
// Nigeria get every Squad channel; visitors elsewhere get card and crypto only.
// If the country cannot be detected, all methods stay available.
const ALL_SQUAD_CHANNELS = ["card", "bank", "ussd", "transfer"];

function visitorCountry(req) {
  const value = String(req?.headers?.["x-vercel-ip-country"] || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(value) ? value : null;
}

function paymentOptionsFor(country) {
  const nigeria = !country || country === "NG";
  return {
    country: country || null,
    nigeria,
    squadChannels: nigeria ? ALL_SQUAD_CHANNELS.slice() : ["card"],
    methods: nigeria ? ["squad", "nowpayments"] : ["card", "nowpayments"]
  };
}

module.exports = { visitorCountry, paymentOptionsFor, ALL_SQUAD_CHANNELS };
