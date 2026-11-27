"use strict";

const { getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { openCatalogProductToken } = require("../../lib/catalog-token");
const proxycheap = require("../../lib/proxycheap");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to get a proxy quote." });
    const body = await readJson(req);
    const selection = openCatalogProductToken(String(body.productId || ""));
    if (selection.provider !== "proxycheap" || selection.productType !== "mobile_proxy") {
      return sendJson(res, 400, { ok: false, error: "Choose a valid VerifyFlow proxy package." });
    }
    const serviceId = proxycheap.safeId(selection.productId, "service ID");
    const config = proxycheap.buildProxyConfig(selection.productId, body.proxyConfig || {}, selection.planId);
    await proxycheap.getSetup(serviceId, selection.planId);
    const rawPrice = await proxycheap.getPrice(serviceId, config);
    const quote = proxycheap.quotePrice(rawPrice);
    return sendJson(res, 200, {
      ok: true, provider: "proxycheap", productType: "mobile_proxy",
      productName: selection.productName || "Proxy-Cheap proxy",
      priceCents: quote.salePriceCents, supplierPriceCents: quote.supplierPriceCents,
      currency: "USD", trafficGb: config.traffic || null, quantity: config.quantity || null, period: config.period || null, expiresInSeconds: 90
    });
  } catch (error) {
    const status = error.status === 401 ? 503 : error.status === 422 ? 400 : error.status || 503;
    console.error("[proxies/quote]", error.code || "PROXYCHEAP_QUOTE_FAILED");
    return sendJson(res, status, {
      ok: false,
      error: error.code === "PROXYCHEAP_NOT_CONFIGURED"
        ? "Proxy ordering is not configured yet."
        : error.status === 422
          ? "VerifyFlow could not accept this traffic configuration. Change the traffic amount and request a new quote."
          : "A current proxy price could not be confirmed. Please try again."
    });
  }
};
