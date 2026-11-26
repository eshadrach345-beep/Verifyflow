"use strict";

const { sendJson } = require("../../lib/auth");
const { processCloudzyRenewals } = require("../../lib/cloudzy-renewals");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  const secret = String(process.env.CRON_SECRET || "").trim();
  const authorization = String(req.headers?.authorization || "");
  if (!secret || authorization !== "Bearer " + secret) {
    return sendJson(res, 401, { ok: false, error: "Unauthorized." });
  }
  if (process.env.VERIFYFLOW_CLOUDZY_ENABLED !== "true" || process.env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED !== "true") {
    return sendJson(res, 503, { ok: false, error: "Cloudzy renewal management is not enabled." });
  }
  try {
    const summary = await processCloudzyRenewals();
    return sendJson(res, 200, { ok: true, summary });
  } catch (error) {
    console.error("[cloudzy/renewal-cron]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Cloudzy renewals could not be processed." });
  }
};
