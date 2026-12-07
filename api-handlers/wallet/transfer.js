"use strict";
// GET  /api/wallet/transfer?ref=VFWALLET_…  → the account, amount, code and status of the customer's own transfer
// POST /api/wallet/transfer {ref, action:"sent"} → the customer says they have paid (the owner is alerted)
const { getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { transferDetails, markTransferSent } = require("../../lib/bank-transfer");

module.exports = async function handler(req, res, deps = {}) {
  if (req.method !== "GET" && req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  try {
    const user = await (deps.getSessionUser || getSessionUser)(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    let ref;
    if (req.method === "POST") {
      if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
      const body = await readJson(req).catch(() => ({}));
      ref = String(body.ref || "");
      if (body.action !== "sent") return sendJson(res, 400, { ok: false, error: "Unknown action." });
      if (!/^VFWALLET_[A-F0-9]{24}$/.test(ref)) return sendJson(res, 400, { ok: false, error: "Payment not found." });
      await markTransferSent(ref, user, deps);
    } else {
      ref = String((req.query && req.query.ref) || new URL(req.url, "http://x").searchParams.get("ref") || "");
      if (!/^VFWALLET_[A-F0-9]{24}$/.test(ref)) return sendJson(res, 400, { ok: false, error: "Payment not found." });
    }
    const details = await transferDetails(ref, user.id, deps);
    if (!details) return sendJson(res, 404, { ok: false, error: "Payment not found." });
    return sendJson(res, 200, { ok: true, transfer: details });
  } catch (error) {
    console.error("[wallet/transfer]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Payment details are temporarily unavailable. Please try again." });
  }
};
