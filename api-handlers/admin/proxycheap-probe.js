"use strict";
// Admin-only diagnostic. Never returns API credentials.
const { getSessionUser, sendJson } = require("../../lib/auth");
const pc = require("../../lib/proxycheap");
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  try {
    const user = await getSessionUser(req);
    const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    if (!allowed.includes(String(user.email || "").toLowerCase())) return sendJson(res, 403, { ok: false, error: "Not authorized." });
    const raw = await pc.call("GET", "v2/order?withMetadata=true");
    return sendJson(res, 200, { ok: true, configured: true, serviceCount: Array.isArray(raw) ? raw.length : Array.isArray(raw?.items) ? raw.items.length : null });
  } catch (e) {
    console.error("[admin/proxycheap-probe]", e.code || e.message);
    return sendJson(res, 503, { ok: false, error: e.code || "PROXYCHEAP_PROBE_FAILED" });
  }
};
