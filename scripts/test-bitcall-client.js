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
    calls.push({ url: String(url), headers: options.headers, method: options.method });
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
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  try {
    const result = await bitcall.getOtpServices("US");
    assert.equal(result.items.length, 2);
    assert.equal(result.items[0].pools[0].serviceId, "POOL-US-whatsapp");
    assert.equal(new URL(calls[0].url).searchParams.get("country_code"), "US");
    assert.equal(new URL(calls[0].url).searchParams.get("pageSize"), "200");
    assert.equal(calls.every(call => call.headers["x-key-id"] === "ak_test_example"), true);
    assert.equal(calls.every(call => call.headers["x-api-secret"] === "test-secret-never-log"), true);
    assert.equal(calls.every(call => !("Authorization" in call.headers)), true);
    assert.throws(() => bitcall.request("GET", "/v1/otp/services", { env: {} }), error => error.code === "BITCALL_NOT_CONFIGURED");
    console.log("Bitcall client tests passed (auth headers, paginated read-only catalogue, safe missing-key handling).");
  } finally {
    global.fetch = oldFetch;
    if (oldId === undefined) delete process.env.BITCALL_KEY_ID; else process.env.BITCALL_KEY_ID = oldId;
    if (oldSecret === undefined) delete process.env.BITCALL_API_SECRET; else process.env.BITCALL_API_SECRET = oldSecret;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
