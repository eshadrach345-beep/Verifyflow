"use strict";
const { bankTransferEnabled } = require("./bank-transfer");
function paymentOptionsFor(country, env = process.env) {
  const bankTransfer = bankTransferEnabled(env);
  return {
    country: country || null,
    nigeria: !country || country === "NG",
    bankTransferEnabled: bankTransfer,
    methods: [...(bankTransfer ? ["banktransfer"] : []), "nowpayments"]
  };
}
module.exports = { visitorCountry: req => String(req?.headers?.["x-vercel-ip-country"] || "").trim().toUpperCase() || null, paymentOptionsFor };
