"use strict";

const { getSessionUser, sendJson } = require("../../lib/auth");
const telegram = require("../../lib/telegram");

function isAdmin(user) {
  const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.email && allowed.includes(String(user.email).toLowerCase()));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    if (!isAdmin(user)) return sendJson(res, 403, { ok: false, error: "Not authorized." });
    if (!telegram.isConfigured()) {
      return sendJson(res, 503, { ok: false, error: "TELEGRAM_NOT_CONFIGURED" });
    }
    const delivered = await telegram.sendAdminTelegram(
      "✅ VERIFYFLOW — TELEGRAM CONNECTION TEST\n\nAdmin notification delivery is working."
    );
    if (!delivered) return sendJson(res, 502, { ok: false, error: "TELEGRAM_DELIVERY_FAILED" });
    return sendJson(res, 200, { ok: true, delivered: true });
  } catch (error) {
    console.error("[admin/telegram-test]", error.code || "TELEGRAM_TEST_FAILED");
    return sendJson(res, 503, { ok: false, error: "TELEGRAM_TEST_FAILED" });
  }
};
