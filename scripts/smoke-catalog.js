"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
function response() {
  return { statusCode: 0, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } };
}
async function main() {
  const originalFetch = global.fetch;
  const names = ["BITCALL_KEY_ID", "BITCALL_API_SECRET", "FIVESIM_API_KEY", "VOIDMOB_API_KEY", "PROXYCHEAP_API_KEY", "PROXYCHEAP_API_SECRET"];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  const calls = [];
  global.fetch = async input => {
    const url = new URL(String(input));
    calls.push(url);
    // FiveSIM's public catalogue endpoints are intentionally read without a key.
    // Return an empty country list in this smoke test so no OTP product can appear.
    if (url.hostname === "5sim.net" && url.pathname === "/v1/guest/countries") {
      return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new Error("Unexpected supplier request: " + url.hostname + url.pathname);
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
      assert.equal(body.sections[category].items.length, 0, category + " should have no products in this empty-credentials smoke test");
    }
    assert.equal(calls.filter(url => url.hostname === "5sim.net").length, 1, "FiveSIM public catalogue discovery should be used once");
    assert.equal(calls.some(url => url.hostname.includes("bitcall")), false, "no Bitcall API call may occur without configured credentials");
    assert.equal(calls.some(url => url.hostname.includes("voidmob")), false, "VoidMob must not be called without credentials");
    const wrongMethod = response();
    await handler({ method: "POST", query: { country: "us" } }, wrongMethod);
    assert.equal(wrongMethod.statusCode, 405);
    const invalidCountry = response();
    await handler({ method: "GET", query: { country: "USA" } }, invalidCountry);
    assert.equal(invalidCountry.statusCode, 400);
    console.log("Catalogue smoke tests passed (FiveSIM public discovery, no unauthenticated Bitcall/VoidMob calls, empty service families, method and country validation).");
  } finally {
    global.fetch = originalFetch;
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
