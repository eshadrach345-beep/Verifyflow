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


function describeSslProducts(data, normalized) {
  const rows = normalized.results;
  const currencies = new Set();
  let pricedProductCount = 0;
  for (const product of rows) {
    const prices = Array.isArray(product?.prices) ? product.prices : [];
    if (prices.some(row => row?.price?.reseller?.price != null)) pricedProductCount += 1;
    for (const row of prices) {
      const currency = String(row?.price?.reseller?.currency || "").trim().toUpperCase();
      if (currency) currencies.add(currency);
    }
  }
  return {
    dataType: Array.isArray(data) ? "array" : typeof data,
    dataKeys: data && typeof data === "object" && !Array.isArray(data) ? Object.keys(data).slice(0, 20) : [],
    sampleCount: rows.length,
    total: normalized.total,
    pricedProductCount,
    pricingCurrencies: [...currencies].sort(),
    sampleProducts: rows.slice(0, 10).map(product => ({
      id: product?.id == null ? null : String(product.id),
      name: String(product?.name || product?.product_name || ""),
      brandName: String(product?.brand_name || ""),
      category: String(product?.category || ""),
      validationMethod: String(product?.validation_method || ""),
      prices: (Array.isArray(product?.prices) ? product.prices : []).slice(0, 5).map(price => ({
        period: price?.period == null ? null : Number(price.period),
        resellerPrice: price?.price?.reseller?.price == null ? null : String(price.price.reseller.price),
        currency: String(price?.price?.reseller?.currency || "").toUpperCase()
      }))
    }))
  };
}

function describeSslOrders(data) {
  const normalized = openprovider.normalizeSslListPage
    ? openprovider.normalizeSslListPage(data, "OPENPROVIDER_SSL_ORDER_LIST_UNCLEAR")
    : (Array.isArray(data?.results) ? { results: data.results, total: Number.isSafeInteger(Number(data.total)) ? Number(data.total) : null } : { results: [], total: null });
  return {
    sampleCount: normalized.results.length,
    total: normalized.total,
    sampleOrders: normalized.results.slice(0, 5).map(order => ({
      id: order?.id == null ? null : String(order.id),
      status: String(order?.status || ""),
      productId: order?.product_id == null ? null : String(order.product_id),
      productName: String(order?.product_name || "")
    }))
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

    const sslProductId = String(req.query?.sslProductId || "").trim();
    const sslDomain = String(req.query?.sslDomain || "").trim();
    if (Boolean(sslProductId) !== Boolean(sslDomain)) {
      return sendJson(res, 400, { ok: false, error: "Provide both sslProductId and sslDomain to check SSL approver emails." });
    }
    const [inventoryResult, statisticsResult, webmail, sslProductsResult, sslOrdersResult, sslApproverResult] = await Promise.all([
      openprovider.listDomains({ limit: 1, maxPages: 1 })
        .then(data => ({ ok: true, data }), error => ({ ok: false, error })),
      openprovider.request("GET", "mailcow/statistics")
        .then(data => ({ ok: true, data }), error => ({ ok: false, error })),
      probeBrandedWebmail(),
      openprovider.listSslProducts({ limit: 1000, offset: 0, withPrice: true, withSupportedSoftware: true, withDescription: true })
        .then(data => ({ ok: true, data }), error => ({ ok: false, error })),
      openprovider.listSslOrders({ limit: 1, offset: 0 })
        .then(data => ({ ok: true, data }), error => ({ ok: false, error })),
      sslProductId && sslDomain
        ? openprovider.listSslApproverEmails({ productId: sslProductId, domain: sslDomain })
            .then(data => ({ ok: true, data }), error => ({ ok: false, error }))
        : Promise.resolve({ ok: true, skipped: true, data: null })
    ]);
    const sslProductsSummary = sslProductsResult.ok
      ? describeSslProducts(sslProductsResult.data, openprovider.normalizeSslProductListPage(sslProductsResult.data))
      : null;
    const sslOrdersSummary = sslOrdersResult.ok ? describeSslOrders(sslOrdersResult.data) : null;
    const sslApproverSummary = sslApproverResult.skipped ? null : sslApproverResult.ok
      ? { count: sslApproverResult.data.emails.length, emails: sslApproverResult.data.emails }
      : null;
    const sslErrors = {
      products: sslProductsResult.ok ? null : providerErrorDetails(sslProductsResult.error),
      orders: sslOrdersResult.ok ? null : providerErrorDetails(sslOrdersResult.error),
      approverEmails: !sslApproverResult.skipped && !sslApproverResult.ok
        ? providerErrorDetails(sslApproverResult.error) : null
    };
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
        sslCatalogReadable: sslProductsResult.ok,
        sslCatalog: sslProductsSummary,
        sslOrdersReadable: sslOrdersResult.ok,
        sslOrders: sslOrdersSummary,
        sslApproverEmailsChecked: !sslApproverResult.skipped,
        sslApproverEmails: sslApproverSummary,
        sslErrors,
        webmailHttpsReachable: webmail.reachable,
        webmailHttpStatus: webmail.status,
        webmailUrlConfigured: webmail.configured,
        automaticProvisioningAttemptEnabled: businessEmail.fulfilmentConfigured(),
        readyForAutomaticProvisioning: false,
        readyForCustomerCheckout: businessEmail.manualCheckoutConfigured(),
        manualFulfilmentFallbackAvailable: businessEmail.manualCheckoutConfigured(),
        note: "Authentication succeeded, but Openprovider Mailcow inventory could not be verified. Mailcow, SSL product/pricing, SSL order-list and optional approver-email diagnostics are reported independently so one API permission failure does not hide another. No SSL order, CSR, certificate, mailbox, supplier purchase, or DNS changes were made."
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
      sslCatalogReadable: sslProductsResult.ok,
      sslCatalog: sslProductsSummary,
      sslOrdersReadable: sslOrdersResult.ok,
      sslOrders: sslOrdersSummary,
      sslApproverEmailsChecked: !sslApproverResult.skipped,
      sslApproverEmails: sslApproverSummary,
      sslErrors,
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
        : "Read-only Openprovider authentication, Mailcow domain inventory and statistics, SSL product/pricing catalogue and SSL order-list permission, plus NameSilo DNS-automation configuration and branded webmail HTTPS probe. SSL approver emails are checked only when sslProductId and sslDomain are supplied. No SSL order, CSR, certificate, mailbox, supplier purchase, or DNS changes were made by this probe. The live mailbox and send/receive test is still unconfirmed.",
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
        ? "Openprovider authentication succeeded, but a read-only Openprovider request failed. SSL, Mailcow and SSL order results are reported independently where available. No supplier purchase, SSL order, CSR, certificate, mailbox or DNS change was attempted."
        : "Openprovider authentication could not be confirmed. No supplier purchase or mailbox provisioning was attempted."
    });
  }
};
