"use strict";

const { getSessionUser, sendJson } = require("../../lib/auth");
const businessEmail = require("../../lib/business-email");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    res.setHeader("Cache-Control", "no-store, private");
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to manage Business Email." });
    const [domains, orders, externalDomainsAvailable] = await Promise.all([
      businessEmail.listOwnedDomains(user.id),
      businessEmail.listEmailOrders(user.id),
      businessEmail.externalDomainsSchemaReady()
    ]);
    const unitPrice = businessEmail.pricePerMailboxMinor();
    return sendJson(res, 200, {
      ok: true,
      domains,
      orders,
      externalDomainsAvailable,
      priceConfigured: Boolean(unitPrice),
      pricePerMailboxMinor: unitPrice,
      pricingTiers: [
        { minQuantity: 1, maxQuantity: 1, discountPercent: 0, unitPriceMinor: unitPrice },
        { minQuantity: 2, maxQuantity: 4, discountPercent: 5, unitPriceMinor: unitPrice == null ? null : Math.round(unitPrice * 0.95) },
        { minQuantity: 5, maxQuantity: 9, discountPercent: 10, unitPriceMinor: unitPrice == null ? null : Math.round(unitPrice * 0.90) },
        { minQuantity: 10, maxQuantity: 10, discountPercent: 15, unitPriceMinor: unitPrice == null ? null : Math.round(unitPrice * 0.85) }
      ],
      currency: "USD",
      webmailConfigured: Boolean(businessEmail.webmailUrl()),
      checkoutConfigured: businessEmail.manualCheckoutConfigured(),
      automaticFulfilmentAttemptedFirst: true,
      manualFulfilmentFallback: true,
      manualFulfilment: false,
      checkoutBlockedReason: businessEmail.manualCheckoutConfigured() ? "" : "Business Email checkout is not configured. Please try again later.",
      webmailUrl: businessEmail.webmailUrl()
    });
  } catch (error) {
    console.error("[business-email/overview]", error.code || "BUSINESS_EMAIL_OVERVIEW_FAILED");
    return sendJson(res, 503, { ok: false, error: "Business Email details are temporarily unavailable. Please try again." });
  }
};
