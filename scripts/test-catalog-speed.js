"use strict";
// The catalogue must stay fast when a supplier is slow or keeps rejecting an option:
// - a slow section never holds up the whole catalogue (it is marked pending and cached briefly),
// - once loaded, listings are served from memory without new supplier calls,
// - an option the supplier rejects is not re-requested on every visit,
// - live prices are still fetched at order time (catalogue caching is display-only).
const assert = require("node:assert/strict");

Object.assign(process.env, {
  FIVESIM_API_KEY: "fivesim-test-key", VOIDMOB_API_KEY: "voidmob-test-key",
  PROXYCHEAP_API_KEY: "proxycheap-test-key", PROXYCHEAP_API_SECRET: "proxycheap-test-secret",
  VERIFYFLOW_CATALOG_TOKEN_SECRET: "test-only-catalog-token-secret-32", VERIFYFLOW_LIVE_ORDERS_ENABLED: "true"
});

const calls = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
global.fetch = async input => {
  const url = new URL(String(input));
  const key = url.hostname + url.pathname;
  calls.push(key);
  if (key === "5sim.net/v1/guest/countries") return json({ usa: { iso: { us: 1 }, prefix: { "+1": 1 }, text_en: "United States" } });
  if (key === "5sim.net/v1/guest/prices") return json({ usa: { whatsapp: { virtual1: { cost: 0.2, count: 5, rate: 95 } } } });
  if (key === "dashboard.voidmob.com/api/v1/services") return json({ success: true, data: { services: [{ id: "svc_tg", name: "Telegram", available: true, ltr_3d_price_cents: 1500 }] } });
  if (key === "dashboard.voidmob.com/api/v1/dedicated/countries") return json({ success: true, data: { countries: [{ country: "us", name: "United States", quoted_price_cents: 4000, in_stock: true }] } });
  if (key === "api.proxy-cheap.com/v2/order") return json({ items: [
    { id: "static-datacenter-ipv4", plans: [{ id: "standard" }] },
    { id: "static-residential-ipv6", plans: [{ id: "default" }] },
    { id: "rotating-mobile", plans: [{ id: "basic" }] }
  ] });
  if (key === "api.proxy-cheap.com/v2/order/static-datacenter-ipv4") return json({ countries: ["US"] });
  if (key === "api.proxy-cheap.com/v2/order/static-datacenter-ipv4/price") return json({ finalPrice: 5, currency: "USD" });
  if (key === "api.proxy-cheap.com/v2/order/static-residential-ipv6") return json({ message: "Unprocessable" }, 422);
  if (key === "api.proxy-cheap.com/v2/order/rotating-mobile") { await sleep(6000); return json({ countries: ["US"] }); }
  if (key === "api.proxy-cheap.com/v2/order/rotating-mobile/price") return json({ finalPrice: 2, currency: "USD" });
  throw new Error("Unexpected supplier endpoint " + key);
};

const handler = require("../api-handlers/catalog");
function response() {
  return { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(body) { this.body = JSON.parse(body); } };
}
async function load() {
  const res = response();
  const started = Date.now();
  await handler({ method: "GET", query: { country: "us" } }, res);
  return { res, ms: Date.now() - started };
}

(async () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    // 1. Cold start with one very slow Proxy-Cheap option: answer within the section deadline.
    const first = await load();
    assert.equal(first.res.statusCode, 200);
    assert.ok(first.ms < 5500, "a slow supplier must not hold the catalogue for long (took " + first.ms + "ms)");
    assert.equal(first.res.body.sections.sms.items.length, 1, "OTP products are shown immediately");
    assert.equal(first.res.body.sections.rentals.items.length, 1, "VoidMob rentals are shown immediately");
    assert.deepEqual(first.res.body.pendingSections, ["proxies"], "the slow section is reported as still loading");
    assert.equal(first.res.headers["Cache-Control"], "public, s-maxage=5, stale-while-revalidate=30", "an incomplete answer is cached only briefly");

    // 2. The slow section keeps loading in the background; the next visitor gets everything instantly.
    await sleep(6500);
    const supplierCallsBefore = calls.length;
    const second = await load();
    assert.ok(second.ms < 300, "cached catalogue should answer almost instantly (took " + second.ms + "ms)");
    assert.equal(second.res.body.pendingSections, undefined);
    assert.equal(second.res.body.sections.proxies.items.length, 2, "both working proxy options appear once loaded");
    assert.equal(second.res.headers["Cache-Control"], "public, s-maxage=60, stale-while-revalidate=1800");
    assert.equal(calls.length, supplierCallsBefore, "a fresh cached catalogue makes no supplier calls");

    // 3. The option Proxy-Cheap rejects was requested once, not on every visit.
    const rejected = calls.filter(key => key === "api.proxy-cheap.com/v2/order/static-residential-ipv6").length;
    assert.equal(rejected, 1, "a rejected option is remembered instead of retried each request");

    // 4. Purchases never use the catalogue cache: a live quote always calls FiveSIM.
    const fivesim = require("../lib/fivesim");
    const pricesBefore = calls.filter(key => key === "5sim.net/v1/guest/prices").length;
    await fivesim.quoteOtpProduct("whatsapp", "us", "usa", "virtual1");
    assert.equal(calls.filter(key => key === "5sim.net/v1/guest/prices").length, pricesBefore + 1, "order quotes always fetch live prices");
  } finally {
    console.warn = originalWarn;
  }
  console.log("Catalogue speed tests passed (slow supplier capped, cached repeat loads, rejected options remembered, live order quotes).");
  process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
