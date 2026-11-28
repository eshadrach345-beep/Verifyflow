"use strict";

const { getSessionUser, sendJson } = require("../../lib/auth");
const pc = require("../../lib/proxycheap");

function isAdmin(user) {
  const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.email && allowed.includes(String(user.email).toLowerCase()));
}

function serviceRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.services)) return payload.services;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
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
    // The authenticated services request is the primary connectivity check.
    // Balance is an additional diagnostic; a balance-endpoint error must not
    // falsely mark valid API credentials as disconnected.
    const raw = await pc.getServices();
    let account = null;
    let balanceErrorCode = null;
    try {
      account = await pc.getBalance();
    } catch (balanceError) {
      balanceErrorCode = String(balanceError?.code || "PROXYCHEAP_BALANCE_UNAVAILABLE").slice(0, 80);
    }
    const balance = Number(account?.balance);
    return sendJson(res, 200, {
      ok: true, configured: true, authenticated: true,
      serviceCount: serviceRows(raw).length,
      balance: Number.isFinite(balance) ? balance : null,
      balanceAvailable: Number.isFinite(balance),
      ...(balanceErrorCode ? { balanceErrorCode } : {}),
      currency: null,
      note: "The authenticated catalogue request succeeded. Balance is optional and is shown only when its endpoint returns a numeric value."
    });
  } catch (error) {
    console.error("[admin/proxycheap-probe]", error.code || "PROXYCHEAP_PROBE_FAILED");
    return sendJson(res, 503, {
      ok: false, configured: error.code !== "PROXYCHEAP_NOT_CONFIGURED",
      error: error.code || "PROXYCHEAP_PROBE_FAILED"
    });
  }
};
