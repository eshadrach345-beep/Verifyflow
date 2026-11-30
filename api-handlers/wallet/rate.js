"use strict";
// Public USD -> NGN rate used for Naira wallet top-ups, so customers see the
// Naira amount before they are sent to Squad.
const { sendJson } = require("../../lib/auth");
const { getUsdNgnRate } = require("../../lib/fx");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  try {
    const fx = await getUsdNgnRate();
    return sendJson(res, 200, { ok: true, base: "USD", currency: "NGN", usdNgnRate: fx.rate });
  } catch (error) {
    console.error("[wallet/rate]", error.code || "FX_RATE_UNAVAILABLE");
    return sendJson(res, 503, { ok: false, error: "The Naira rate is temporarily unavailable." });
  }
};
