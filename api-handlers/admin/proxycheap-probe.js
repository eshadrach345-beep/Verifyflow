"use strict";

const { getSessionUser, sendJson } = require("../../lib/auth");
const pc = require("../../lib/proxycheap");

function isAdmin(user) {
  const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.email && allowed.includes(String(user.email).toLowerCase()));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    if (!isAdmin(user)) return sendJson(res, 403, { ok: false, error: "Not authorized." });
    const [servicesResponse, balanceResponse] = await Promise.all([pc.getServices(), pc.getBalance()]);
    const services = Array.isArray(servicesResponse) ? servicesResponse
      : Array.isArray(servicesResponse?.items) ? servicesResponse.items
      : Array.isArray(servicesResponse?.services) ? servicesResponse.services : [];
    const balance = Number(balanceResponse?.balance);
    return sendJson(res, 200, {
      ok: true, configured: true, serviceCount: services.length,
      balance: Number.isFinite(balance) ? balance : null,
      currency: String(balanceResponse?.currency || "USD").toUpperCase()
    });
  } catch (error) {
    console.error("[admin/proxycheap-probe]", error.code || "PROXYCHEAP_PROBE_FAILED");
    return sendJson(res, 503, { ok: false, configured: error.code !== "PROXYCHEAP_NOT_CONFIGURED", error: error.code || "PROXYCHEAP_PROBE_FAILED" });
  }
};
