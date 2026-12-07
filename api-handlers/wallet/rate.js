"use strict";
// Payment options for this visitor: the USD -> NGN rate used for Squad top-ups
// and which methods to show (Nigeria: Squad with every channel + crypto;
// elsewhere, by IP: card + crypto).
const { sendJson } = require("../../lib/auth");
const { getUsdNgnRate } = require("../../lib/fx");
const { visitorCountry, paymentOptionsFor } = require("../../lib/payment-options");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  const options = paymentOptionsFor(visitorCountry(req));
  let usdNgnRate = null;
  try { usdNgnRate = (await getUsdNgnRate()).rate; }
  catch (error) { console.error("[wallet/rate]", error.code || "FX_RATE_UNAVAILABLE"); }
  return sendJson(res, 200, { ok: true, base: "USD", currency: "NGN", usdNgnRate, ...options });
};
