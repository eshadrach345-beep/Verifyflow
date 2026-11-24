"use strict";

const {
  getOtpCountries, getOtpServices, getEsimPlans, getHlrProducts,
  supplierPriceUsdCents, retailPriceCents, otpRetailPriceCents
} = require("../lib/bitcall");
const { sealCatalogProductToken } = require("../lib/catalog-token");
const proxycheap = require("../lib/proxycheap");

function json(res, status, body, cacheControl = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function bitcallReady() {
  return Boolean(process.env.BITCALL_KEY_ID && process.env.BITCALL_API_SECRET) &&
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.BITCALL_FULFILMENT_ENABLED === "true" &&
    process.env.BITCALL_AUTOBUY_CONFIRMED === "true";
}
function unavailable(message) { return { ok: false, items: [], message }; }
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
      const name = String(plan?.name || service.name || "Rotating Mobile Proxy").slice(0, 160);
      items.push({
        id: sealCatalogProductToken({
          provider: "proxycheap", productType: "mobile_proxy", productId: serviceId,
          planId: planId || undefined, productName: name
        }),
        name: "Rotating Mobile Proxy" + (plan?.name ? " · " + name : ""),
        type: "shared", dataGb: 1, durationDays: 0, period: "traffic-based",
        priceCents: quote.salePriceCents, pricePerGbCents: quote.salePriceCents,
        currency: "USD", available: proxycheapReady(), orderingEnabled: proxycheapReady(),
        serviceIdLabel: serviceId
      });
    }
  }
  return items;
}
function validCountry(value) {
  const code = String(value || "").trim().toLowerCase();
  return /^[a-z]{2}$/.test(code) ? code : "";
}
function countryRows(rows) {
  const byIso = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const providerCode = String(row?.countryCode || row?.country_code || row?.code || row?.id || "").trim();
    const iso = String(row?.iso2 || row?.isoCode || row?.countryIso || row?.alpha2 ||
      (providerCode.match(/^([a-z]{2})(?:[_-]|$)/i) || [])[1] || "").trim().toLowerCase();
    const name = String(row?.name || row?.countryName || row?.country_name || row?.label || "").trim();
    if (!/^[a-z]{2}$/.test(iso) || !providerCode || !name) continue;
    if (!byIso.has(iso)) byIso.set(iso, { code: iso, name, providerCodes: [] });
    const entry = byIso.get(iso);
    if (!entry.providerCodes.includes(providerCode)) entry.providerCodes.push(providerCode);
  }
  return [...byIso.values()].map(row => ({
    ...row,
    providerCode: row.providerCodes[0]
  })).sort((a, b) => a.code === "us" ? -1 : b.code === "us" ? 1 : a.name.localeCompare(b.name));
}
function otpItems(catalog, country, countryName, providerCode) {
  const result = [];
  for (const service of Array.isArray(catalog?.items) ? catalog.items : []) {
    const pools = Array.isArray(service?.pools) ? service.pools : [];
    for (const [poolIndex, pool] of pools.entries()) {
      const serviceId = String(pool?.serviceId || pool?.id || "").trim();
      const amount = Number(pool?.price?.amount);
      const currency = String(pool?.price?.currency || "").toUpperCase();
      const availableCount = Number(pool?.availableCount || 0);
      if (!serviceId || !Number.isFinite(amount) || amount <= 0 || availableCount <= 0) continue;
      let cost;
      try { cost = supplierPriceUsdCents(amount, currency); } catch { continue; }
      const name = String(service.name || service.slug || serviceId);
      const poolLabel = String(pool?.poolName || pool?.name || pool?.label ||
        pool?.pool || pool?.code || ("Offer " + (poolIndex + 1))).slice(0, 80);
      result.push({
        id: sealCatalogProductToken({
          provider: "bitcall", productType: "sms_otp", productId: serviceId,
          country, countryCode: providerCode, productName: name
        }),
        name, poolLabel, poolIndex: poolIndex + 1,
        countryCode: country.toUpperCase(), countryName,
        available: true, availableCount, orderingEnabled: bitcallReady(),
        supportsVerificationMethods: false,
        priceCents: otpRetailPriceCents(cost), currency: "USD"
      });
    }
  }
  return result;
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }
  const country = validCountry(req.query?.country || "us");
  if (!country) return json(res, 400, { ok: false, error: "Enter a valid two-letter country code." });

  let countries = [], items = [], esimItems = [], hlrItems = [], rentalItems = [], dedicatedItems = [], proxyItems = [];
  const warnings = [];
  const configured = Boolean(process.env.BITCALL_KEY_ID && process.env.BITCALL_API_SECRET);
  if (configured) {
    try {
      countries = countryRows(await getOtpCountries());
      const selected = countries.find(row => row.code === country);
      if (selected) {
        // Some countries are published by Bitcall under more than one supplier
        // country code. Query every code and keep each exact pool offer.
        const catalogues = await Promise.all(selected.providerCodes.map(async code => ({
          code, catalogue: await getOtpServices(code)
        })));
        items = catalogues.flatMap(({ code, catalogue }) =>
          otpItems(catalogue, country, selected.name, code)
        );
      } else {
        warnings.push("OTP offers are not currently available for this country.");
      }
    } catch (error) {
      warnings.push("OTP offers are temporarily unavailable.");
      console.error("[catalog/bitcall-otp]", JSON.stringify({ code: error.code || "BITCALL_OTP_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
    }
    try {
      const plans = await getEsimPlans();
      esimItems = plans.items.map(plan => {
        const planId = String(plan?.planId || "");
        const supportedCountries = Array.isArray(plan?.countries)
          ? plan.countries.map(value => String(value).toUpperCase()).filter(value => /^[A-Z]{2}$/.test(value)) : [];
        const countryCode = String(plan?.countryCode || supportedCountries[0] || "US").toUpperCase();
        const amount = Number(plan?.price?.amount);
        const currency = String(plan?.price?.currency || "").toUpperCase();
        if (!/^pln_[A-Za-z0-9_-]{20,128}$/.test(planId) || !Number.isFinite(amount) || amount <= 0) return null;
        let cost;
        try { cost = supplierPriceUsdCents(amount, currency); } catch { return null; }
        return {
          id: sealCatalogProductToken({
            provider: "bitcall", productType: "esim", productId: planId,
            country: countryCode.toLowerCase(), productName: String(plan.name || "eSIM data plan")
          }),
          title: String(plan.name || "eSIM plan"),
          dataGb: plan.unlimitedData ? null : Number.isFinite(Number(plan.dataMb)) ? Math.round(Number(plan.dataMb) / 1024 * 100) / 100 : null,
          unlimited: Boolean(plan.unlimitedData), validityDays: Number(plan.validityDays) || null,
          capabilities: {
            data: plan.capabilities?.data !== false,
            voice: plan.capabilities?.voice === true,
            sms: plan.capabilities?.sms === true,
            fiveG: plan.capabilities?.fiveG === true
          },
          countries: supportedCountries, networkType: String(plan.network || plan.connectivity || ""),
          routingLocation: String(plan.region || ""), priceCents: Math.ceil(cost * 1.80 - 1e-9),
          currency: "USD", orderingEnabled: bitcallReady()
        };
      }).filter(Boolean);
    } catch (error) {
      console.error("[catalog/bitcall-esim]", JSON.stringify({ code: error.code || "BITCALL_ESIM_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
      warnings.push("eSIM plans are temporarily unavailable.");
    }
    try {
      const products = await getHlrProducts();
      hlrItems = products.filter(product =>
        ["hlr", "mnp", "nt"].includes(String(product?.category || "").toLowerCase()) &&
        String(product?.productCode || "").trim()
      ).map(product => {
        const category = String(product.category || "hlr").toLowerCase();
        const amount = Number(product.price?.amount), currency = String(product.price?.currency || "").toUpperCase();
        if (!Number.isFinite(amount) || amount <= 0) return null;
        let cost;
        try { cost = supplierPriceUsdCents(amount, currency); } catch { return null; }
        const title = category === "mnp" ? "MNP number portability" :
          category === "nt" ? "Number type lookup" : "HLR number lookup";
        return {
          id: sealCatalogProductToken({
            provider: "bitcall", productType: "hlr_lookup", productId: String(product.productCode),
            country: "us", productName: title
          }),
          title, lookupCategory: category, priceCents: Math.ceil(cost * 1.80 - 1e-9),
          currency: "USD", orderingEnabled: bitcallReady()
        };
      }).filter(Boolean);
    } catch (error) {
      console.error("[catalog/bitcall-hlr]", JSON.stringify({ code: error.code || "BITCALL_HLR_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
      warnings.push("Number lookup products are temporarily unavailable.");
    }
  }

  // Long-term rentals and dedicated numbers must be sourced from Bitcall.
  // Keep them unavailable until the supported Bitcall API and fulfilment flow are verified.

  if (process.env.PROXYCHEAP_API_KEY && process.env.PROXYCHEAP_API_SECRET) {
    try {
      proxyItems.push(...await mobileProxyRows());
      if (!proxyItems.length) warnings.push("Proxy-Cheap has no supported rotating mobile proxy service available.");
    } catch (error) {
      console.error("[catalog/proxycheap]", JSON.stringify({ code: error.code || "PROXYCHEAP_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
      warnings.push("Mobile proxy offers are temporarily unavailable.");
    }
  }

  const lockedMessage = "Offers are listed. Live purchases remain locked until payment and supplier fulfilment launch checks are confirmed.";
  const body = {
    ok: true, country, updatedAt: new Date().toISOString(), currency: "USD",
    countries: countries.map(({ code, name }) => ({ code, name })),
    taxNote: "Displayed prices are before applicable VAT or local sales taxes. Applicable taxes are added separately at checkout based on the customer's billing location.",
    sections: {
      sms: { ok: true, items, message: items.length ? (items.some(item => item.orderingEnabled) ? null : lockedMessage) : warnings[0] || "No in-stock OTP offers were returned for this country." },
      rentals: { ok: true, items: rentalItems, message: rentalItems.length ? "Long-term rental offers are listed. Checkout remains paused until the Bitcall purchase and delivery flow is verified." : "Bitcall lists long-term numbers in its customer panel, but VerifyFlow does not yet have a verified public catalogue and purchase API for this product. No prices or inventory are fabricated." },
      esim: { ok: true, items: esimItems, message: esimItems.length ? (esimItems.some(item => item.orderingEnabled) ? null : lockedMessage) : "No eSIM plans are currently available." },
      hlr: { ok: true, items: hlrItems, message: hlrItems.length ? (hlrItems.some(item => item.orderingEnabled) ? null : lockedMessage) : "No HLR products are currently available." },
      proxies: { ok: true, items: proxyItems, message: proxyItems.length ? (proxyItems.some(item => item.orderingEnabled) ? null : lockedMessage) : "Mobile proxy offers are not currently available." },
      dedicated: { ok: true, items: dedicatedItems, message: dedicatedItems.length ? "Dedicated number offers are listed. Checkout remains paused until the Bitcall purchase and delivery flow is verified." : "No verified Bitcall dedicated-number catalogue and purchase API is available to VerifyFlow yet." }
    },
    summary: { sms: items.length, rentals: rentalItems.length, esim: esimItems.length, proxies: proxyItems.length, dedicated: dedicatedItems.length, hlr: hlrItems.length },
    warnings
  };
  return json(res, 200, body, "public, s-maxage=30, stale-while-revalidate=120");
};
