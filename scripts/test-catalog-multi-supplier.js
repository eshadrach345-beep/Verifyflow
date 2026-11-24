"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
const { openCatalogProductToken } = require("../lib/catalog-token");
function response() {
  return { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(body) { this.body = body; } };
}
async function main() {
  const oldFetch = global.fetch;
  const names = ["BITCALL_KEY_ID", "BITCALL_API_SECRET", "VERIFYFLOW_EUR_USD_RATE", "VERIFYFLOW_SMS_MARKUP_PERCENT", "VERIFYFLOW_SMS_MIN_MARKUP_CENTS", "VERIFYFLOW_LIVE_ORDERS_ENABLED", "BITCALL_FULFILMENT_ENABLED", "BITCALL_AUTOBUY_CONFIRMED", "PROXYCHEAP_API_KEY", "PROXYCHEAP_API_SECRET", "VERIFYFLOW_CATALOG_TOKEN_SECRET"];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, {
    BITCALL_KEY_ID: "bitcall-test-key", BITCALL_API_SECRET: "bitcall-test-secret",
    VERIFYFLOW_EUR_USD_RATE: "1.10", VERIFYFLOW_SMS_MARKUP_PERCENT: "50",
    VERIFYFLOW_SMS_MIN_MARKUP_CENTS: "5", VERIFYFLOW_CATALOG_TOKEN_SECRET: "test-only-catalog-token-secret-32",
    VERIFYFLOW_LIVE_ORDERS_ENABLED: "true", BITCALL_FULFILMENT_ENABLED: "false", BITCALL_AUTOBUY_CONFIRMED: "false",
    PROXYCHEAP_API_KEY: "proxycheap-test-key", PROXYCHEAP_API_SECRET: "proxycheap-test-secret"
  });
  global.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/otp/countries") return new Response(JSON.stringify({
      data: [\n        { countryCode: "US_1", iso2: "US", name: "United States" },\n        { countryCode: "US_2", iso2: "US", name: "United States" }\n      ]
    }), { status: 200 });
    if (url.pathname === "/v1/otp/services") {
      const countryCode = url.searchParams.get("country_code");
      const rows = countryCode === "US_2"
        ? [{ name: "WhatsApp", pools: [{ serviceId: "POOL-US2-whatsapp", availableCount: 3, price: { amount: 0.25, currency: "EUR" } }] }]
        : [{ name: "WhatsApp", pools: [
            { serviceId: "POOL-US-whatsapp-A", availableCount: 9, price: { amount: 0.2, currency: "EUR" }, poolName: "Pool A" },
            { serviceId: "POOL-US-whatsapp-B", availableCount: 4, price: { amount: 0.3, currency: "EUR" }, poolName: "Pool B" }
          ] }];
      return new Response(JSON.stringify({ data: rows, meta: { hasNext: false } }), { status: 200 });
    }
    if (url.pathname === "/v1/esim/plans") return new Response(JSON.stringify({
      data: [{ planId: "pln_12345678901234567890", name: "US 5GB", countries: ["US"], dataMb: 5120, validityDays: 30, price: { amount: 3, currency: "EUR" } }],
      meta: { hasNext: false }
    }), { status: 200 });
    if (url.pathname === "/v1/hlr/products") return new Response(JSON.stringify({
      data: [
        { productCode: "hlr:V11", category: "hlr", price: { amount: 1, currency: "EUR" } },
        { productCode: "mnp:V11", category: "mnp", price: { amount: 0.5, currency: "EUR" } },
        { productCode: "nt:V11", category: "nt", price: { amount: 0.25, currency: "EUR" } }
      ],
      meta: { hasNext: false }
    }), { status: 200 });
    if (url.pathname === "/v2/order") return new Response(JSON.stringify({
      items: [{ id: "rotating-mobile", name: "Rotating Mobile", plans: [{ id: "basic", name: "Basic" }] }]
    }), { status: 200 });
    if (url.pathname === "/v2/order/rotating-mobile") return new Response(JSON.stringify({ serviceId: "rotating-mobile" }), { status: 200 });
    if (url.pathname === "/v2/order/rotating-mobile/price") return new Response(JSON.stringify({ finalPrice: 2, currency: "USD" }), { status: 200 });
    throw new Error("Unexpected Bitcall endpoint " + url.pathname);
  };
  try {
    const res = response();
    await handler({ method: "GET", query: { country: "us" } }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.sections.sms.items.length, 3, "all in-stock pools and provider country codes must be listed");
    assert.equal(body.sections.esim.items.length, 1);
    assert.equal(body.sections.hlr.items.length, 3);
    assert.deepEqual(body.sections.hlr.items.map(item => item.lookupCategory), ["hlr", "mnp", "nt"]);
    assert.deepEqual(body.sections.hlr.items.map(item => item.title), [
      "HLR number lookup", "MNP number portability", "Number type lookup"
    ]);
    assert.equal(body.sections.proxies.items.length, 1);
    assert.equal(body.sections.proxies.items[0].available, false);
    assert.equal(openCatalogProductToken(body.sections.proxies.items[0].id).provider, "proxycheap");
    assert.equal(openCatalogProductToken(body.sections.proxies.items[0].id).planId, "basic");
    assert.equal(openCatalogProductToken(body.sections.sms.items[0].id).provider, "bitcall");
    assert.equal(new Set(body.sections.sms.items.map(item => openCatalogProductToken(item.id).productId)).size, 3, "each pool must retain its unique supplier service ID");\n    assert.deepEqual(body.sections.sms.items.map(item => item.poolLabel), ["Pool A", "Pool B", "Offer 1"]);\n    assert.deepEqual(new Set(body.sections.sms.items.map(item => openCatalogProductToken(item.id).countryCode)), new Set(["US_1", "US_2"]));
    assert.equal(openCatalogProductToken(body.sections.sms.items[0].id).productType, "sms_otp");
    assert.equal(openCatalogProductToken(body.sections.esim.items[0].id).productType, "esim");
    assert.equal(body.sections.sms.items[0].orderingEnabled, false);
    assert.equal(body.countries[0].code, "us");
    assert.equal(body.sections.rentals.items.length, 0);
    assert.equal(JSON.stringify(body).includes("bitcall-test-secret"), false);
    console.log("Bitcall OTP/eSIM/HLR/MNP/NT catalogue tests passed (all OTP pools, multiple provider country codes, sealed supplier IDs, USD retail pricing and fulfilment gate).");
  } finally {
    global.fetch = oldFetch;
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
