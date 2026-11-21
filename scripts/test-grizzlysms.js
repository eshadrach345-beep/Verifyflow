"use strict";
const assert = require("node:assert/strict");
const grizzly = require("../lib/grizzlysms");

async function main() {
  const oldFetch = global.fetch;
  const oldKey = process.env.GRIZZLYSMS_API_KEY;
  process.env.GRIZZLYSMS_API_KEY = "grizzly-test-key";
  const calls = [];
  global.fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.grizzlysms.com");
    assert.equal(url.searchParams.get("api_key"), "grizzly-test-key");
    const action = url.searchParams.get("action");
    calls.push({ action, params: Object.fromEntries(url.searchParams.entries()) });
    if (action === "getCountries") return new Response(JSON.stringify([{ id: 12, eng: "United States" }]), { status: 200 });
    if (action === "getServicesList") return new Response(JSON.stringify({ services: [{ code: "tg", name: "Telegram" }] }), { status: 200 });
    if (action === "getPrices") return new Response(JSON.stringify({ "12": { tg: { cost: 0.25, count: 8 } } }), { status: 200 });
    if (action === "getNumberV2") return new Response(JSON.stringify({ activationId: 123456, phoneNumber: "14155550123", activationCost: 0.25, activationCancel: "2026-11-21 12:00:00" }), { status: 200 });
    if (action === "getStatusV2") return new Response(JSON.stringify({ sms: { dateTime: "2026-11-21 12:01:00", code: "852508", text: "Your verification code is 852508" } }), { status: 200 });
    if (action === "getBalance") return new Response("ACCESS_BALANCE:7.50", { status: 200 });
    if (action === "setStatus") return new Response("ACCESS_CANCEL", { status: 200 });
    return new Response("BAD_ACTION", { status: 200 });
  };
  try {
    const catalog = await grizzly.getCatalog("us");
    assert.equal(catalog.items.length, 1);
    assert.equal(catalog.items[0].id, "tg");
    assert.equal(catalog.items[0].supplierPriceCents, 25);
    assert.equal(catalog.items[0].priceCents, 95);
    const quote = await grizzly.quoteProduct("sms_otp", { productId: "tg", country: "us" });
    assert.equal(quote.provider, "grizzlysms");
    assert.equal(quote.supplierPriceCents, 25);
    assert.equal(quote.salePriceCents, 95);
    const purchase = await grizzly.buyNumber("tg", 12, "test-order", 25);
    assert.equal(purchase.supplierOrderId, "123456");
    assert.equal(purchase.supplierData.phoneNumber, "+14155550123");
    assert.equal(calls.find(call => call.action === "getNumberV2").params.maxPrice, "0.25");
    const activation = await grizzly.getActivation("123456");
    assert.equal(activation.status, "code_received");
    assert.equal(activation.code, "852508");
    const balance = await grizzly.getBalance();
    assert.equal(balance.balance, 7.5);
    await grizzly.cancelActivation("123456");
    assert.equal(calls.some(call => call.action === "setStatus" && call.params.status === "8"), true);
  } finally {
    global.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GRIZZLYSMS_API_KEY; else process.env.GRIZZLYSMS_API_KEY = oldKey;
  }
  console.log("GrizzlySMS API adapter tests passed (catalogue, quote, purchase, SMS polling, balance and cancellation).");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
