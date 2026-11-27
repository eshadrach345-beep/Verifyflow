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

function describeInventory(data) {
  const isArray = Array.isArray(data);
  const results = data && typeof data === "object" ? data.results : undefined;
  const first = Array.isArray(results) ? results[0] : null;
  const total = data && typeof data === "object" ? Number(data.total) : NaN;
  return {
    dataType: isArray ? "array" : data === null ? "null" : typeof data,
    dataKeys: data && typeof data === "object" && !isArray ? Object.keys(data).slice(0, 20) : [],
    resultsType: Array.isArray(results) ? "array" : results === undefined ? "missing" : results === null ? "null" : typeof results,
    total: Number.isSafeInteger(total) && total >= 0 ? total : null,
    sampleItemKeys: first && typeof first === "object" ? Object.keys(first).slice(0, 20) : []
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }

  let authenticated = false;
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    if (!isAdmin(user)) return sendJson(res, 403, { ok: false, error: "Not authorized." });

    openprovider.configuration();
    openprovider.baseUrl();
    await openprovider.authenticate();
    authenticated = true;

    const [inventory, webmail] = await Promise.all([
      openprovider.request("GET", "mailcow/domains/list", {
        query: { limit: 1, offset: 0 }
      }),
      probeBrandedWebmail()
    ]);
    const validShape = Array.isArray(inventory?.results);
    const liveTestConfirmed = businessEmail.liveTestConfirmed();
    return sendJson(res, 200, {
      ok: true,
      authenticated,
      inventoryReadable: validShape,
      inventoryResponseShape: describeInventory(inventory),
      sampleCount: validShape ? inventory.results.length : null,
      webmailHttpsReachable: webmail.reachable,
      webmailHttpStatus: webmail.status,
      webmailUrlConfigured: webmail.configured,
      readyForCustomerMailboxTest: validShape && webmail.reachable,
      automaticProvisioningAttemptEnabled: businessEmail.fulfilmentConfigured(),
      readyForAutomaticProvisioning: businessEmail.fulfilmentConfigured() && validShape && webmail.reachable,
      liveMailboxAndSendReceiveTestConfirmed: liveTestConfirmed,
      readyForCustomerCheckout: businessEmail.manualCheckoutConfigured(),
      manualFulfilmentFallbackAvailable: businessEmail.manualCheckoutConfigured(),
      mailboxProvisioningTested: false,
      sendReceiveTested: false,
      note: "Read-only Openprovider authentication, Mailcow inventory and branded webmail HTTPS probe. Automatic provisioning is attempted first when supplier, DNS and webmail configuration is ready. Paid orders remain available in the admin manual-fulfilment queue if automatic setup cannot complete. The live mailbox and send/receive test is still unconfirmed. No supplier purchase, mailbox creation, order, or DNS changes were made by this probe."
    });
  } catch (error) {
    console.error("[admin/openprovider-probe]", error.code || "OPENPROVIDER_PROBE_FAILED");
    return sendJson(res, 503, {
      ok: false,
      authenticated,
      error: error.code || "OPENPROVIDER_PROBE_FAILED",
      providerCode: Number.isFinite(Number(error.providerCode)) ? Number(error.providerCode) : null,
      note: authenticated
        ? "Openprovider authentication succeeded, but the Mailcow inventory request failed. No supplier purchase or mailbox provisioning was attempted."
        : "Openprovider authentication could not be confirmed. No supplier purchase or mailbox provisioning was attempted."
    });
  }
};
