"use strict";
const assert = require("node:assert/strict");
const bitcall = require("../lib/bitcall");

async function main() {
  const oldFetch = global.fetch;
  const oldId = process.env.BITCALL_KEY_ID;
  const oldSecret = process.env.BITCALL_API_SECRET;
  process.env.BITCALL_KEY_ID = "ak_test_example";
  process.env.BITCALL_API_SECRET = "test-secret-never-log";
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), headers: options.headers, method: options.method, body: options.body });
    const parsed = new URL(String(url));
    if (parsed.pathname === "/v1/otp/services" && parsed.searchParams.get("page") === "1") {
      return new Response(JSON.stringify({
        data: [{ name: "WhatsApp", slug: "whatsapp", pools: [{ serviceId: "POOL-US-whatsapp", availableCount: 4, price: { amount: 0.42, currency: "EUR" } }] }],
        meta: { page: 1, totalPages: 2, hasNext: true }
      }), { status: 200 });
    }
    if (parsed.pathname === "/v1/otp/services") {
      return new Response(JSON.stringify({
        data: [{ name: "Telegram", slug: "telegram", pools: [{ serviceId: "POOL-US-telegram", availableCount: 2, price: { amount: 0.3, currency: "EUR" } }] }],
        meta: { page: 2, totalPages: 2, hasNext: false }
      }), { status: 200 });
    }
    if (parsed.pathname === "/v1/otp/activations" && options.method === "POST") {
      return new Response(JSON.stringify({ data: { activationId: "ord_EXAMPLE_activation_000000000000000001", status: "waiting" } }), { status: 201 });
    }
    if (parsed.pathname === "/v1/otp/activations/ord_EXAMPLE_activation_000000000000000001") {
      return new Response(JSON.stringify({ data: { activationId: "ord_EXAMPLE_activation_000000000000000001", status: "received", code: "123456" } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/esim/plans") {
      return new Response(JSON.stringify({ data: [{ planId: "pln_12345678901234567890", price: { amount: 3, currency: "EUR" } }], meta: { totalPages: 1 } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/hlr/products") {
      return new Response(JSON.stringify({ data: [{ productCode: "HLR", unitPrice: { amount: 0.02, currency: "EUR" } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: {} }), { status: 200 });
  };
  try {
    const result = await bitcall.getOtpServices("US_1");
    assert.equal(result.items.length, 2);
    assert.equal(result.items[0].pools[0].serviceId, "POOL-US-whatsapp");
    assert.equal(new URL(calls[0].url).searchParams.get("country_code"), "US_1");
    assert.equal(new URL(calls[0].url).searchParams.get("pageSize"), "200");
    assert.equal(calls.every(call => call.headers["x-key-id"] === "ak_test_example"), true);
    assert.equal(calls.every(call => call.headers["x-api-secret"] === "test-secret-never-log"), true);
    assert.equal(calls.every(call => !("Authorization" in call.headers)), true);

    const activation = await bitcall.createOtpActivation("POOL-US-whatsapp");
    assert.equal(activation.status, "waiting");
    assert.equal(JSON.parse(calls.at(-1).body).serviceId, "POOL-US-whatsapp");
    const status = await bitcall.getOtpActivation(activation.activationId);
    assert.equal(status.code, "123456");

    const plans = await bitcall.getEsimPlans();
    assert.equal(plans.items[0].planId, "pln_12345678901234567890");
    const products = await bitcall.getHlrProducts();
    assert.equal(products[0].productCode, "HLR");

    assert.throws(() => bitcall.request("GET", "/v1/otp/services", { env: {} }), error => error.code === "BITCALL_NOT_CONFIGURED");
    assert.throws(() => bitcall.createOtpActivation(""), error => error.code === "BITCALL_SERVICE_ID_REQUIRED");
    assert.throws(() => bitcall.getOtpActivation("not-an-activation"), error => error.code === "BITCALL_ACTIVATION_ID_INVALID");
    assert.equal(calls.filter(call => call.method === "POST").length, 1, "the client must not retry chargeable requests");
    console.log("Bitcall client tests passed (auth, pagination, opaque country codes, OTP rent/poll, eSIM/HLR catalogue reads, and no purchase retries).");
  } finally {
    global.fetch = oldFetch;
    if (oldId === undefined) delete process.env.BITCALL_KEY_ID; else process.env.BITCALL_KEY_ID = oldId;
    if (oldSecret === undefined) delete process.env.BITCALL_API_SECRET; else process.env.BITCALL_API_SECRET = oldSecret;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
