"use strict";
const { getCatalog: getGrizzlySmsCatalog } = require("../lib/grizzlysms");
const { getCatalog: getFiveSimCatalog } = require("../lib/fivesim");
const { sealCatalogProductToken } = require("../lib/catalog-token");

function json(res, status, body, cacheControl = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function providerFulfilmentReady(prefix) {
  return process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env[prefix + "_FULFILMENT_ENABLED"] === "true" &&
    process.env[prefix + "_AUTOBUY_CONFIRMED"] === "true";
}
function unavailable(message) { return { ok: false, items: [], message }; }
async function safeRead(task) {
  try { return { ok: true, data: await task(), message: null }; }
  catch (error) {
    console.error("[catalog]", JSON.stringify({ code: error.code || "CATALOGUE_ERROR", status: error.status || null }));
    return { ok: false, data: null, message: "SMS catalogues are temporarily unavailable. Please refresh shortly." };
  }
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return json(res, 405, { ok: false, error: "Method not allowed." }); }
  const country = String(req.query?.country || "us").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(country)) return json(res, 400, { ok: false, error: "Enter a valid two-letter country code." });
  const [grizzly, fiveSim] = await Promise.all([
    process.env.GRIZZLYSMS_API_KEY ? safeRead(() => getGrizzlySmsCatalog(country)) : Promise.resolve({ ok: false, data: null }),
    process.env.FIVESIM_API_KEY ? safeRead(() => getFiveSimCatalog(country)) : Promise.resolve({ ok: false, data: null })
  ]);
  const grizzlyReady = providerFulfilmentReady("GRIZZLYSMS");
  const fiveSimReady = providerFulfilmentReady("FIVESIM");
  const mapItems = (result, provider, ready) => (result.data?.items || []).map(item => ({
    id: sealCatalogProductToken({
      provider, productType: "sms_otp", productId: String(item.id),
      country: String(item.countryCode || country).toLowerCase(),
      ...(item.countryId == null ? {} : { countryId: Number(item.countryId) }),
      productName: String(item.name || item.id)
    }),
    name: item.name, available: Boolean(item.available) && ready,
    orderingEnabled: ready, supportsVerificationMethods: false,
    priceCents: Number(item.priceCents), currency: "USD"
  }));
  const items = [...mapItems(grizzly, "grizzlysms", grizzlyReady), ...mapItems(fiveSim, "fivesim", fiveSimReady)];
  const ok = grizzly.ok || fiveSim.ok;
  const countries = [...(grizzly.data?.countries || []), ...(fiveSim.data?.countries || [])];
  const byCode = new Map();
  for (const item of countries) {
    const code = String(item?.code || "").toLowerCase();
    if (/^[a-z]{2}$/.test(code) && !byCode.has(code)) byCode.set(code, { code, name: String(item.name || code) });
  }
  if (!byCode.has("us") && (process.env.GRIZZLYSMS_API_KEY || process.env.FIVESIM_API_KEY)) byCode.set("us", { code: "us", name: "United States" });
  const sections = {
    sms: { ok, items, message: items.length ? (items.some(item => item.orderingEnabled) ? null : "OTP ordering is temporarily paused while supplier auto-buy is being enabled.") : "SMS catalogues are temporarily unavailable." },
    rentals: unavailable("This category is temporarily unavailable."),
    esim: unavailable("This category is temporarily unavailable."),
    proxies: unavailable("This category is temporarily unavailable."),
    dedicated: unavailable("This category is temporarily unavailable.")
  };
  return json(res, 200, {
    ok, country, updatedAt: new Date().toISOString(), currency: "USD",
    countries: [...byCode.values()].sort((a,b) => a.code === "us" ? -1 : b.code === "us" ? 1 : a.name.localeCompare(b.name)),
    taxNote: "Displayed prices are before applicable VAT or local sales taxes. These are added separately at checkout based on the customer's billing location.",
    sections, summary: { sms: items.length, rentals: 0, esim: 0, proxies: 0, dedicated: 0 }
  }, "public, s-maxage=300, stale-while-revalidate=3600");
};
