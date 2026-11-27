"use strict";
const assert = require("node:assert/strict");
const dynadot = require("../lib/dynadot-prices");
const handler = require("../api-handlers/domains/catalog");

async function main() {
  const originalFetch = global.fetch;
  const keys = ["VERCEL_ENV","DYNADOT_MODE","DYNADOT_API_KEY","DYNADOT_SANDBOX_API_KEY","NAMESILO_API_KEY","VERIFYFLOW_LIVE_ORDERS_ENABLED"];
  const oldEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.VERCEL_ENV = "production";
  process.env.DYNADOT_MODE = "production";
  process.env.DYNADOT_API_KEY = "test-dynadot-key";
  delete process.env.DYNADOT_SANDBOX_API_KEY;
  delete process.env.NAMESILO_API_KEY;
  process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = "true";
  try {
    const responsePayload = { TldPriceResponse: { ResponseCode: "0", Status: "success", Currency: "USD", TldPrice: [
      { Tld: "com", Price: { Register: "15.00", Renew: "16.00", Transfer: "14.00" } },
      { Tld: ".net", Price: { Register: "12.00", Renew: "13.00", Transfer: "11.00" } }
    ] } };
    assert.deepEqual(dynadot.parseTldPriceResponse(responsePayload), [
      { tld: ".com", registrationUsd: 15, renewalUsd: 16, transferUsd: 14 },
      { tld: ".net", registrationUsd: 12, renewalUsd: 13, transferUsd: 11 }
    ]);
    assert.throws(() => dynadot.parseTldPriceResponse({ TldPriceResponse: { ResponseCode: "-1", Status: "error" } }), /successful TLD price response/i);
    dynadot.clearPriceCache();
    let requestUrl = "";
    global.fetch = async url => {
      requestUrl = String(url);
      return new Response(JSON.stringify(responsePayload), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const res = { statusCode: 200, headers: {}, setHeader(name,value){this.headers[name]=value;}, end(body){this.body=String(body||"");} };
    await handler({ method: "GET" }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.supplier, "dynadot");
    assert.equal(body.orderingEnabled, false, "a read-only supplier fallback must not unlock domain purchases");
    assert.equal(body.items.length, 2);
    assert.equal(body.items[0].retailRegistrationUsd, 18);
    assert.equal(new URL(requestUrl).searchParams.get("command"), "tld_price");
    assert.equal(new URL(requestUrl).searchParams.get("currency"), "USD");
    assert.equal(new URL(requestUrl).searchParams.get("key"), "test-dynadot-key");
  } finally {
    global.fetch = originalFetch;
    dynadot.clearPriceCache();
    for (const [key,value] of Object.entries(oldEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
  console.log("Dynadot read-only TLD price catalogue tests passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
