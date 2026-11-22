"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
const { openCatalogProductToken } = require("../lib/catalog-token");

function response() {
  return { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(body) { this.body = body; } };
}

async function main() {
  const oldFetch = global.fetch;
  const names = ["BITCALL_KEY_ID", "BITCALL_API_SECRET", "VERIFYFLOW_EUR_USD_RATE", "VERIFYFLOW_LIVE_ORDERS_ENABLED", "BITCALL_FULFILMENT_ENABLED", "BITCALL_AUTOBUY_CONFIRMED", "VERIFYFLOW_CATALOG_TOKEN_SECRET"];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, {
    BITCALL_KEY_ID: "ak_test_example",
    BITCALL_API_SECRET: "test-secret",
    VERIFYFLOW_EUR_USD_RATE: "1.10",
    VERIFYFLOW_CATALOG_TOKEN_SECRET: "test-only-catalog-token-secret-32",
    VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
    BITCALL_FULFILMENT_ENABLED: "false",
    BITCALL_AUTOBUY_CONFIRMED: "false"
  });
  global.fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.bitcall.io");
    if (url.pathname === "/v1/otp/countries") {
      return new Response(JSON.stringify({
        data: [
          { countryCode: "US_1", name: "United States (Virtual)", serviceCount: 120 },
          { countryCode: "GB_1", name: "United Kingdom", serviceCount: 80 }
        ],
        meta: { page: 1, totalPages: 1, hasNext: false }
      }), { status: 200 });
    }
    if (url.pathname === "/v1/hlr/products") {
      return new Response(JSON.stringify({ data: [{ productCode: "hlr:V11", category: "hlr", price: { amount: 1, currency: "EUR" } }], meta: { page: 1, hasNext: false } }), { status: 200 });
    }
    if (url.pathname === "/v1/esim/plans") {
      return new Response(JSON.stringify({ data: [], meta: { page: 1, totalPages: 1, hasNext: false } }), { status: 200 });
    }
    if (url.pathname === "/v1/otp/services") {
      assert.equal(url.searchParams.get("country_code"), "US_1");
      return new Response(JSON.stringify({
        data: [{
          name: "WhatsApp", slug: "whatsapp",
          pools: [{ serviceId: "ALPHA-US-whatsapp", availableCount: 8, price: { amount: 0.4, currency: "EUR" } }]
        }],
        meta: { page: 1, totalPages: 1, hasNext: false }
      }), { status: 200 });
    }
    throw new Error("Unexpected Bitcall endpoint: " + url.pathname);
  };
  try {
    const res = response();
    await handler({ method: "GET", query: { country: "us" } }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.countries.length, 2);
    assert.equal(body.countries.find(item => item.code === "us").name, "United States (Virtual)");
    assert.equal(body.sections.sms.items.length, 1);
    const item = body.sections.sms.items[0];
    assert.equal(item.orderingEnabled, false, "supplier purchases remain locked until explicit fulfilment approval");
    assert.equal(item.available, true);
    assert.equal(item.priceCents, 114, "EUR supplier price must be converted to USD before retail markup");
    const selection = openCatalogProductToken(item.id);
    assert.equal(selection.provider, "bitcall");
    assert.equal(selection.country, "us");
    assert.equal(selection.countryCode, "US_1");
    assert.equal(selection.productId, "ALPHA-US-whatsapp");
    assert.equal(body.sections.esim.items.length, 0);
    assert.equal(body.sections.hlr.items.length, 1);
    assert.equal(body.sections.hlr.items[0].priceCents, 171);
    assert.equal(body.sections.hlr.items[0].orderingEnabled, false);
    assert.equal(openCatalogProductToken(body.sections.hlr.items[0].id).productType, "hlr_lookup");
    assert.equal(JSON.stringify(body.sections.hlr.items).includes("hlr:V11"), false, "supplier HLR product codes must remain private");
    assert.equal(body.sections.rentals.items.length, 0);
    assert.equal(body.sections.dedicated.items.length, 0);
    for (const secret of ["bitcall", "ALPHA-US-whatsapp", "US_1", "supplierPriceCents", "supplierInput"]) {
      assert.equal(JSON.stringify(body).includes(secret), false, "public catalogue must not expose " + secret);
    }
    console.log("Bitcall OTP catalogue tests passed (country identifiers, EUR-to-USD retail pricing, encrypted selections, and fulfilment gate).");
  } finally {
    global.fetch = oldFetch;
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
