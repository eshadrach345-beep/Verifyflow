"use strict";

const BASE_URL = "https://dashboard.voidmob.com/api/v1";
const TIMEOUT_MS = 15000;

function apiError(code, status = 502) {
  const error = new Error("VoidMob catalogue request failed.");
  error.code = code;
  error.status = status;
  return error;
}

async function request(path) {
  const key = String(process.env.VOIDMOB_API_KEY || "").trim();
  if (!key) throw apiError("VOIDMOB_NOT_CONFIGURED", 503);
  const url = new URL(BASE_URL + path);
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store"
    });
  } catch (cause) {
    const error = apiError(cause?.name === "TimeoutError" ? "VOIDMOB_TIMEOUT" : "VOIDMOB_NETWORK_ERROR");
    error.cause = cause;
    throw error;
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    const code = String(payload?.error?.code || payload?.code || "VOIDMOB_HTTP_" + response.status);
    const error = apiError(code, response.status || 502);
    error.providerMessage = String(payload?.error?.message || payload?.message || "").slice(0, 240);
    throw error;
  }
  return payload?.data !== undefined ? payload.data : payload;
}

async function getSmsServices(country = "us") {
  const data = await request("/services?country=" + encodeURIComponent(String(country || "us").toLowerCase()));
  return Array.isArray(data?.services) ? data.services : [];
}

async function getDedicatedCountries() {
  const data = await request("/dedicated/countries");
  return Array.isArray(data) ? data : Array.isArray(data?.countries) ? data.countries : [];
}

async function getProxyPlans() {
  const plans = [];
  let cursor = "";
  for (let page = 0; page < 20; page += 1) {
    const query = new URLSearchParams({ type: "all", limit: "200" });
    if (cursor) query.set("cursor", cursor);
    const data = await request("/proxy_plans?" + query.toString());
    plans.push(...(Array.isArray(data?.plans) ? data.plans : []));
    cursor = String(data?.next_cursor || "");
    if (!cursor) break;
    if (page === 19) throw apiError("VOIDMOB_PAGINATION_LIMIT");
  }
  return plans;
}

function retailPriceCents(costCents) {
  const cost = Number(costCents);
  if (!Number.isSafeInteger(cost) || cost <= 0) return null;
  // Use the same 80% profit-on-cost margin as VerifyFlow's proxy and RDP plans.
  return Math.ceil(cost * 1.8 - 1e-9);
}

function rentalRows(services, sealToken, country = "us") {
  const durations = [
    ["3D", 3, "ltr_3d_price_cents"],
    ["7D", 7, "ltr_7d_price_cents"],
    ["14D", 14, "ltr_14d_price_cents"],
    ["30D", 30, "ltr_30d_price_cents"]
  ];
  return (Array.isArray(services) ? services : []).map(service => {
    const options = durations.map(([term, days, field]) => {
      const supplierPriceCents = Number(service?.[field] || 0);
      const priceCents = retailPriceCents(supplierPriceCents);
      return priceCents ? { term, days, priceCents, supplierPriceCents } : null;
    }).filter(Boolean);
    if (!service?.id || !options.length) return null;
    return {
      id: sealToken({
        provider: "voidmob", productType: "long_term_number",
        productId: String(service.id), country: String(country || "us").toLowerCase(),
        productName: String(service.name || service.id)
      }),
      name: String(service.name || service.id),
      country: String(country || "us").toLowerCase(), countryCode: String(country || "us").toUpperCase(),
      available: service.available === true,
      availableCount: null,
      durations: options,
      orderingEnabled: false,
      supplier: "VoidMob"
    };
  }).filter(Boolean);
}

function dedicatedRows(countries, sealToken) {
  return (Array.isArray(countries) ? countries : []).map(country => {
    const code = String(country?.country || "").toLowerCase();
    const supplierPriceCents = Number(country?.quoted_price_cents);
    const priceCents = retailPriceCents(supplierPriceCents);
    if (!/^[a-z]{2}$/.test(code) || !priceCents) return null;
    return {
      id: sealToken({
        provider: "voidmob", productType: "dedicated_number",
        productId: code, country: code,
        productName: String(country.name || code.toUpperCase())
      }),
      name: String(country.name || code.toUpperCase()),
      country: code, countryCode: code.toUpperCase(),
      billingPeriod: "monthly",
      priceCents, supplierPriceCents,
      currency: "USD", inStock: country.in_stock === true,
      orderingEnabled: false, supplier: "VoidMob"
    };
  }).filter(Boolean);
}

function proxyRows(plans, sealToken) {
  return (Array.isArray(plans) ? plans : []).map(plan => {
    const supplierPriceCents = Number(plan?.quoted_price_cents);
    const priceCents = retailPriceCents(supplierPriceCents);
    const type = String(plan?.type || "").toLowerCase();
    if (!plan?.id || !priceCents || !["shared", "dedicated_standard"].includes(type)) return null;
    const country = String(plan.country || "us").toLowerCase();
    const days = Number(plan.duration_days || 0);
    return {
      id: sealToken({
        provider: "voidmob", productType: "mobile_proxy",
        productId: String(plan.id), country,
        productName: String(plan.name || "Mobile proxy")
      }),
      name: String(plan.name || (type === "shared" ? "Shared Mobile Proxy" : "Dedicated Mobile Proxy")),
      type, dataGb: plan.data_gb == null ? null : Number(plan.data_gb),
      durationDays: days, period: String(plan.period || ""),
      country: plan.country || null, carrier: plan.carrier || null,
      region: plan.region || null,
      priceCents, pricePerGbCents: type === "shared" && Number(plan.data_gb) > 0
        ? Math.ceil(priceCents / Number(plan.data_gb)) : null,
      pricePerDayCents: type !== "shared" && days > 0 ? Math.ceil(priceCents / days) : null,
      currency: "USD", available: plan.available === true,
      orderingEnabled: false, supplier: "VoidMob"
    };
  }).filter(Boolean);
}

module.exports = {
  request, getSmsServices, getDedicatedCountries, getProxyPlans,
  rentalRows, dedicatedRows, proxyRows, retailPriceCents
};
