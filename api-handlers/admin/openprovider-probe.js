"use strict";

const { getSessionUser, sendJson } = require("../../lib/auth");
const openprovider = require("../../lib/openprovider");
const businessEmail = require("../../lib/business-email");

function isAdmin(user) {
  const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.email && allowed.includes(String(user.email).toLowerCase()));
}

async function probeBrandedWebmail() {
  const url = businessEmail.webmailUrl();
  if (!url) return { configured: false, reachable: false, status: null };
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: { Accept: "text/html" },
      signal: AbortSignal.timeout(8000)
    });
    return {
      configured: true,
      reachable: response.status >= 200 && response.status < 400,
      status: Number(response.status) || null
    };
  } catch {
    return { configured: true, reachable: false, status: null };
  }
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
    const [inventory, webmail] = await Promise.all([
      openprovider.request("GET", "mailcow/domains/list", {
        query: { limit: 1, offset: 0 }
      }),
      probeBrandedWebmail()
    ]);
    const validShape = Array.isArray(inventory?.results);
    return sendJson(res, 200, {
      ok: true,
      authenticated: true,
      inventoryReadable: validShape,
      sampleCount: validShape ? inventory.results.length : null,
      webmailHttpsReachable: webmail.reachable,
      webmailHttpStatus: webmail.status,
      webmailUrlConfigured: webmail.configured,
      readyForCustomerMailboxTest: validShape && webmail.reachable,
      mailboxProvisioningTested: false,
      sendReceiveTested: false,
      note: "Read-only Openprovider authentication, Mailcow inventory and branded webmail HTTPS probe. No domain, mailbox, supplier order, or DNS changes were made. A real mailbox login and send/receive test is still required before enabling checkout."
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
