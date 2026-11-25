"use strict";

const { sealCatalogProductToken } = require("../lib/catalog-token");
const proxycheap = require("../lib/proxycheap");
const { listManualServices } = require("../lib/manual-services");

function json(res, status, body, cacheControl = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function proxyServiceRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.services)) return payload.services;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}
function proxycheapReady() {
  return Boolean(process.env.PROXYCHEAP_API_KEY && process.env.PROXYCHEAP_API_SECRET) &&
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.PROXYCHEAP_FULFILMENT_ENABLED === "true" &&
    process.env.PROXYCHEAP_AUTOBUY_CONFIRMED === "true";
}
async function mobileProxyRows() {
  const raw = await proxycheap.getServices();
  const services = proxyServiceRows(raw);
  const mobile = services.filter(service =>
    String(service?.id || service?.serviceId || "").toLowerCase() === "rotating-mobile"
  );
  const items = [];
  for (const service of mobile) {
    const serviceId = String(service.id || service.serviceId);
    const plans = Array.isArray(service.plans) && service.plans.length ? service.plans : [null];
    for (const plan of plans) {
      const planId = plan?.id || plan?.planId || null;
      await proxycheap.getSetup(serviceId, planId || undefined);
      const config = proxycheap.buildMobileConfig({ traffic: 1 }, planId || undefined);
      const priced = await proxycheap.getPrice(serviceId, config);
      const quote = proxycheap.quotePrice(priced);
      const customerPlanName = "VerifyFlow Mobile Proxy · Package " + (items.length + 1);
      items.push({
        id: sealCatalogProductToken({
          provider: "proxycheap", productType: "mobile_proxy", productId: serviceId,
          planId: planId || undefined, productName: customerPlanName
        }),
        name: customerPlanName,
        type: "shared", dataGb: 1, durationDays: 0, period: "traffic-based",
        priceCents: quote.salePriceCents, pricePerGbCents: quote.salePriceCents,
        currency: "USD", available: proxycheapReady(), orderingEnabled: proxycheapReady()
      });
    }
  }
  return items;
}
function validCountry(value) {
  const code = String(value || "").trim().toLowerCase();
  return /^[a-z]{2}$/.test(code) ? code : "";
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }
  const country = validCountry(req.query?.country || "us");
  if (!country) return json(res, 400, { ok: false, error: "Enter a valid two-letter country code." });

  let proxyItems = [];
  const warnings = [];
  if (process.env.PROXYCHEAP_API_KEY && process.env.PROXYCHEAP_API_SECRET) {
    try {
      proxyItems = await mobileProxyRows();
      if (!proxyItems.length) warnings.push("No supported VerifyFlow mobile proxy package is currently available.");
    } catch (error) {
      console.error("[catalog/proxycheap]", JSON.stringify({
        code: error.code || "PROXYCHEAP_CATALOGUE_ERROR",
        status: error.status || null
      }));
      warnings.push("Mobile proxy offers are temporarily unavailable.");
    }
  }

  const manualServices = listManualServices();
  const notSupported = "Not yet supported by the four approved supplier integrations.";
  const body = {
    ok: true, country, updatedAt: new Date().toISOString(), currency: "USD",
    countries: [],
    taxNote: "Displayed prices are before applicable VAT or local sales taxes. Applicable taxes are added separately at checkout based on the customer's billing location.",
    sections: {
      sms: { ok: true, items: [], message: "SMS verification, including Telegram, WhatsApp and Facebook codes, is " + notSupported },
      rentals: { ok: true, items: [], message: "Long-term SMS number rentals are " + notSupported },
      esim: { ok: true, items: [], message: "eSIM services are " + notSupported },
      hlr: { ok: true, items: [], message: "HLR, MNP and number-type lookup are " + notSupported },
      webphone: { ok: true, items: [], message: "WebPhone is " + notSupported },
      proxies: { ok: true, items: proxyItems, message: proxyItems.length ? null : "Mobile proxy offers are not currently available." },
      dedicated: { ok: true, items: [], message: "Dedicated SMS numbers are " + notSupported },
      hosting: {
        ok: true, items: manualServices,
        message: manualServices.length
          ? "Hosting and SSL orders are handled manually by VerifyFlow after payment."
          : "Hosting and SSL services are temporarily unavailable."
      }
    },
    summary: {
      sms: 0, rentals: 0, esim: 0, proxies: proxyItems.length,
      dedicated: 0, hosting: manualServices.length, hlr: 0, webphone: 0
    },
    warnings
  };
  return json(res, 200, body, "public, s-maxage=30, stale-while-revalidate=120");
};
