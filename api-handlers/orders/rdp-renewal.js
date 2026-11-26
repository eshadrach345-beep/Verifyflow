"use strict";

const { getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { setCustomerAutoRenew } = require("../../lib/cloudzy-renewals");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  if (process.env.VERIFYFLOW_CLOUDZY_ENABLED !== "true" || process.env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED !== "true" || !process.env.CRON_SECRET) {
    return sendJson(res, 503, { ok: false, error: "RDP renewals are not enabled yet." });
  }
  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Submit a valid renewal setting." }); }
  if (typeof body.enabled !== "boolean" || !/^[0-9a-f-]{36}$/i.test(String(body.orderId || ""))) {
    return sendJson(res, 400, { ok: false, error: "Choose a valid RDP order and renewal setting." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to manage this RDP server." });
    const result = await setCustomerAutoRenew(String(body.orderId), user.id, body.enabled);
    return sendJson(res, 200, { ok: true, renewal: result });
  } catch (error) {
    if (error.code === "ORDER_NOT_FOUND") return sendJson(res, 404, { ok: false, error: "That RDP order could not be found." });
    if (error.code === "RDP_RENEWAL_WINDOW_CLOSED" || error.code === "RDP_SERVER_NOT_ACTIVE" || error.code === "RDP_RENEWAL_PREVIOUS_ATTEMPT_FAILED") {
      return sendJson(res, 409, { ok: false, error: error.message });
    }
    if (error.code === "RDP_RENEWAL_NOT_READY") return sendJson(res, 409, { ok: false, error: error.message });
    console.error("[cloudzy/renewal-setting]", error.code || "RENEWAL_SETTING_ERROR");
    return sendJson(res, 503, { ok: false, error: "Your RDP renewal setting could not be updated. Please try again." });
  }
};
