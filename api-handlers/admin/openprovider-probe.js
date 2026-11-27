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

function describeInventory(data, normalized) {
  const isArray = Array.isArray(data);
  const rows = normalized.results;
  const first = rows[0] || null;
  return {
    dataType: isArray ? "array" : data === null ? "null" : typeof data,
    dataKeys: data && typeof data === "object" && !isArray ? Object.keys(data).slice(0, 20) : [],
    recognizedListKey: isArray ? "array" : ["results", "domains", "items", "result"].find(key => Array.isArray(data?.[key])) || (rows.length === 1 ? "single-domain" : "none"),
    sampleCount: rows.length,
    total: normalized.total,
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
    const normalizedInventory = openprovider.normalizeDomainListPage(inventory);
    const liveTestConfirmed = businessEmail.liveTestConfirmed();
    return sendJson(res, 200, {
      ok: true,
      authenticated,
      inventoryReadable: true,
      inventoryResponseShape: describeInventory(inventory, normalizedInventory),
      sampleCount: normalizedInventory.results.length,
      webmailHttpsReachable: webmail.reachable,
      webmailHttpStatus: webmail.status,
      webmailUrlConfigured: webmail.configured,
      readyForCustomerMailboxTest: webmail.reachable,
      automaticProvisioningAttemptEnabled: businessEmail.fulfilmentConfigured(),
      readyForAutomaticProvisioning: businessEmail.fulfilmentConfigured() && webmail.reachable,
      nameSiloDnsAutomationConfigured: businessEmail.dnsAutomationConfigured(),
      manualDnsStepMayBeRequired: !businessEmail.dnsAutomationConfigured(),
      liveMailboxAndSendReceiveTestConfirmed: liveTestConfirmed,
      readyForCustomerCheckout: businessEmail.manualCheckoutConfigured(),
      manualFulfilmentFallbackAvailable: businessEmail.manualCheckoutConfigured(),
      mailboxProvisioningTested: false,
      sendReceiveTested: false,
      note: "Read-only Openprovider authentication, Mailcow inventory, NameSilo DNS-automation configuration and branded webmail HTTPS probe. Automatic Openprovider mailbox provisioning is attempted first when supplier and webmail configuration is ready. If NameSilo DNS automation is not configured or a DNS conflict occurs, the paid order remains available in the admin manual-fulfilment queue with the required DNS records. The live mailbox and send/receive test is still unconfirmed. No supplier purchase, mailbox creation, order, or DNS changes were made by this probe."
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
