"use strict";
// GET  /api/admin/bank-transfers → recent direct bank transfers (waiting ones first)
// POST /api/admin/bank-transfers {ref, action:"confirm"|"reject"} → credit the wallet, or mark as not received
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { settleBankTransfer } = require("../../lib/bank-transfer");

function admins() { return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean); }

module.exports = async function handler(req, res, deps = {}) {
  if (req.method !== "GET" && req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  try {
    const user = await (deps.getSessionUser || getSessionUser)(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    const allow = deps.admins || admins();
    if (!allow.length) return sendJson(res, 503, { ok: false, error: "Admin access is not configured." });
    if (!allow.includes(String(user.email || "").toLowerCase())) return sendJson(res, 403, { ok: false, error: "You do not have admin access." });
    const pool = deps.pool || getPool();
    if (req.method === "POST") {
      if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
      const body = await readJson(req).catch(() => ({}));
      const ref = String(body.ref || "");
      if (!/^VFWALLET_[A-F0-9]{24}$/.test(ref)) return sendJson(res, 400, { ok: false, error: "Payment not found." });
      const result = await settleBankTransfer(ref, String(body.action || ""), user.email, deps);
      return sendJson(res, 200, { ok: true, ...result });
    }
    const rows = await pool.query(
      "SELECT t.payment_reference,t.transaction_reference AS code,t.payment_amount_minor,t.wallet_amount_minor,t.status,t.provider_status,t.created_at,t.updated_at,u.email,u.full_name " +
      "FROM vf_wallet_topups t JOIN vf_users u ON u.id=t.user_id WHERE t.provider='banktransfer' AND t.created_at > NOW() - INTERVAL '30 days' " +
      "ORDER BY (t.status='pending' AND t.provider_status='CUSTOMER_MARKED_SENT') DESC, t.created_at DESC LIMIT 200"
    );
    return sendJson(res, 200, { ok: true, transfers: rows.rows.map(r => ({
      paymentReference: r.payment_reference, code: r.code, amountKobo: Number(r.payment_amount_minor), walletAmountMinor: Number(r.wallet_amount_minor),
      status: r.status, customerMarkedSent: r.provider_status === "CUSTOMER_MARKED_SENT", decision: r.provider_status,
      createdAt: r.created_at, updatedAt: r.updated_at, email: r.email, name: r.full_name
    })) });
  } catch (error) {
    console.error("[admin/bank-transfers]", error.code || error.message);
    const status = error.code === "PAYMENT_NOT_FOUND" || error.code === "BAD_ACTION" ? 400 : 503;
    return sendJson(res, status, { ok: false, error: status === 400 ? error.message : "Bank transfers are temporarily unavailable." });
  }
};
