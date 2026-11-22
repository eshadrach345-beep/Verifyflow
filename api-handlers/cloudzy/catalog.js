"use strict";

const { getRdpCatalog } = require("../../lib/cloudzy");
const { sealCatalogProductToken } = require("../../lib/catalog-token");

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=60, stale-while-revalidate=300" : "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, items: [], message: "Method not allowed." });
  }
  if (!process.env.CLOUDZY_API_TOKEN) {
    return json(res, 200, { ok: true, items: [], regions: [], osTemplates: [], message: "RDP catalogue is being configured." });
  }
  try {
    const catalog = await getRdpCatalog();
    const orderingEnabled = String(process.env.SQUAD_ENVIRONMENT || "").toUpperCase() === "LIVE" &&
      process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
      process.env.CLOUDZY_FULFILMENT_ENABLED === "true" &&
      process.env.CLOUDZY_AUTOBUY_CONFIRMED === "true" &&
      process.env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED === "true" &&
      Boolean(process.env.CRON_SECRET);
    const markup = Number(process.env.CLOUDZY_RETAIL_MARKUP_PERCENT || 20);
    if (!Number.isFinite(markup) || markup < 0 || markup > 200) {
      return json(res, 503, { ok: false, items: [], regions: catalog.regions, osTemplates: catalog.osTemplates, message: "RDP pricing is temporarily unavailable." });
    }
    const items = catalog.plans.map(plan => ({
      id: sealCatalogProductToken({
        provider: "cloudzy", productType: "rdp_server", productId: plan.id,
        country: "us", productName: plan.name
      }),
      title: plan.name,
      name: plan.name,
      slug: plan.slug,
      instanceType: plan.instanceType,
      cpuCores: plan.cpuCores,
      memoryMb: plan.memoryMb,
      diskGb: plan.diskGb,
      bandwidthTb: plan.bandwidthTb,
      priceCents: Math.ceil(plan.priceCents * (1 + markup / 100)),
      currency: plan.currency,
      available: plan.inStock,
      orderingEnabled: orderingEnabled && plan.inStock,
      regions: catalog.regions,
      osTemplates: plan.osTemplates
    }));
    return json(res, 200, {
      ok: true, items, regions: catalog.regions, osTemplates: catalog.osTemplates,
      updatedAt: new Date().toISOString(),
      message: items.length ? (orderingEnabled ? null : "RDP plans are listed. Purchases will be enabled after payment and Cloudzy fulfilment launch checks are confirmed.") : "No Windows-compatible Cloudzy plans are currently available."
    });
  } catch (error) {
    console.error("[cloudzy/catalog]", error.code || "CLOUDZY_CATALOG_ERROR");
    return json(res, 503, { ok: false, items: [], regions: [], osTemplates: [], message: "Cloudzy RDP catalogue is temporarily unavailable." });
  }
};
