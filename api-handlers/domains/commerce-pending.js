"use strict";

const { sendJson } = require("../../lib/auth");

// The Dynadot catalogue is live-read-only until the Dynadot wallet/order lifecycle
// and sandbox reconciliation are complete. Never fall back to the legacy NameSilo
// handlers, which could charge a customer against a different registrar.
module.exports = async function domainCommercePending(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  return sendJson(res, 503, {
    ok: false,
    code: "DYNADOT_COMMERCE_PENDING",
    error: "Domain registration, transfer and renewal checkout will open after Dynadot sandbox and wallet-order reconciliation tests are complete."
  });
};
