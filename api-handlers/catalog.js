"use strict";
const { getEsimPlans, getHlrProducts, supplierPriceUsdCents, retailPriceCents } = require("../lib/bitcall");
const { getCatalog: getGrizzlyCatalog } = require("../lib/grizzlysms");
const { getCatalog: getFiveSimCatalog } = require("../lib/fivesim");
const { sealCatalogProductToken } = require("../lib/catalog-token");

function json(res, status, body, cacheControl = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function providerReady(provider) {
  const prefix = provider === "grizzlysms" ? "GRIZZLYSMS" : "FIVESIM";
  return process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env[prefix + "_FULFILMENT_ENABLED"] === "true" &&
    process.env[prefix + "_AUTOBUY_CONFIRMED"] === "true";
}
function bitcallReady() {
  return process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.BITCALL_FULFILMENT_ENABLED === "true" &&
    process.env.BITCALL_AUTOBUY_CONFIRMED === "true";
}
function unavailable(message) { return { ok: false, items: [], message }; }
function validCountry(value) {
  const code = String(value || "").trim().toLowerCase();
  return /^[a-z]{2}$/.test(code) ? code : "";
}
function mergeCountries(...lists) {
  const map = new Map();
  for (const list of lists) for (const row of Array.isArray(list) ? list : []) {
    const code = validCountry(row.code);
    const name = String(row.name || "").trim();
    if (code && name && !map.has(code)) map.set(code, { code, name });
  }
  return [...map.values()].sort((a, b) => a.code === "us" ? -1 : b.code === "us" ? 1 : a.name.localeCompare(b.name));
}
function otpItems(provider, catalog, country) {
  return (Array.isArray(catalog?.items) ? catalog.items : []).map(row => {
    const productId = String(row.id || "");
    const name = String(row.name || productId || "SMS verification");
    const priceCents = Number(row.priceCents);
    const availableCount = Number(row.availableCount || 0);
    if (!productId || !Number.isSafeInteger(priceCents) || priceCents <= 0 || availableCount <= 0) return null;
    return {
      id: sealCatalogProductToken({
        provider, productType: "sms_otp", productId, country,
        countryCode: country, productName: name
      }),
      name,
      countryCode: country.toUpperCase(),
      countryName: String(row.countryName || catalog.countryName || country.toUpperCase()),
      available: true,
      orderingEnabled: providerReady(provider),
      supportsVerificationMethods: false,
      priceCents,
      currency: "USD"
    };
  }).filter(Boolean);
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return json(res, 405, { ok: false, error: "Method not allowed." }); }
  const country = validCountry(req.query?.country || "us");
  if (!country) return json(res, 400, { ok: false, error: "Enter a valid two-letter country code." });

  const warnings = [];
  let grizzly = { countries: [], items: [] };
  let fiveSim = { countries: [], items: [] };
  const calls = [];
  if (process.env.GRIZZLYSMS_API_KEY) calls.push(getGrizzlyCatalog(country).then(data => { grizzly = data; }).catch(error => {
    warnings.push("GrizzlySMS catalogue is temporarily unavailable.");
    console.error("[catalog/grizzlysms]", JSON.stringify({ code: error.code || "GRIZZLYSMS_CATALOG_ERROR", status: error.status || null }));
  }));
  if (process.env.FIVESIM_API_KEY) calls.push(getFiveSimCatalog(country).then(data => { fiveSim = data; }).catch(error => {
    warnings.push("5SIM catalogue is temporarily unavailable.");
    console.error("[catalog/fivesim]", JSON.stringify({ code: error.code || "FIVESIM_CATALOG_ERROR", status: error.status || null }));
  }));
  await Promise.all(calls);
  const countries = mergeCountries(grizzly.countries, fiveSim.countries);
  const items = [
    ...otpItems("grizzlysms", grizzly, country),
    ...otpItems("fivesim", fiveSim, country)
  ];

  let esimItems = [], hlrItems = [];
  let esimMessage = "eSIM catalogue is not currently available.";
  let hlrMessage = "HLR lookup catalogue is not currently available.";
  if (process.env.BITCALL_KEY_ID && process.env.BITCALL_API_SECRET) {
    try {
      const plans = await getEsimPlans();
      esimItems = plans.items.map(plan => {
        const planId = String(plan?.planId || "");
        const supportedCountries = Array.isArray(plan?.countries) ? plan.countries.map(value => String(value).toUpperCase()).filter(value => /^[A-Z]{2}$/.test(value)) : [];
        const countryCode = String(plan?.countryCode || supportedCountries[0] || "US").toUpperCase();
        const amount = Number(plan?.price?.amount);
        const currency = String(plan?.price?.currency || "").toUpperCase();
        if (!/^pln_[A-Za-z0-9_-]{20,128}$/.test(planId) || !Number.isFinite(amount) || amount <= 0) return null;
        const cost = supplierPriceUsdCents(amount, currency);
        return {
          id: sealCatalogProductToken({ provider: "bitcall", productType: "esim", productId: planId, country: countryCode.toLowerCase(), productName: String(plan.name || "eSIM data plan") }),
          title: String(plan.name || "eSIM data plan"),
          dataGb: plan.unlimitedData ? null : Number.isFinite(Number(plan.dataMb)) ? Math.round(Number(plan.dataMb) / 1024 * 100) / 100 : null,
          unlimited: Boolean(plan.unlimitedData), validityDays: Number(plan.validityDays) || null,
          countries: supportedCountries, networkType: String(plan.network || plan.connectivity || ""),
          routingLocation: String(plan.region || ""), priceCents: retailPriceCents(cost),
          currency: "USD", orderingEnabled: false
        };
      }).filter(Boolean);
      esimMessage = esimItems.length ? "eSIM plans are listed. Purchases will be enabled after secure installation-code delivery is completed." : "No eSIM plans are currently available.";
    } catch (error) {
      console.error("[catalog/esim]", JSON.stringify({ code: error.code || "BITCALL_ESIM_CATALOGUE_ERROR", status: error.status || null }));
      esimMessage = "eSIM catalogue is temporarily unavailable.";
    }
    try {
      const products = await getHlrProducts();
      hlrItems = products.filter(product => String(product?.category || "").toLowerCase() === "hlr" && String(product?.productCode || "").trim()).map(product => {
        const amount = Number(product.price?.amount), currency = String(product.price?.currency || "").toUpperCase();
        if (!Number.isFinite(amount) || amount <= 0) return null;
        const cost = supplierPriceUsdCents(amount, currency);
        return {
          id: sealCatalogProductToken({ provider: "bitcall", productType: "hlr_lookup", productId: String(product.productCode), country: "us", productName: "HLR number lookup" }),
          title: "HLR number lookup", priceCents: retailPriceCents(cost), currency: "USD", orderingEnabled: bitcallReady()
        };
      }).filter(Boolean);
      hlrMessage = hlrItems.length ? bitcallReady() ? null : "HLR catalogue is available, but live purchases remain locked pending launch approval." : "No HLR products are currently available.";
    } catch (error) {
      console.error("[catalog/hlr]", JSON.stringify({ code: error.code || "BITCALL_HLR_CATALOGUE_ERROR", status: error.status || null }));
      hlrMessage = "HLR lookup catalogue is temporarily unavailable.";
    }
  }

  const smsMessage = items.length
    ? (items.some(item => item.orderingEnabled) ? null : "OTP offers are available. Live supplier purchases remain locked pending final launch approval.")
    : warnings.length ? warnings.join(" ") : "No in-stock OTP offers were returned for this country.";
  const body = {
    ok: true, country, updatedAt: new Date().toISOString(), currency: "USD", countries,
    taxNote: "Displayed prices are before applicable VAT or local sales taxes. Applicable taxes are added separately at checkout based on the customer's billing location.",
    sections: {
      sms: { ok: true, items, message: smsMessage },
      rentals: unavailable("Long-term number offers are not currently available."),
      esim: { ok: true, items: esimItems, message: esimMessage },
      hlr: { ok: true, items: hlrItems, message: hlrMessage },
      proxies: unavailable("This category is not currently offered."),
      dedicated: unavailable("Dedicated number offers are not currently available.")
    },
    summary: { sms: items.length, rentals: 0, esim: esimItems.length, proxies: 0, dedicated: 0, hlr: hlrItems.length }
  };
  return json(res, 200, body, "public, s-maxage=60, stale-while-revalidate=300");
};
