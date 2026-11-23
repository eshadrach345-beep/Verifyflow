"use strict";
const { sendJson } = require("../../lib/auth");
const pc = require("../../lib/proxycheap");
module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  try {
    const data = await pc.call("GET", "v2/order?withMetadata=true");
    res.setHeader("Cache-Control", "private, no-store");
    return sendJson(res, 200, { ok: true, currency: "USD", marginPercent: pc.MARGIN_PERCENT, items: pc.applyMargin(data) });
  } catch (e) {
    console.error("[proxies/catalog]", e.code || e.message);
    return sendJson(res, 503, { ok: false, error: e.code === "PROXYCHEAP_NOT_CONFIGURED" ? "Proxies are not available yet." : "Proxy catalogue is temporarily unavailable." });
  }
};
