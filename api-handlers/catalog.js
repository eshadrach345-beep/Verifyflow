"use strict";
const {
  getOtpCountries, getOtpServices, getEsimPlans, getHlrProducts, supplierPriceUsdCents, retailPriceCents
} = require("../lib/bitcall");
const { sealCatalogProductToken } = require("../lib/catalog-token");

function json(res, status, body, cacheControl = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function providerFulfilmentReady() {
  return process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.BITCALL_FULFILMENT_ENABLED === "true" &&
    process.env.BITCALL_AUTOBUY_CONFIRMED === "true";
}
function isoCountry(countryCode) {
  const match = String(countryCode || "").match(/^([A-Z]{2})_[A-Za-z0-9_-]+$/);
  return match ? match[1].toLowerCase() : "";
}
function unavailable(message) { return { ok: false, items: [], message }; }

module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return json(res, 405, { ok: false, error: "Method not allowed." }); }
  const country = String(req.query?.country || "us").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(country)) return json(res, 400, { ok: false, error: "Enter a valid two-letter country code." });
  if (!process.env.BITCALL_KEY_ID || !process.env.BITCALL_API_SECRET) {
    return json(res, 200, {
      ok: false, country, updatedAt: new Date().toISOString(), currency: "USD", countries: [],
      taxNote: "Displayed prices are before applicable VAT or local sales taxes.",
      sections: {
        sms: unavailable("OTP catalogue is being connected. Please check again shortly."),
        rentals: unavailable("Long-term number offers will appear when Bitcall exposes supported rental products."),
        esim: { ok: true, items: esimItems, message: esimMessage },
        hlr: { ok: true, items: hlrItems, message: hlrMessage },
        proxies: unavailable("This category is not currently offered."),
        dedicated: unavailable("Dedicated number offers will appear when supported by the supplier API."),
        hlr: unavailable("HLR lookup catalogue is being connected.")
      },
      summary: { sms: 0, rentals: 0, esim: 0, proxies: 0, dedicated: 0, hlr: 0 }
    }, "private, no-store");
  }

  try {
    const sourceCountries = await getOtpCountries();
    const countriesByIso = new Map();
    for (const item of sourceCountries) {
      const code = isoCountry(item?.countryCode);
      if (!code || !String(item?.name || "").trim()) continue;
      if (!countriesByIso.has(code)) countriesByIso.set(code, { code, name: String(item.name).trim() });
    }
    const countryCodes = sourceCountries
      .map(item => String(item?.countryCode || ""))
      .filter(code => isoCountry(code) === country);
    const offersByServiceId = new Map();
    for (const countryCode of countryCodes) {
      const catalogue = await getOtpServices(countryCode);
      for (const service of catalogue.items) {
        for (const pool of Array.isArray(service.pools) ? service.pools : []) {
          const serviceId = String(pool?.serviceId || "");
          const availableCount = Number(pool?.availableCount || 0);
          const amount = Number(pool?.price?.amount);
          const currency = String(pool?.price?.currency || "").toUpperCase();
          if (!serviceId || availableCount <= 0 || !Number.isFinite(amount) || amount <= 0) continue;
          const costUsdCents = supplierPriceUsdCents(amount, currency);
          const item = {
            id: sealCatalogProductToken({
              provider: "bitcall", productType: "sms_otp", productId: serviceId,
              country, countryCode, productName: String(service.name || service.slug || serviceId)
            }),
            name: String(service.name || service.slug || "SMS verification"),
            countryCode: country.toUpperCase(),
            countryName: countriesByIso.get(country)?.name || country.toUpperCase(),
            available: true,
            orderingEnabled: providerFulfilmentReady(),
            supportsVerificationMethods: false,
            priceCents: retailPriceCents(costUsdCents),
            currency: "USD"
          };
          offersByServiceId.set(serviceId, item);
        }
      }
    }
    const items = [...offersByServiceId.values()];
    let esimItems = [];
    let hlrItems = [];
    let hlrMessage = "HLR lookup catalogue is temporarily unavailable.";
    let esimMessage = "eSIM catalogue is temporarily unavailable.";
    try {
      const plans = await getEsimPlans();
      esimItems = plans.items.map(plan => {
        const planId = String(plan?.planId || "");
        const countries = Array.isArray(plan?.countries) ? plan.countries.map(value => String(value).toUpperCase()).filter(value => /^[A-Z]{2}$/.test(value)) : [];
        const countryCode = String(plan?.countryCode || countries[0] || "US").toUpperCase();
        const amount = Number(plan?.price?.amount);
        const currency = String(plan?.price?.currency || "").toUpperCase();
        if (!/^pln_[A-Za-z0-9_-]{20,128}$/.test(planId) || !Number.isFinite(amount) || amount <= 0) return null;
        const costUsdCents = supplierPriceUsdCents(amount, currency);
        return {
          id: sealCatalogProductToken({
            provider: "bitcall", productType: "esim", productId: planId,
            country: countryCode.toLowerCase(), productName: String(plan.name || "eSIM data plan")
          }),
          title: String(plan.name || "eSIM data plan"),
          dataGb: plan.unlimitedData ? null : Number.isFinite(Number(plan.dataMb)) ? Math.round(Number(plan.dataMb) / 1024 * 100) / 100 : null,
          unlimited: Boolean(plan.unlimitedData),
          validityDays: Number(plan.validityDays) || null,
          countries,
          networkType: String(plan.network || plan.connectivity || ""),
          routingLocation: String(plan.region || ""),
          priceCents: retailPriceCents(costUsdCents),
          currency: "USD",
          orderingEnabled: false
        };
      }).filter(Boolean);
      esimMessage = esimItems.length ? "eSIM plans are listed. Purchases will be enabled after secure installation-code delivery is completed." : "No eSIM plans are currently available.";
    } catch (error) {
      console.error("[catalog/esim]", JSON.stringify({ code: error.code || "BITCALL_ESIM_CATALOGUE_ERROR", status: error.status || null }));
      esimMessage = error.code === "BITCALL_EUR_USD_RATE_MISSING" || error.code === "BITCALL_EUR_USD_RATE_INVALID"
        ? "eSIM prices are temporarily unavailable while the EUR-to-USD rate is configured."
        : "eSIM catalogue is temporarily unavailable.";
    }
    try {
      const products = await getHlrProducts();
      hlrItems = products.filter(product => String(product?.category || "").toLowerCase() === "hlr" && String(product?.productCode || "").trim())
        .map(product => {
          const amount = Number(product.price?.amount);
          const currency = String(product.price?.currency || "").toUpperCase();
          if (!Number.isFinite(amount) || amount <= 0) return null;
          const costUsdCents = supplierPriceUsdCents(amount, currency);
          return {
            id: sealCatalogProductToken({
              provider: "bitcall", productType: "hlr_lookup",
              productId: String(product.productCode), country: "us",
              productName: "HLR number lookup"
            }),
            title: "HLR number lookup",
            productCodeLabel: String(product.productCode),
            priceCents: retailPriceCents(costUsdCents),
            currency: "USD",
            orderingEnabled: providerFulfilmentReady()
          };
        }).filter(Boolean);
      hlrMessage = hlrItems.length
        ? providerFulfilmentReady() ? null : "HLR catalogue is available, but live supplier purchases remain locked pending final launch approval."
        : "No HLR products are currently available.";
    } catch (error) {
      console.error("[catalog/hlr]", JSON.stringify({ code: error.code || "BITCALL_HLR_CATALOGUE_ERROR", status: error.status || null }));
      hlrMessage = error.code === "BITCALL_EUR_USD_RATE_MISSING" || error.code === "BITCALL_EUR_USD_RATE_INVALID"
        ? "HLR prices are temporarily unavailable while the EUR-to-USD rate is configured."
        : "HLR lookup catalogue is temporarily unavailable.";
    }
    const ready = providerFulfilmentReady();
    const countryList = [...countriesByIso.values()].sort((a, b) =>
      a.code === "us" ? -1 : b.code === "us" ? 1 : a.name.localeCompare(b.name));
    const message = !items.length
      ? "No in-stock OTP offers were returned for this country."
      : ready ? null : "OTP catalogue is available, but live supplier purchases remain locked pending final launch approval.";
    return json(res, 200, {
      ok: true, country, updatedAt: new Date().toISOString(), currency: "USD",
      countries: countryList,
      taxNote: "Displayed prices are before applicable VAT or local sales taxes. These are added separately at checkout based on the customer's billing location.",
      sections: {
        sms: { ok: true, items, message },
        rentals: unavailable("Long-term number offers will appear when Bitcall exposes supported rental products."),
        esim: unavailable("eSIM catalogue is being connected."),
        proxies: unavailable("This category is not currently offered."),
        dedicated: unavailable("Dedicated number offers will appear when supported by the supplier API.")
      },
      summary: { sms: items.length, rentals: 0, esim: esimItems.length, proxies: 0, dedicated: 0, hlr: hlrItems.length }
    }, "public, s-maxage=60, stale-while-revalidate=300");
  } catch (error) {
    console.error("[catalog]", JSON.stringify({ code: error.code || "BITCALL_CATALOGUE_ERROR", status: error.status || null }));
    const message = error.code === "BITCALL_EUR_USD_RATE_MISSING" || error.code === "BITCALL_EUR_USD_RATE_INVALID"
      ? "OTP prices are temporarily unavailable while the EUR-to-USD rate is configured."
      : error.code === "BITCALL_NOT_CONFIGURED"
        ? "OTP catalogue is being connected. Please check again shortly."
        : "Bitcall OTP catalogue is temporarily unavailable. Please refresh shortly.";
    return json(res, 200, {
      ok: false, country, updatedAt: new Date().toISOString(), currency: "USD", countries: [],
      sections: {
        sms: unavailable(message),
        rentals: unavailable("Long-term number offers are not currently available."),
        esim: unavailable("eSIM catalogue is being connected."),
        proxies: unavailable("This category is not currently offered."),
        dedicated: unavailable("Dedicated number offers are not currently available."),
        hlr: unavailable("HLR lookup catalogue is temporarily unavailable.")
      },
      summary: { sms: 0, rentals: 0, esim: 0, proxies: 0, dedicated: 0 }
    }, "private, no-store");
  }
};
