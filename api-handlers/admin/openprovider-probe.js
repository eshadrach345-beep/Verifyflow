"use strict";

const { getSessionUser, sendJson } = require("../../lib/auth");
const openprovider = require("../../lib/openprovider");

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

    openprovider.configuration();
    openprovider.baseUrl();
    const inventory = await openprovider.request("GET", "mailcow/domains/list", {
      query: { limit: 1, offset: 0 }
    });
    const validShape = Array.isArray(inventory?.results);
    return sendJson(res, 200, {
      ok: true,
      authenticated: true,
      inventoryReadable: validShape,
      sampleCount: validShape ? inventory.results.length : null,
      note: "Read-only Openprovider authentication and Mailcow inventory probe. No domain, mailbox, order, or DNS changes were made."
    });
  } catch (error) {
    console.error("[admin/openprovider-probe]", error.code || "OPENPROVIDER_PROBE_FAILED");
    return sendJson(res, 503, {
      ok: false,
      authenticated: error.code !== "OPENPROVIDER_NOT_CONFIGURED",
      error: error.code || "OPENPROVIDER_PROBE_FAILED",
      note: "No supplier purchase or mailbox provisioning was attempted."
    });
  }
};
