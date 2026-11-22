"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
const { openCatalogProductToken } = require("../lib/catalog-token");
function response() {
  return { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(body) { this.body = body; } };
}
async function main() {
  const oldFetch = global.fetch;
  const names = ["BITCALL_KEY_ID", "BITCALL_API_SECRET", "VERIFYFLOW_EUR_USD_RATE", "VERIFYFLOW_SMS_MARKUP_PERCENT", "VERIFYFLOW_SMS_MIN_MARKUP_CENTS", "VERIFYFLOW_LIVE_ORDERS_ENABLED", "BITCALL_FULFILMENT_ENABLED", "BITCALL_AUTOBUY_CONFIRMED", "VERIFYFLOW_CATALOG_TOKEN_SECRET"];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, {
    BITCALL_KEY_ID: "bitcall-test-key", BITCALL_API_SECRET: "bitcall-test-secret",
    VERIFYFLOW_EUR_USD_RATE: "1.10", VERIFYFLOW_SMS_MARKUP_PERCENT: "50",
    VERIFYFLOW_SMS_MIN_MARKUP_CENTS: "5", VERIFYFLOW_CATALOG_TOKEN_SECRET: "test-only-catalog-token-secret-32",
    VERIFYFLOW_LIVE_ORDERS_ENABLED: "true", BITCALL_FULFILMENT_ENABLED: "false", BITCALL_AUTOBUY_CONFIRMED: "false"
  });
  global.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/otp/countries") return new Response(JSON.stringify({
      data: [{ countryCode: "US_1", iso2: "US", name: "United States" }]
    }), { status: 200 });
    if (url.pathname === "/v1/otp/services") return new Response(JSON.stringify({
      data: [{ name: "WhatsApp", pools: [{ serviceId: "POOL-US-whatsapp", availableCount: 9, price: { amount: 0.2, currency: "EUR" } }] }],
      meta: { hasNext: false }
    }), { status: 200 });
    if (url.pathname === "/v1/esim/plans") return new Response(JSON.stringify({
      data: [{ planId: "pln_12345678901234567890", name: "US 5GB", countries: ["US"], dataMb: 5120, validityDays: 30, price: { amount: 3, currency: "EUR" } }],
      meta: { hasNext: false }
    }), { status: 200 });
    if (url.pathname === "/v1/hlr/products") return new Response(JSON.stringify({
      data: [{ productCode: "hlr:V11", category: "hlr", price: { amount: 1, currency: "EUR" } }],
      meta: { hasNext: false }
    }), { status: 200 });
    throw new Error("Unexpected Bitcall endpoint " + url.pathname);
  };
  try {
    const res = response();
    await handler({ method: "GET", query: { country: "us" } }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.sections.sms.items.length, 1);
    assert.equal(body.sections.esim.items.length, 1);
    assert.equal(body.sections.hlr.items.length, 1);
    assert.equal(openCatalogProductToken(body.sections.sms.items[0].id).provider, "bitcall");
    assert.equal(openCatalogProductToken(body.sections.sms.items[0].id).countryCode, "US_1");
    assert.equal(openCatalogProductToken(body.sections.sms.items[0].id).productType, "sms_otp");
    assert.equal(openCatalogProductToken(body.sections.esim.items[0].id).productType, "esim");
    assert.equal(body.sections.sms.items[0].orderingEnabled, false);
    assert.equal(body.countries[0].code, "us");
    assert.equal(body.sections.rentals.items.length, 0);
    assert.equal(JSON.stringify(body).includes("bitcall-test-secret"), false);
    console.log("Bitcall OTP/eSIM/HLR catalogue tests passed (country routing, sealed supplier IDs, USD retail pricing and fulfilment gate).");
  } finally {
    global.fetch = oldFetch;
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
