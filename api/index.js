"use strict";

// One Vercel function handles every API path. vercel.json rewrites /api/*
// to /api?path=... so nested endpoints do not depend on platform catch-all routing.
const routes = {
  "account/profile": require("../api-handlers/account/profile"),
  "account/invoice": require("../api-handlers/account/invoice"),
  "business-email/overview": require("../api-handlers/business-email/overview"),
  "business-email/password": require("../api-handlers/business-email/password"),
  "admin/access": require("../api-handlers/admin/access"),
  "proxies/catalog": require("../api-handlers/proxies/catalog"),
  "proxies/quote": require("../api-handlers/proxies/quote"),
  "webhooks/proxycheap": require("../api-handlers/webhooks/proxycheap"),
  "admin/proxycheap-probe": require("../api-handlers/admin/proxycheap-probe"),
  "admin/openprovider-probe": require("../api-handlers/admin/openprovider-probe"),
  "admin/business-email-queue": require("../api-handlers/admin/business-email-queue"),
  "admin/telegram-test": require("../api-handlers/admin/telegram-test"),
  "admin/webcall-config": async function webcallConfig(req, res) {
    const { getSessionUser, sendJson } = require("../lib/auth");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }
    res.setHeader("Cache-Control", "no-store, private");
    try {
      const user = await getSessionUser(req);
      if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
      const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
        .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
      if (!allowed.includes(String(user.email || "").toLowerCase())) {
        return sendJson(res, 403, { ok: false, error: "Not authorized." });
      }
      const key = String(process.env.BITCALL_WEBPHONE_EMBED_KEY || "").trim();
      const sipDomain = String(process.env.BITCALL_WEBPHONE_SIP_DOMAIN || "").trim();
      const sipUsername = String(process.env.BITCALL_WEBPHONE_SIP_USERNAME || "").trim();
      if (!key || !sipDomain) {
        return sendJson(res, 200, { ok: true, configured: false });
      }
      return sendJson(res, 200, {
        ok: true,
        configured: true,
        key,
        sip: { domain: sipDomain, ...(sipUsername ? { username: sipUsername } : {}) }
      });
    } catch (error) {
      console.error("[admin/webcall-config]", error.code || error.message);
      return sendJson(res, 503, { ok: false, error: "WebCall configuration could not be loaded." });
    }
  },
  "admin/fulfilment": require("../api-handlers/admin/fulfilment"),
  "admin/cloudzy-lifecycle-test": require("../api-handlers/admin/cloudzy-lifecycle-test"),
  "admin/orders": require("../api-handlers/admin/orders"),
  "admin/backup": require("../api-handlers/admin/backup"),
  "email/unsubscribe": require("../api-handlers/email/unsubscribe"),
  "admin/payments": require("../api-handlers/admin/payments"),
  "admin/bank-transfers": require("../api-handlers/admin/bank-transfers"),
  "admin/readiness": require("../api-handlers/admin/readiness"),
  "admin/suppliers": require("../api-handlers/admin/suppliers"),
  "admin/smm-products": require("../api-handlers/admin/smm-products"),
  "admin/support": require("../api-handlers/support-chat"),
  "auth/login": require("../api-handlers/auth/login"),
  "auth/logout": require("../api-handlers/auth/logout"),
  "auth/me": require("../api-handlers/auth/me"),
  "auth/register": require("../api-handlers/auth/register"),
  "auth/request-password-reset": require("../api-handlers/auth/request-password-reset"),
  "auth/resend-verification": require("../api-handlers/auth/resend-verification"),
  "auth/reset-password": require("../api-handlers/auth/reset-password"),
  "auth/verify-email": require("../api-handlers/auth/verify-email"),
  "catalog": require("../api-handlers/catalog"),
  "cloudzy/catalog": require("../api-handlers/cloudzy/catalog"),
  "cloudzy/app": require("../api-handlers/cloudzy/app"),
  "cloudzy/quote": require("../api-handlers/cloudzy/quote"),
  "domains/catalog": require("../api-handlers/domains/catalog"),
  "domains/search": require("../api-handlers/domains/search"),
  "domains/purchase": require("../api-handlers/domains/purchase"),
  "domains/transfer": require("../api-handlers/domains/transfer"),
  "domains/renew": require("../api-handlers/domains/renew"),
  "marketing-catalog": require("../api-handlers/marketing-catalog"),
  "db-status": require("../api-handlers/db-status"),
  "health": require("../api-handlers/health"),
  "orders": require("../api-handlers/orders"),
  "orders/create": require("../api-handlers/orders/create"),
  "v2": require("../api-handlers/reseller-v2"),
  "account/api-key": require("../api-handlers/account/api-key"),
  "orders/refresh": require("../api-handlers/orders/refresh"),
  "orders/rdp-renewal": require("../api-handlers/orders/rdp-renewal"),
  "cron/cloudzy-renewals": require("../api-handlers/cron/cloudzy-renewals"),
  "cron/order-sweep": require("../api-handlers/cron/order-sweep"),
  "support/chat": require("../api-handlers/support-chat"),
  "telegram/webhook": require("../api-handlers/telegram-webhook"),
  "website-builder": require("../api-handlers/website-builder"),
  "site-media": require("../api-handlers/site-media"),
  "site-public": require("../api-handlers/site-public"),
  "wallet": require("../api-handlers/wallet/index"),
  "wallet/deposit": require("../api-handlers/wallet/deposit"),
  "wallet/rate": require("../api-handlers/wallet/rate"),
  "wallet/transfer": require("../api-handlers/wallet/transfer"),
  "payment-options": require("../api-handlers/wallet/rate"),
  "payments/verify": require("../api-handlers/payments/verify"),
  "payments/squad-webhook": require("../api-handlers/payments/squad-webhook"),
  "payments/flutterwave-webhook": require("../api-handlers/payments/flutterwave-webhook"),
  "payments/zenithpay-webhook": require("../api-handlers/payments/zenithpay-webhook"),
  "webhooks/nowpayments": require("../api-handlers/payments/nowpayments-webhook"),
  "analytics/collect": require("../api-handlers/analytics/collect"),
  "referrals": require("../api-handlers/referrals/index"),
  "admin/analytics": require("../api-handlers/admin/analytics"),
  "admin/referrals": require("../api-handlers/admin/referrals"),
  "live-activity": require("../api-handlers/live-activity")
};

// Catalogue and quote routes serve the referral price list when requested with ?rp=1.
{
  const { PRICED_ROUTES, withReferralPrices } = require("../lib/referrals");
  for (const name of PRICED_ROUTES) if (routes[name]) routes[name] = withReferralPrices(routes[name]);
}

module.exports = async function handler(req, res) {
  let route = "";
  if (req.query && req.query.path) {
    route = Array.isArray(req.query.path) ? req.query.path.join("/") : String(req.query.path);
  } else {
    try {
      const pathname = new URL(String(req.url || "/"), "https://verifyflow.invalid").pathname;
      route = pathname.replace(/^\/api\/?/, "").replace(/^\/+|\/+$/g, "");
    } catch {}
  }

  try { route = decodeURIComponent(route); } catch {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ ok: false, error: "Invalid API route." }));
  }
  const target = routes[route];
  if (!target) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ ok: false, error: "API route not found." }));
  }
  return target(req, res);
};

// Preserve raw request bodies for signed provider webhooks; readJson handles ordinary API payloads.
module.exports.config = { api: { bodyParser: false } };
