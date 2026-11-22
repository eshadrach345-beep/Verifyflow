"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");

function response() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; }
  };
}

async function main() {
  const originalFetch = global.fetch;
  const originalKey = process.env.BITCALL_KEY_ID;
  const originalSecret = process.env.BITCALL_API_SECRET;
  delete process.env.BITCALL_KEY_ID;
  delete process.env.BITCALL_API_SECRET;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error("Bitcall must not be called without credentials"); };
  try {
    const res = response();
    await handler({ method: "GET", query: { country: "us" } }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["Cache-Control"], "private, no-store");
    assert.equal(body.ok, false);
    assert.equal(body.country, "us");
    for (const category of ["sms", "rentals", "esim", "hlr", "proxies", "dedicated"]) {
      assert.equal(body.sections[category].items.length, 0);
    }
    assert.equal(body.summary.sms, 0);
    assert.equal(body.summary.esim, 0);
    assert.equal(body.summary.hlr, 0);
    assert.equal(calls, 0, "no supplier API call may occur without configured credentials");

    const wrongMethod = response();
    await handler({ method: "POST", query: { country: "us" } }, wrongMethod);
    assert.equal(wrongMethod.statusCode, 405);

    const invalidCountry = response();
    await handler({ method: "GET", query: { country: "USA" } }, invalidCountry);
    assert.equal(invalidCountry.statusCode, 400);
    console.log("Catalogue smoke tests passed (Bitcall fail-closed setup, empty service families, method and country validation).");
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BITCALL_KEY_ID; else process.env.BITCALL_KEY_ID = originalKey;
    if (originalSecret === undefined) delete process.env.BITCALL_API_SECRET; else process.env.BITCALL_API_SECRET = originalSecret;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
