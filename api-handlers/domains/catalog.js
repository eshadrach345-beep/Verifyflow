"use strict";
const namesilo = require("../../lib/namesilo");

function json(res, status, body, cache = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }

  // NameSilo is the sole active registrar for VerifyFlow. Never fall back to
  // retired registrars or show stale supplier catalogues as current.
  if (!namesilo.configured()) {
    return json(res, 503, {
      ok: false,
      configured: false,
      error: "Domain pricing is temporarily unavailable. Please try again shortly."
    });
  }

  try {
    const prices = await namesilo.getPrices();
    if (!Array.isArray(prices) || !prices.length) {
      return json(res, 502, { ok: false, error: "The registrar returned an empty domain price catalogue." });
    }
    const markup = Number(process.env.NAMESILO_RETAIL_MARKUP_PERCENT || process.env.DOMAIN_RETAIL_MARKUP_PERCENT || 20);
    if (!Number.isFinite(markup) || markup < 0 || markup > 200) {
      return json(res, 503, { ok: false, error: "Domain pricing is temporarily unavailable." });
    }
    const cacheInfo = namesilo.getPriceCacheInfo();
    const items = prices.map(item => {
      const extension = String(item.tld || "").toLowerCase().replace(/^\./, "");
      const extensionEligible = !["us", "ca", "eu"].includes(extension);
      const registrationSupported = extensionEligible && Number(item.registrationUsd) > 0;
      const transferSupported = extensionEligible && Number(item.transferUsd) > 0;
      return {
        ...item,
        registrationSupported,
        registrationSupportLabel: registrationSupported ? "Supported" : "Not yet supported",
        transferSupported,
        transferSupportLabel: transferSupported ? "Supported" : "Not yet supported",
        retailRegistrationUsd: Math.ceil(Number(item.registrationUsd) * (1 + markup / 100) * 100) / 100,
        retailRenewalUsd: item.renewalUsd == null ? null : Math.ceil(Number(item.renewalUsd) * (1 + markup / 100) * 100) / 100,
        retailTransferUsd: item.transferUsd == null ? null : Math.ceil(Number(item.transferUsd) * (1 + markup / 100) * 100) / 100
      };
    });

    const orderingEnabled = process.env.VERCEL_ENV === "production" &&
      process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
      cacheInfo.stale !== true;
    const purchaseMessage = orderingEnabled ? null
      : "Domain registration is temporarily paused while VerifyFlow completes live registrar checks.";
    return json(res, 200, {
      ok: true,
      supplier: "namesilo",
      currency: "USD",
      markupPercent: markup,
      updatedAt: cacheInfo.updatedAt || new Date().toISOString(),
      priceDataStale: cacheInfo.stale === true,
      count: items.length,
      items,
      orderingEnabled,
      purchaseMessage
    }, "public, s-maxage=3600, stale-while-revalidate=86400");
  } catch (error) {
    console.error("[domains/catalog]", error.code || "REGISTRAR_PRICE_ERROR");
    return json(res, 502, {
      ok: false,
      error: "The domain catalogue is temporarily unavailable. Please try refreshing."
    });
  }
};
