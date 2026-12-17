"use strict";

const { retailPriceCents } = require("../lib/retail-pricing");
const { otpRetailPriceCents } = require("../lib/fivesim-otp-pricing");
const { sealCatalogProductToken } = require("../lib/catalog-token");
const fivesim = require("../lib/fivesim");
const herosms = require("../lib/herosms");
const voidmob = require("../lib/voidmob");
const proxycheap = require("../lib/proxycheap");
const { listManualServices } = require("../lib/manual-services");
const { cached, withDeadline } = require("../lib/memo-cache");
const { triggerHeldOrderRetry, triggerPaymentReminders } = require("../lib/order-sweeper");

function json(res, status, body, cacheControl = "private, no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function fivesimReady() {
  return Boolean(process.env.FIVESIM_API_KEY) &&
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.FIVESIM_FULFILMENT_ENABLED === "true" &&
    process.env.FIVESIM_AUTOBUY_CONFIRMED === "true";
}
// HeroSMS sells WhatsApp numbers (HEROSMS_OTP_SERVICES) in place of 5SIM once both switches are on.
function herosmsReady() {
  return Boolean(process.env.HEROSMS_API_KEY) &&
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.HEROSMS_FULFILMENT_ENABLED === "true" &&
    process.env.HEROSMS_AUTOBUY_CONFIRMED === "true";
}
function voidmobReady() {
  return Boolean(process.env.VOIDMOB_API_KEY) &&
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
    process.env.VOIDMOB_FULFILMENT_ENABLED === "true" &&
    process.env.VOIDMOB_AUTOBUY_CONFIRMED === "true";
}
function otpPopularity(value) {
  const name = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = [
    ["whatsapp", ["whatsapp", "wa", "whats app"]],
    ["telegram", ["telegram", "tg"]],
    ["gmail", ["gmail", "google mail", "google"]],
    ["instagram", ["instagram", "insta"]],
    ["facebook", ["facebook", "fb"]],
    ["tiktok", ["tiktok", "tik tok"]],
    ["discord", ["discord"]], ["microsoft", ["microsoft"]],
    ["outlook", ["outlook"]], ["amazon", ["amazon"]],
    ["apple", ["apple", "icloud"]], ["snapchat", ["snapchat"]],
    ["uber", ["uber"]], ["binance", ["binance"]],
    ["paypal", ["paypal"]], ["steam", ["steam"]],
    ["x com", ["x com", "twitter"]], ["yahoo", ["yahoo"]],
    ["twitch", ["twitch"]], ["reddit", ["reddit"]],
    ["linkedin", ["linkedin"]], ["openai", ["openai", "chatgpt"]]
  ];
  const index = aliases.findIndex(([, names]) => names.some(app =>
    name === app || name.startsWith(app + " ") || name.includes(" " + app + " ") || name.endsWith(" " + app)
  ));
  return index < 0 ? aliases.length : index;
}
function otpDisplayName(value) {
  const raw = String(value || "").trim();
  const key = raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = { wa: "WhatsApp", "whats app": "WhatsApp", tg: "Telegram", insta: "Instagram", fb: "Facebook", "tik tok": "TikTok", "google mail": "Gmail", icloud: "Apple" };
  return aliases[key] || raw;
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
function proxyChoiceRows(value) {
  if (Array.isArray(value)) return value.map(item => {
    if (typeof item === "string" || typeof item === "number") return { id: String(item), label: String(item) };
    if (!item || typeof item !== "object") return null;
    const id = item.id ?? item.code ?? item.value ?? item.name ?? item.label;
    if (id == null || id === "") return null;
    return { id: String(id), label: String(item.label ?? item.name ?? item.value ?? id),
      region: item.region ? String(item.region) : undefined,
      isps: Array.isArray(item.isps) ? item.isps.map(String) : undefined };
  }).filter(Boolean);
  if (value && typeof value === "object") return Object.entries(value).map(([id, item]) => ({
    id: String(id), label: String(item?.label || item?.name || id),
    isps: Array.isArray(item?.isps) ? item.isps.map(String) : undefined
  }));
  return [];
}
function proxyChoiceMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([country, rows]) => [String(country).toUpperCase(), proxyChoiceRows(rows)]));
}
function proxyPublicServiceName(serviceId) {
  const names = {
    "dedicated-mobile": "Static Mobile Proxy",
    "rotating-mobile": "Rotating Mobile Proxy",
    "rotating-residential": "Rotating Residential Proxy",
    "static-datacenter-ipv4": "Static Datacenter IPv4 Proxy",
    "static-datacenter-ipv6": "Static Datacenter IPv6 Proxy",
    "static-residential-ipv4": "Static Residential IPv4 Proxy",
    "static-residential-ipv6": "Static Residential IPv6 Proxy"
  };
  return names[String(serviceId || "").toLowerCase()] || "Proxy Service";
}
function proxyPublicPlanName(planId, index) {
  const names = { basic: "Basic", standard: "Standard", premium: "Premium", dedicated: "Dedicated" };
  return names[String(planId || "").toLowerCase()] || "Package " + (index + 1);
}
const MINUTE = 60 * 1000;
const nonEmptyArray = value => Array.isArray(value) && value.length > 0;
async function mobileProxyRows() {
  const raw = await cached("proxycheap:services", { ttlMs: 30 * MINUTE, staleMs: 6 * 60 * MINUTE }, () => proxycheap.getServices());
  const services = proxyServiceRows(raw);
  const choices = services.flatMap(service => {
    const serviceId = String(service?.id || service?.serviceId || "").trim();
    if (!serviceId) return [];
    const plans = Array.isArray(service.plans) && service.plans.length ? service.plans : [null];
    return plans.map((plan, planIndex) => ({ serviceId, serviceName: proxyPublicServiceName(serviceId), plan, planIndex }));
  });
  const results = new Array(choices.length);
  const skipped = [];
  let nextIndex = 0;
  async function quoteNext() {
    while (true) {
      const index = nextIndex++;
      if (index >= choices.length) return;
      const { serviceId, serviceName, plan, planIndex } = choices[index];
      const planId = plan?.id || plan?.planId || null;
      const planName = plan ? proxyPublicPlanName(planId, planIndex) : "";
      const trafficBased = ["rotating-mobile", "rotating-residential"].includes(serviceId.toLowerCase());
      const configInput = trafficBased ? { traffic: 1 } : { quantity: 1, months: 1 };
      try {
        // Each option is quoted at most every 10 minutes. An option Proxy-Cheap
        // rejects (for example HTTP 422) is skipped for 30 minutes instead of
        // slowing down every catalogue request.
        results[index] = await cached("proxycheap:option:" + serviceId + ":" + (planId || "default"),
          { ttlMs: 10 * MINUTE, staleMs: 50 * MINUTE, staleOnErrorMs: 6 * 60 * MINUTE, failTtlMs: 30 * MINUTE },
          async () => {
            const setup = await proxycheap.getSetup(serviceId, planId || undefined);
            const proxySetup = {
              countries: proxyChoiceRows(setup?.countries),
              regions: proxyChoiceMap(setup?.regions),
              cities: proxyChoiceMap(setup?.cities),
              isps: proxyChoiceMap(setup?.isps)
            };
            if (!proxySetup.countries.length) {
              const inferred = [...new Set([...Object.keys(proxySetup.regions), ...Object.keys(proxySetup.cities), ...Object.keys(proxySetup.isps)])];
              proxySetup.countries = inferred.map(code => ({ id: code, label: code }));
            }
            // Some Proxy-Cheap products refuse a bare "1 IP, no location" quote
            // (HTTP 422): they need a country/ISP or a larger minimum order.
            // Try the plain quote first, then the supplier's own first location,
            // then common minimum quantities, and keep the first one it accepts.
            const firstCountry = proxySetup.countries[0]?.id || "";
            const firstIsp = firstCountry ? (proxySetup.isps[String(firstCountry).toUpperCase()] || [])[0]?.id || "" : "";
            const located = firstCountry ? { country: firstCountry } : {};
            const variants = [configInput, { ...configInput, ...located }];
            if (firstIsp) variants.push({ ...configInput, ...located, ispId: firstIsp });
            if (!trafficBased) for (const quantity of [5, 10, 25]) variants.push({ ...configInput, ...located, ...(firstIsp ? { ispId: firstIsp } : {}), quantity });
            let config = null, rawPrice = null, lastError = null;
            for (const input of variants) {
              try {
                const candidate = proxycheap.buildProxyConfig(serviceId, input, planId || undefined);
                rawPrice = await proxycheap.getPrice(serviceId, candidate);
                config = candidate;
                break;
              } catch (error) {
                lastError = error;
                if (!(error.status === 422 || error.status === 400 || error.code === "PROXYCHEAP_INVALID_INPUT")) throw error;
              }
            }
            if (!config) throw lastError || Object.assign(new Error("Proxy option could not be quoted."), { code: "PROXYCHEAP_QUOTE_UNAVAILABLE" });
            const quote = proxycheap.quotePrice(rawPrice);
            const minQuantity = !trafficBased && config.quantity > 1 ? config.quantity : 1;
            const customerName = serviceName + (planName ? " · " + planName : "");
            const token = sealCatalogProductToken({
              provider: "proxycheap", productType: "mobile_proxy", productId: serviceId,
              planId: planId || undefined, productName: customerName
            });
            return {
              id: token,
              name: customerName,
              familyName: serviceName,
              familyId: serviceId,
              planName,
              description: trafficBased
                ? "Rotating proxy with a supplier-priced traffic allowance. Change the GB amount to see a fresh price."
                : minQuantity > 1
                  ? "Static proxy package sold in sets of at least " + minQuantity + " IPs. The displayed price is a live quote for " + minQuantity + " IPs for one month; term and supported location choices are configurable."
                  : "Static proxy package. The displayed price is a live quote for one IP and one month; quantity, term and supported location choices are configurable.",
              minQuantity,
              type: trafficBased ? "shared" : "dedicated_standard",
              dataGb: trafficBased ? 1 : null,
              durationDays: 0,
              period: trafficBased ? "traffic-based" : "1 month",
              priceCents: quote.salePriceCents,
              pricePerGbCents: trafficBased ? quote.salePriceCents : null,
              proxyConfig: config,
              proxySetup,
              currency: "USD",
              available: true,
              orderingEnabled: proxycheapReady()
            };
          });
      } catch (error) {
        skipped.push(serviceId + (planId ? ":" + planId : "") + ":" + (error.code || "QUOTE_UNAVAILABLE"));
        console.warn("[catalog/proxycheap-option]", serviceId, planId || "default", error.code || "QUOTE_UNAVAILABLE");
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, choices.length) }, () => quoteNext()));
  if (skipped.length) console.warn("[catalog/proxycheap-skipped]", JSON.stringify({ count: skipped.length, options: skipped.slice(0, 12) }));
  return results.filter(Boolean);
}
function vatChargedAtCheckout(env = process.env) {
  const on = value => String(value || "").trim().toLowerCase() === "true";
  return on(env.VERIFYFLOW_VAT_REGISTERED) && on(env.VERIFYFLOW_VAT_ENABLED);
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
  // While visitors browse, paid orders waiting on supplier funds are retried in
  // the background (live site only, at most every 3 minutes per server).
  triggerHeldOrderRetry("catalog");
  triggerPaymentReminders();

  let countries = [], items = [], esimItems = [], hlrItems = [], rentalItems = [], dedicatedItems = [], proxyItems = [];
  const warnings = [];

  // Kick off independent supplier requests before waiting for the OTP provider.
  // Catalogue discovery must not hold the entire customer catalogue for the supplier purchase timeout.
  // Paid-order quotes and supplier purchases keep the default longer timeout.
  // Supplier listings are cached in memory and refreshed in the background, so
  // a visitor normally gets an instant answer. Listings are display-only: every
  // order re-quotes the live supplier price before the wallet is charged.
  // A section with no cached copy waits at most a few seconds, so one slow
  // supplier can never hold up the whole catalogue.
  const SECTION_PENDING = Symbol("section-pending");
  const pendingSections = [];
  const listing = { ttlMs: MINUTE, staleMs: 15 * MINUTE, staleOnErrorMs: 60 * MINUTE, isUsable: nonEmptyArray };
  const voidmobCatalogOptions = { timeoutMs: 6500, retries: 0 };
  const rentalPromise=process.env.VOIDMOB_API_KEY?withDeadline(cached("voidmob:rentals",listing,()=>voidmob.getServices("us",voidmobCatalogOptions)),7000,SECTION_PENDING):Promise.resolve(null);
  const dedicatedPromise=process.env.VOIDMOB_API_KEY?withDeadline(cached("voidmob:dedicated",listing,()=>voidmob.getDedicatedCountries(voidmobCatalogOptions)),7000,SECTION_PENDING):Promise.resolve(null);
  const proxyPromise=process.env.PROXYCHEAP_API_KEY&&process.env.PROXYCHEAP_API_SECRET
    ? withDeadline(cached("proxycheap:rows",{ ttlMs: 5 * MINUTE, staleMs: 55 * MINUTE, staleOnErrorMs: 6 * 60 * MINUTE, isUsable: nonEmptyArray },mobileProxyRows),4500,SECTION_PENDING)
    : Promise.resolve(null);


  // FiveSIM is the customer-facing OTP catalogue and purchase supplier.
  try {
    countries = await cached("fivesim:countries", { ttlMs: 6 * 60 * MINUTE, staleMs: 18 * 60 * MINUTE, isUsable: nonEmptyArray },
      () => fivesim.getCountries({ timeoutMs: 8000 }));
    const selectedCountry = countries.find(row => row.code === country);
    if (selectedCountry) {
      const offers = await cached("fivesim:offers:" + selectedCountry.providerCountry,
        { ttlMs: MINUTE, staleMs: 15 * MINUTE, staleOnErrorMs: 60 * MINUTE, isUsable: Array.isArray },
        () => fivesim.getOtpOffers(selectedCountry.providerCountry, { timeoutMs: 9000 }));
      // Do not hide an in-stock offer just because the supplier wallet is low.
      // Paid customer orders are preflighted before supplier purchase and held
      // in the admin funding queue until the supplier balance covers the quote.
      // Collapse equivalent supplier pools into one customer-facing service.
      // Keep the cheapest in-stock option; retain the supplier operator only
      // inside the signed product token used by the server at purchase time.
      const cheapestByService = new Map();
      for (const offer of offers) {
        const serviceName = otpDisplayName(offer.name || offer.product || "");
        const identity = serviceName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (!identity) continue;
        const retailPriceCents = otpRetailPriceCents(offer.supplierPriceCents);
        // A pool that rarely delivers is shown as sold out rather than sold.
        const availableCount = fivesim.deliversWell(offer) ? Math.max(0, Number(offer.availableCount) || 0) : 0;
        const candidate = { offer, serviceName, retailPriceCents, availableCount };
        const previous = cheapestByService.get(identity);
        if (!previous ||
            (availableCount > 0 && previous.availableCount <= 0) ||
            ((availableCount > 0) === (previous.availableCount > 0) && retailPriceCents < previous.retailPriceCents) ||
            ((availableCount > 0) === (previous.availableCount > 0) && retailPriceCents === previous.retailPriceCents && availableCount > previous.availableCount)) {
          cheapestByService.set(identity, candidate);
        }
      }
      items = [...cheapestByService.values()].map(({ offer, serviceName, retailPriceCents, availableCount }) => ({
        id: sealCatalogProductToken({
          provider: "fivesim", productType: "sms_otp",
          productId: offer.product, country,
          providerCountry: selectedCountry.providerCountry,
          operator: offer.operator, productName: serviceName
        }),
        name: serviceName,
        countryCode: country.toUpperCase(),
        countryName: selectedCountry.name,
        available: availableCount > 0,
        availableCount,
        deliveryRate: Number(offer.deliveryRate) || 0,
        orderingEnabled: fivesimReady(),
        supportsVerificationMethods: false,
        priceCents: retailPriceCents,
        currency: "USD"
      })).sort((a, b) => otpPopularity(a.name) - otpPopularity(b.name) || a.priceCents - b.priceCents || a.name.localeCompare(b.name));
    } else {
      warnings.push("FiveSIM does not currently list OTP offers for this country.");
    }
  } catch (error) {
    warnings.push("FiveSIM OTP offers are temporarily unavailable.");
    console.error("[catalog/fivesim-otp]", JSON.stringify({ code: error.code || "FIVESIM_CATALOGUE_ERROR", status: error.status || null }));
  }

  // HeroSMS replaces the 5SIM row for the services it sells (WhatsApp by default),
  // only while HeroSMS ordering is switched on. Sold-out HeroSMS rows leave 5SIM's row in place.
  if (herosmsReady()) {
    try {
      const heroCountries = await cached("herosms:countries", { ttlMs: 6 * 60 * MINUTE, staleMs: 18 * 60 * MINUTE, isUsable: nonEmptyArray },
        () => herosms.getCountries({ timeoutMs: 6000 }));
      const heroCountry = heroCountries.find(row => row.iso === country);
      if (heroCountry) {
        const heroOffers = await cached("herosms:offers:" + heroCountry.id,
          { ttlMs: MINUTE, staleMs: 15 * MINUTE, staleOnErrorMs: 60 * MINUTE, isUsable: Array.isArray },
          () => herosms.getOtpOffers(heroCountry.id, { timeoutMs: 6000 }));
        const countryName = countries.find(row => row.code === country)?.name || heroCountry.name;
        for (const offer of heroOffers) {
          if (!(offer.availableCount > 0)) continue;
          const identity = offer.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          items = items.filter(row => String(row.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() !== identity);
          items.push({
            id: sealCatalogProductToken({
              provider: "herosms", productType: "sms_otp", productId: offer.product, country,
              countryId: heroCountry.id, productName: offer.name
            }),
            name: offer.name,
            countryCode: country.toUpperCase(),
            countryName,
            available: true,
            availableCount: offer.availableCount,
            orderingEnabled: true,
            supportsVerificationMethods: false,
            priceCents: otpRetailPriceCents(offer.supplierPriceCents),
            currency: "USD"
          });
        }
        items.sort((a, b) => otpPopularity(a.name) - otpPopularity(b.name) || a.priceCents - b.priceCents || a.name.localeCompare(b.name));
      }
    } catch (error) {
      console.error("[catalog/herosms-otp]", JSON.stringify({ code: error.code || "HEROSMS_CATALOGUE_ERROR", status: error.status || null }));
    }
  }

  // HLR/MNP/number-type products are deferred; no HLR purchase tokens are generated.
  hlrItems = [];

  // Start independent supplier catalogues concurrently. VoidMob rentals are
  // always requested for their supported US market, independent of OTP country.
  const [rentalResult,dedicatedResult,proxyResult]=await Promise.allSettled([rentalPromise,dedicatedPromise,proxyPromise]);

  if(rentalResult.status==="fulfilled"&&rentalResult.value===SECTION_PENDING)pendingSections.push("rentals");
  if(dedicatedResult.status==="fulfilled"&&dedicatedResult.value===SECTION_PENDING)pendingSections.push("dedicated");
  if(proxyResult.status==="fulfilled"&&proxyResult.value===SECTION_PENDING)pendingSections.push("proxies");
  if(rentalResult.status==="fulfilled"&&Array.isArray(rentalResult.value)){
    rentalItems=rentalResult.value.map(service=>{
      const durations=[3,7,14,30].map(days=>{
        const cost=Number(service?.["ltr_"+days+"d_price_cents"]||0);
        return Number.isSafeInteger(cost)&&cost>0?{days,priceCents:retailPriceCents(cost)}:null;
      }).filter(Boolean);
      if(!durations.length)return null;
      return {
        id:sealCatalogProductToken({provider: "voidmob",productType: "long_term_number",productId:String(service.id),country:"us",productName:String(service.name||"SMS number rental")}),
        name:String(service.name||"SMS number rental"),country:"us",countryCode:"US",countryName:"United States",
        durations,priceCents:Math.min(...durations.map(row=>row.priceCents)),
        available:service.available===true,orderingEnabled:voidmobReady()&&service.available===true,
        currency:"USD",delivery:"SMS"
      };
    }).filter(Boolean);
  }else if(rentalResult.status==="rejected"){
    console.error("[catalog/voidmob-rentals]",JSON.stringify({code:rentalResult.reason?.code||"VOIDMOB_RENTAL_CATALOGUE_ERROR",status:rentalResult.reason?.status||null}));
    warnings.push("VoidMob long-term rentals are temporarily unavailable.");
  }

  if(dedicatedResult.status==="fulfilled"&&Array.isArray(dedicatedResult.value)){
    dedicatedItems=dedicatedResult.value.map(row=>{
      const code=String(row?.country||"").toLowerCase(),cost=Number(row?.quoted_price_cents||0);
      if(!/^[a-z]{2}$/.test(code)||!Number.isSafeInteger(cost)||cost<=0)return null;
      return {
        id:sealCatalogProductToken({provider: "voidmob",productType: "dedicated_number",productId:code,country:code,productName:String(row.name||code.toUpperCase())+" dedicated number"}),
        name:String(row.name||code.toUpperCase())+" dedicated number",country:code,countryCode:code.toUpperCase(),
        countryName:String(row.name||code.toUpperCase()),priceCents:retailPriceCents(cost),
        inStock:row.in_stock===true,orderingEnabled:voidmobReady()&&row.in_stock===true,
        currency:"USD",billingPeriod:"monthly",delivery:"SMS"
      };
    }).filter(Boolean);
  }else if(dedicatedResult.status==="rejected"){
    console.error("[catalog/voidmob-dedicated]",JSON.stringify({code:dedicatedResult.reason?.code||"VOIDMOB_DEDICATED_CATALOGUE_ERROR",status:dedicatedResult.reason?.status||null}));
    warnings.push("VoidMob dedicated numbers are temporarily unavailable.");
  }

  if(proxyResult.status==="fulfilled"&&Array.isArray(proxyResult.value)){
    proxyItems=proxyResult.value;
    if(!proxyItems.length)warnings.push("Proxy-Cheap did not return any configurations that passed live setup and pricing checks.");
  }else if(proxyResult.status==="rejected"){
    console.error("[catalog/proxycheap]",JSON.stringify({code:proxyResult.reason?.code||"PROXYCHEAP_CATALOGUE_ERROR",status:proxyResult.reason?.status||null,message:proxyResult.reason?.providerMessage||null}));
    warnings.push("Proxy-Cheap proxy offers are temporarily unavailable.");
  }

  const manualServices = listManualServices();
  const body = {
    ok: true, country, updatedAt: new Date().toISOString(), currency: "USD",
    countries: countries.map(({ code, name }) => ({ code, name })),
    // Mirrors lib/vat.js: VAT is charged only when the business is VAT-registered and VAT is enabled.
    tax: vatChargedAtCheckout() ? { vatCharged: true, rate: 0.075, country: "NG" } : { vatCharged: false, rate: 0, country: "NG" },
    taxNote: vatChargedAtCheckout()
      ? "Prices are shown before tax. Nigeria VAT at 7.5% is added at checkout for Nigerian service-use/billing. Non-Nigerian billing is zero-rated for Nigerian VAT only where the exported-service declaration applies; destination-country taxes may still apply."
      : "Prices are shown in USD. VerifyFlow is not VAT-registered, so no VAT is added at checkout. Taxes or duties in the customer's country may still apply.",
    sections: {
      sms: { ok: true, items, message: items.length ? null : warnings.find(w => /FiveSIM/.test(w)) || "No in-stock FiveSIM OTP offers were returned for this country." },
      rentals: { ok: true, items: rentalItems, message: rentalItems.length ? "VoidMob long-term SMS number rentals are listed for the United States. Choose a 3, 7, 14 or 30 day term." : pendingSections.includes("rentals") ? "Long-term number rentals are loading. They will appear in a moment." : "VoidMob long-term SMS rentals are available for the United States only." },
      esim: { ok: true, items: esimItems, message: "Coming soon. We are preparing eSIM plans for VerifyFlow." },
      hlr: { ok: true, items: [], message: "Coming soon. HLR, MNP and number-type lookup are being prepared for VerifyFlow." },
      webphone: { ok: true, items: [], message: "Coming soon. The VerifyFlow WebPhone is being prepared." },
      proxies: { ok: true, items: proxyItems, message: proxyItems.length ? null : pendingSections.includes("proxies") ? "Mobile proxy offers are loading. They will appear in a moment." : "Mobile proxy offers are not currently available." },
      dedicated: { ok: true, items: dedicatedItems, message: dedicatedItems.length ? "VoidMob monthly dedicated SMS number offers are listed." : pendingSections.includes("dedicated") ? "Dedicated numbers are loading. They will appear in a moment." : "VoidMob has no dedicated SMS numbers listed at this time." },
      hosting: { ok: true, items: manualServices, message: manualServices.length ? (manualServices.some(item => item.orderingEnabled) ? null : "VerifyFlow hosting, SSL, Linux VPS and Windows RDP plans are listed. Orders are temporarily unavailable while manual fulfilment readiness is checked.") : "VerifyFlow hosting, SSL, Linux VPS and Windows RDP services are temporarily unavailable." }
    },
    summary: { sms: items.length, rentals: rentalItems.length, esim: 0, proxies: proxyItems.length, dedicated: dedicatedItems.length, hosting: manualServices.length, hlr: 0, webphone: 0 },
    warnings
  };
  if (pendingSections.length) body.pendingSections = pendingSections;
  // The CDN answers repeat visitors instantly and refreshes in the background.
  // A response missing a still-loading section is only cached briefly.
  return json(res, 200, body, pendingSections.length
    ? "public, s-maxage=5, stale-while-revalidate=30"
    : "public, s-maxage=60, stale-while-revalidate=1800");
};
module.exports.vatChargedAtCheckout = vatChargedAtCheckout;
