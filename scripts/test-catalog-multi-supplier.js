"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");

function response() {
  return { statusCode: 0, headers: {}, setHeader(k,v){this.headers[k]=v;}, end(body){this.body=body;} };
}

async function main() {
  const oldFetch = global.fetch;
  const oldVoid = process.env.VOIDMOB_API_KEY;
  const oldHero = process.env.HEROSMS_RETAIL_API_KEY;
  const oldGrizzly = process.env.GRIZZLYSMS_API_KEY;
  const oldFiveSim = process.env.FIVESIM_API_KEY;
  process.env.VOIDMOB_API_KEY = "void-test";
  process.env.HEROSMS_RETAIL_API_KEY = "hero-test";
  process.env.GRIZZLYSMS_API_KEY = "grizzly-test";
  process.env.FIVESIM_API_KEY = "fivesim-test";
  global.fetch = async (input, options = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "dashboard.voidmob.com") {
      const path = url.pathname;
      let data = {};
      if (path.endsWith("/services")) data = { services: [{ id: "void-telegram", name: "Telegram", available: true, quoted_price_cents: 20 }] };
      else if (path.endsWith("/esim_products")) data = { products: [] };
      else if (path.endsWith("/proxy_plans")) data = { plans: [] };
      else if (path.endsWith("/dedicated/countries")) data = [];
      return new Response(JSON.stringify({ success: true, data }), { status: 200 });
    }
    if (url.hostname === "api.grizzlysms.com") {
      const action = url.searchParams.get("action");
      if (action === "getCountries") return new Response(JSON.stringify({ "1": { id: 1, eng: "United States" } }), { status: 200 });
      if (action === "getServicesList") return new Response(JSON.stringify({ services: [{ code: "tg", name: "Telegram" }] }), { status: 200 });
      if (action === "getPrices") return new Response(JSON.stringify({ "1": { tg: { cost: 0.25, count: 12 } } }), { status: 200 });
      return new Response("BAD_ACTION", { status: 200 });
    }
    if (url.hostname === "5sim.net") {
      if (url.pathname === "/v1/guest/countries") return new Response(JSON.stringify({ usa: { iso: { us: 1 }, text_en: "USA" }, england: { iso: { gb: 1 }, text_en: "United Kingdom" } }), { status: 200 });
      if (url.pathname === "/v1/guest/products/usa/any") return new Response(JSON.stringify({ telegram: { Category: "activation", Qty: 7, Price: 0.4 }, "30days": { Category: "hosting", Qty: 3, Price: 2 } }), { status: 200 });
      throw new Error("Unexpected 5SIM endpoint: " + url.pathname);
    }
    assert.equal(url.hostname, "hero-sms.com");
    const action = url.searchParams.get("action");
    if (action === "getCountries") return new Response(JSON.stringify({ "1": { id: 1, eng: "United States" } }), { status: 200 });
    if (action === "getServicesList") return new Response(JSON.stringify({ services: [{ code: "wa", name: "WhatsApp" }] }), { status: 200 });
    if (action === "getPrices") return new Response(JSON.stringify({ "1": { wa: { cost: 0.3, count: 15, physicalCount: 10 } } }), { status: 200 });
    if (action === "getRentServicesAndCountries") return new Response(JSON.stringify({ services: { wa: { price: 2.5, quantity: 3 } } }), { status: 200 });
    return new Response("BAD_ACTION", { status: 200 });
  };
  try {
    const res = response();
    await handler({ method: "GET", query: { country: "us" } }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.countries.filter(item => item.code === "us").length, 1, "Merged supplier country lists must not duplicate the US");
    assert.equal(body.countries.some(item => item.code === "gb"), true, "Country selection must union coverage from both OTP suppliers");
    assert.equal(body.sections.sms.items.length, 2);
    assert.equal(body.sections.sms.items.every(item => /^vf1\./.test(item.id)), true);
    const { openCatalogProductToken } = require("../lib/catalog-token");
    const decodedSms = body.sections.sms.items.map(item => openCatalogProductToken(item.id));
    assert.deepEqual(decodedSms.map(item => item.provider).sort(), ["fivesim", "grizzlysms"]);
    assert.equal(body.sections.sms.items.some(item => Object.hasOwn(item, "provider")), false);
    assert.equal(body.sections.sms.items.some(item => Object.hasOwn(item, "availableCount")), false);
    assert.equal(body.sections.rentals.items.length, 1);
    const decodedRental = openCatalogProductToken(body.sections.rentals.items[0].id);
    assert.equal(decodedRental.provider, "herosms");
    assert.equal(decodedRental.productType, "long_term_number");
    assert.equal(Object.hasOwn(body.sections.rentals.items[0], "provider"), false);
    assert.equal(Object.hasOwn(body, "supplierCoverage"), false, "public catalogue must not expose supplier coverage metadata");
    for (const secret of ["voidmob", "herosms", "grizzlysms", "fivesim", "void-telegram", "countryId", "supplierPriceCents"]) {
      assert.equal(JSON.stringify(body).includes(secret), false, "Public catalogue must not expose " + secret);
    }
  } finally {
    global.fetch = oldFetch;
    if (oldVoid === undefined) delete process.env.VOIDMOB_API_KEY; else process.env.VOIDMOB_API_KEY = oldVoid;
    if (oldHero === undefined) delete process.env.HEROSMS_RETAIL_API_KEY; else process.env.HEROSMS_RETAIL_API_KEY = oldHero;
    if (oldGrizzly === undefined) delete process.env.GRIZZLYSMS_API_KEY; else process.env.GRIZZLYSMS_API_KEY = oldGrizzly;
    if (oldFiveSim === undefined) delete process.env.FIVESIM_API_KEY; else process.env.FIVESIM_API_KEY = oldFiveSim;
  }
  console.log("Multi-supplier catalogue tests passed (GrizzlySMS and 5SIM OTP inventory only).");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
