"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
function response() {
  return { statusCode: 0, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } };
}
async function main() {
  const originalFetch = global.fetch;
  const names = ["PROXYCHEAP_API_KEY", "PROXYCHEAP_API_SECRET"];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  const calls = [];
  global.fetch = async input => {
    const url = new URL(String(input));
    calls.push(url);
    throw new Error("No supplier should be called when no approved supplier credentials are configured: " + url.hostname + url.pathname);
  };
  try {
    const res = response();
    await handler({ method: "GET", query: { country: "us" } }, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["Cache-Control"], "public, s-maxage=30, stale-while-revalidate=120");
    assert.equal(body.ok, true);
    assert.equal(body.country, "us");
    for (const category of ["sms", "rentals", "esim", "hlr", "webphone", "proxies", "dedicated"]) {
      assert.equal(body.sections[category].items.length, 0, category + " should be empty without approved supplier products");
    }
    assert.match(body.sections.sms.message, /Telegram/);
    assert.match(body.sections.sms.message, /Not yet supported/);
    assert.equal(calls.length, 0, "catalogue must not make requests to retired or unconfigured suppliers");
    assert.equal(body.sections.hosting.ok, true);
    assert.match(body.sections.hosting.message, /manually/i);
    assert.equal(JSON.stringify(body).toLowerCase().includes("fivesim"), false);
    assert.equal(JSON.stringify(body).toLowerCase().includes("voidmob"), false);
    assert.equal(JSON.stringify(body).toLowerCase().includes("cloudzy"), false);
    assert.equal(JSON.stringify(body).toLowerCase().includes("bitcall"), false);
    const wrongMethod = response();
    await handler({ method: "POST", query: { country: "us" } }, wrongMethod);
    assert.equal(wrongMethod.statusCode, 405);
    const invalidCountry = response();
    await handler({ method: "GET", query: { country: "USA" } }, invalidCountry);
    assert.equal(invalidCountry.statusCode, 400);
    console.log("Catalogue smoke tests passed (no unapproved supplier calls, Telegram SMS unavailable, manual hosting, method and country validation).");
  } finally {
    global.fetch = originalFetch;
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
