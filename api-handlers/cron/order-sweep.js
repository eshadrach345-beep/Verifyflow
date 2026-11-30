"use strict";

const { sendJson } = require("../../lib/auth");
const { sweepStaleSupplierOrders, sweepPendingSquadPayments } = require("../../lib/order-sweeper");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  const secret = String(process.env.CRON_SECRET || "").trim();
  if (!secret || String(req.headers?.authorization || "") !== "Bearer " + secret) {
    return sendJson(res, 401, { ok: false, error: "Unauthorized." });
  }
  if (process.env.VERCEL_ENV === "preview") {
    return sendJson(res, 503, { ok: false, error: "The order sweep runs only on the live deployment." });
  }
  try {
    // Payments first: a newly confirmed payment queues its order for fulfilment.
    let payments = null;
    if (String(process.env.SQUAD_ENVIRONMENT || "").toUpperCase() === "LIVE") {
      try { payments = await sweepPendingSquadPayments(); }
      catch (error) { console.error("[cron/payment-sweep]", error.code || error.message); payments = { error: true }; }
    }
    const summary = await sweepStaleSupplierOrders();
    return sendJson(res, 200, { ok: true, summary, payments });
  } catch (error) {
    console.error("[cron/order-sweep]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "The order sweep could not run." });
  }
};
