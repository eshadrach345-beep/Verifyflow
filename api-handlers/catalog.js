"use strict";

const {
  getOtpCountries, getOtpServices, getEsimPlans, getHlrProducts,
  supplierPriceUsdCents, retailPriceCents, otpRetailPriceCents
} = require("../lib/bitcall");
const { sealCatalogProductToken } = require("../lib/catalog-token");
const proxycheap = require("../lib/proxycheap");
const voidmob = require("../lib/voidmob");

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
  const result = [];
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    const providerCode = String(row?.countryCode || row?.country_code || row?.code || row?.id || "").trim();
    const iso = String(row?.iso2 || row?.isoCode || row?.countryIso || row?.alpha2 ||
      (providerCode.match(/^([a-z]{2})(?:[_-]|$)/i) || [])[1] || "").trim().toLowerCase();
    const name = String(row?.name || row?.countryName || row?.country_name || row?.label || "").trim();
    if (!/^[a-z]{2}$/.test(iso) || !providerCode || !name || seen.has(iso)) continue;
    seen.add(iso);
    result.push({ code: iso, name, providerCode });
  }
  return result.sort((a, b) => a.code === "us" ? -1 : b.code === "us" ? 1 : a.name.localeCompare(b.name));
}
function otpItems(catalog, country, countryName, providerCode) {
  const cheapest = new Map();
  const normalize = value => String(value || "").normalize("NFKD")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const service of Array.isArray(catalog?.items) ? catalog.items : []) {
    for (const pool of Array.isArray(service?.pools) ? service.pools : []) {
      const serviceId = String(pool?.serviceId || pool?.id || "").trim();
      const amount = Number(pool?.price?.amount);
      const currency = String(pool?.price?.currency || "").toUpperCase();
      const availableCount = Number(pool?.availableCount || 0);
      if (!serviceId || !Number.isFinite(amount) || amount <= 0 || availableCount <= 0) continue;
      let cost;
      try { cost = supplierPriceUsdCents(amount, currency); } catch { continue; }
      const name = String(service.name || service.slug || serviceId);
      const item = {
        id: sealCatalogProductToken({
          provider: "bitcall", productType: "sms_otp", productId: serviceId,
          country, countryCode: providerCode, productName: name
        }),
        name, countryCode: country.toUpperCase(), countryName,
        available: true, availableCount, orderingEnabled: bitcallReady(),
        supportsVerificationMethods: false,
        priceCents: otpRetailPriceCents(cost), currency: "USD"
      };
      // Bitcall can return several supplier pools for the same app and country.
      // Publish only the cheapest in-stock pool and keep its exact service ID
      // so the checkout quote refers to the same pool as the displayed price.
      const key = normalize(name) + "|" + country.toLowerCase();
      const previous = cheapest.get(key);
      if (!previous || item.priceCents < previous.priceCents ||
          (item.priceCents === previous.priceCents && item.availableCount > previous.availableCount)) {
        cheapest.set(key, item);
      }
    }
  }
  return [...cheapest.values()];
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
        const services = await getOtpServices(selected.providerCode);
        items = otpItems(services, country, selected.name, selected.providerCode);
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

  if (process.env.VOIDMOB_API_KEY) {
    try {
      // VoidMob currently supports long-term rentals in the US only. Do not pass
      // the customer's OTP country here: doing so returns INVALID_CATALOG_SELECTION.
      const services = await voidmob.getSmsServices("us");
      rentalItems = voidmob.rentalRows(services, sealCatalogProductToken, "us");
      if (!rentalItems.length) warnings.push("VoidMob returned no long-term rental offers for the US.");
    } catch (error) {
      console.error("[catalog/voidmob-rentals]", JSON.stringify({ code: error.code || "VOIDMOB_RENTAL_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
      warnings.push("Long-term number rental offers are temporarily unavailable.");
    }
    try {
      const countriesAvailable = await voidmob.getDedicatedCountries();
      dedicatedItems = voidmob.dedicatedRows(countriesAvailable, sealCatalogProductToken);
      if (!dedicatedItems.length) warnings.push("VoidMob returned no in-stock dedicated number countries.");
    } catch (error) {
      console.error("[catalog/voidmob-dedicated]", JSON.stringify({ code: error.code || "VOIDMOB_DEDICATED_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
      warnings.push("Dedicated number offers are temporarily unavailable.");
    }
    try {
      const plans = await voidmob.getProxyPlans();
      proxyItems.push(...voidmob.proxyRows(plans, sealCatalogProductToken));
    } catch (error) {
      console.error("[catalog/voidmob-proxies]", JSON.stringify({ code: error.code || "VOIDMOB_PROXY_CATALOGUE_ERROR", status: error.status || null, message: error.providerMessage || null }));
      warnings.push("VoidMob mobile proxy offers are temporarily unavailable.");
    }
  }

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
      rentals: { ok: true, items: rentalItems, message: rentalItems.length ? "Long-term rental offers are listed. Checkout remains paused until VoidMob purchase and delivery handling is completed." : "Long-term number rental offers are not currently available." },
      esim: { ok: true, items: esimItems, message: esimItems.length ? (esimItems.some(item => item.orderingEnabled) ? null : lockedMessage) : "No eSIM plans are currently available." },
      hlr: { ok: true, items: hlrItems, message: hlrItems.length ? (hlrItems.some(item => item.orderingEnabled) ? null : lockedMessage) : "No HLR products are currently available." },
      proxies: { ok: true, items: proxyItems, message: proxyItems.length ? (proxyItems.some(item => item.orderingEnabled) ? null : lockedMessage) : "Mobile proxy offers are not currently available." },
      dedicated: { ok: true, items: dedicatedItems, message: dedicatedItems.length ? "Dedicated number offers are listed. Checkout remains paused until VoidMob purchase and delivery handling is completed." : "Dedicated number offers are not currently available." }
    },
    summary: { sms: items.length, rentals: rentalItems.length, esim: esimItems.length, proxies: proxyItems.length, dedicated: dedicatedItems.length, hlr: hlrItems.length },
    warnings
  };
  return json(res, 200, body, "public, s-maxage=30, stale-while-revalidate=120");
};
