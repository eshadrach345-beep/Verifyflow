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
    const [domains, orders] = await Promise.all([
      businessEmail.listOwnedDomains(user.id),
      businessEmail.listEmailOrders(user.id)
    ]);
    const unitPrice = businessEmail.pricePerMailboxMinor();
    return sendJson(res, 200, {
      ok: true,
      domains,
      orders,
      priceConfigured: Boolean(unitPrice),
      pricePerMailboxMinor: unitPrice,
      currency: "USD",
      webmailConfigured: Boolean(businessEmail.webmailUrl()),
      checkoutConfigured: businessEmail.fulfilmentConfigured(),
      webmailUrl: businessEmail.webmailUrl()
    });
  } catch (error) {
    console.error("[business-email/overview]", error.code || "BUSINESS_EMAIL_OVERVIEW_FAILED");
    return sendJson(res, 503, { ok: false, error: "Business Email details are temporarily unavailable. Please try again." });
  }
};
