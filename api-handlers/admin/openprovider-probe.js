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

function providerErrorDetails(error) {
  const providerHttpStatus = Number(error?.providerHttpStatus);
  const hasProviderCode = error?.providerCode !== null &&
    error?.providerCode !== undefined && String(error.providerCode).trim() !== "";
  const providerCode = hasProviderCode ? Number(error.providerCode) : NaN;
  const message = String(error?.providerDescription || error?.message || "")
    .replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  return {
    error: String(error?.code || "OPENPROVIDER_PROBE_FAILED"),
    providerHttpStatus: Number.isInteger(providerHttpStatus) && providerHttpStatus >= 100 && providerHttpStatus <= 599
      ? providerHttpStatus : null,
    providerCode: Number.isFinite(providerCode) ? providerCode : null,
    providerMessage: message ? message.slice(0, 240) : null,
    providerResponseReceived: Boolean(error?.responseReceived),
    providerResponseDataType: String(error?.responseDataType || ""),
    providerResponseKeys: Array.isArray(error?.responseKeys)
      ? error.responseKeys.filter(key => typeof key === "string").slice(0, 20)
      : []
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

    const [inventoryResult, statisticsResult, webmail] = await Promise.all([
      openprovider.listDomains({ limit: 1, maxPages: 1 })
        .then(data => ({ ok: true, data }), error => ({ ok: false, error })),
      openprovider.request("GET", "mailcow/statistics")
        .then(data => ({ ok: true, data }), error => ({ ok: false, error })),
      probeBrandedWebmail()
    ]);
    const apiBasePath = openprovider.baseUrl().pathname.replace(/\/+$/, "");
    if (!inventoryResult.ok) {
      const inventoryError = providerErrorDetails(inventoryResult.error);
      const statisticsError = statisticsResult.ok ? null : providerErrorDetails(statisticsResult.error);
      console.error("[admin/openprovider-probe]", JSON.stringify({
        ...inventoryError,
        statisticsReadable: statisticsResult.ok,
        apiBasePath
      }));
      return sendJson(res, 503, {
        ok: false,
        authenticated,
        inventoryReadable: false,
        statisticsReadable: statisticsResult.ok,
        apiBasePath,
        ...inventoryError,
        statisticsError,
        webmailHttpsReachable: webmail.reachable,
        webmailHttpStatus: webmail.status,
        webmailUrlConfigured: webmail.configured,
        automaticProvisioningAttemptEnabled: businessEmail.fulfilmentConfigured(),
        readyForAutomaticProvisioning: false,
        readyForCustomerCheckout: businessEmail.manualCheckoutConfigured(),
        manualFulfilmentFallbackAvailable: businessEmail.manualCheckoutConfigured(),
        note: "Authentication succeeded, but Openprovider Mailcow inventory could not be verified. The read-only statistics endpoint was checked separately to isolate endpoint or permission problems. No supplier purchase, mailbox creation, order, or DNS changes were made."
      });
    }
    const inventory = inventoryResult.data;
    const normalizedInventory = openprovider.normalizeDomainListPage(inventory);
    const emptyInventory = normalizedInventory.results.length === 0 && normalizedInventory.total === 0;
    const statisticsError = statisticsResult.ok ? null : providerErrorDetails(statisticsResult.error);
    const liveTestConfirmed = businessEmail.liveTestConfirmed();
    return sendJson(res, 200, {
      ok: true,
      authenticated,
      apiBasePath,
      inventoryReadable: true,
      inventoryResponseShape: describeInventory(inventory, normalizedInventory),
      sampleCount: normalizedInventory.results.length,
      emptyInventory,
      statisticsReadable: statisticsResult.ok,
      statisticsError,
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
      note: emptyInventory
        ? "Openprovider authentication and Mailcow domain inventory are readable. The account currently has no Mailcow domains; Openprovider's documented code 99 (No data returned) is treated as an empty list for this read-only endpoint. New customer domains can proceed to the normal add-domain and mailbox steps. The live mailbox and send/receive test is still unconfirmed. No supplier purchase, mailbox creation, order, or DNS changes were made by this probe."
        : "Read-only Openprovider authentication, Mailcow domain inventory and statistics, NameSilo DNS-automation configuration and branded webmail HTTPS probe. Automatic Openprovider mailbox provisioning is attempted first when supplier and webmail configuration is ready. If NameSilo DNS automation is not configured or a DNS conflict occurs, the paid order remains available in the admin manual-fulfilment queue with the required DNS records. The live mailbox and send/receive test is still unconfirmed. No supplier purchase, mailbox creation, order, or DNS changes were made by this probe.",
    });
  } catch (error) {
    const details = providerErrorDetails(error);
    const apiBasePath = (() => {
      try { return openprovider.baseUrl().pathname.replace(/\/+$/, ""); }
      catch { return null; }
    })();
    console.error("[admin/openprovider-probe]", JSON.stringify({ ...details, apiBasePath }));
    return sendJson(res, 503, {
      ok: false,
      authenticated,
      apiBasePath,
      ...details,
      note: authenticated
        ? "Openprovider authentication succeeded, but a read-only Mailcow request failed. No supplier purchase or mailbox provisioning was attempted."
        : "Openprovider authentication could not be confirmed. No supplier purchase or mailbox provisioning was attempted."
    });
  }
};
