"use strict";
const assert = require("node:assert/strict");
const bitcall = require("../lib/bitcall");

async function main() {
  const oldFetch = global.fetch;
  const oldId = process.env.BITCALL_KEY_ID;
  const oldSecret = process.env.BITCALL_API_SECRET;
  const oldRate = process.env.VERIFYFLOW_EUR_USD_RATE;
  const oldNgnRate = process.env.VERIFYFLOW_USD_NGN_RATE;
  process.env.VERIFYFLOW_USD_NGN_RATE = "1400";
  process.env.BITCALL_KEY_ID = "ak_test_example";
  process.env.BITCALL_API_SECRET = "test-secret-never-log";
  process.env.VERIFYFLOW_EUR_USD_RATE = "1.10";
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
    if (parsed.pathname === "/v1/otp/services/POOL-US-whatsapp") {
      return new Response(JSON.stringify({ data: [{
        serviceId: "POOL-US-whatsapp", name: "WhatsApp", availableCount: 4,
        price: { amount: 0.42, currency: "EUR" }, country: { countryCode: "US_1", name: "United States" }
      }] }), { status: 200 });
    }
    if (parsed.pathname === "/v1/balance") {
      return new Response(JSON.stringify({ balance: 25, reserved: 2, currency: "EUR" }), { status: 200 });
    }
    if (parsed.pathname === "/v1/otp/activations" && options.method === "POST") {
      return new Response(JSON.stringify({ data: { activationId: "ord_EXAMPLE_activation_000000000000000001", status: "waiting" } }), { status: 201 });
    }
    if (parsed.pathname === "/v1/otp/activations/ord_EXAMPLE_activation_000000000000000001") {
      return new Response(JSON.stringify({ data: { activationId: "ord_EXAMPLE_activation_000000000000000001", status: "received", code: "123456" } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/esim/plans") {
      return new Response(JSON.stringify({ data: [{ planId: "pln_12345678901234567890", name: "1 GB - 10 SMS - 10 Mins - 7 days", dataMb: 1024, validityDays: 7, capabilities: { data: true, voice: true, sms: true, fiveG: true }, price: { amount: 3, currency: "EUR" } }], meta: { totalPages: 1 } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/esim/orders" && options.method === "POST") {
      return new Response(JSON.stringify({ data: { orderId: "ord_esim_1234567890", status: "pending" } }), { status: 202 });
    }
    if (parsed.pathname === "/v1/esim/orders/ord_esim_1234567890") {
      return new Response(JSON.stringify({ data: { orderId: "ord_esim_1234567890", status: "delivered", esims: [{ iccid: "89012345678901234567" }] } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/esim/profiles/89012345678901234567") {
      return new Response(JSON.stringify({ data: { iccid: "89012345678901234567", activationCode: "LPA:1$SM-DP.EXAMPLE$MATCHING", appleInstallUrl: "https://example.test/install" } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/hlr/products") {
      return new Response(JSON.stringify({ data: [
        { productCode: "hlr:V11", category: "hlr", price: { amount: 1, currency: "EUR" } },
        { productCode: "mnp:V11", category: "mnp", price: { amount: 0.5, currency: "EUR" } },
        { productCode: "nt:V11", category: "nt", price: { amount: 0.25, currency: "EUR" } }
      ], meta: { hasNext: false } }), { status: 200 });
    }
    if (parsed.pathname === "/v1/hlr/lookups" && options.method === "POST") {
      return new Response(JSON.stringify({ data: { jobId: "123e4567-e89b-12d3-a456-426614174000", status: "queued", price: { amount: 0.04, currency: "EUR" } } }), { status: 202 });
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
    const account = await bitcall.getBalance();
    assert.equal(account.balance, 25);
    assert.equal(account.reserved, 2);
    const otpQuote = await bitcall.quoteOtpProduct("POOL-US-whatsapp", "US_1");
    assert.equal(otpQuote.provider, "bitcall");
    assert.equal(otpQuote.supplierInput.countryCode, "US_1");
    assert.equal(otpQuote.supplierPriceCents, 47);
    assert.equal(otpQuote.supplierCurrency, "USD");
    assert.equal(otpQuote.salePriceCents, 119, "OTP earns at least ₦1,000 profit or 150% profit-on-cost, whichever is higher");
    assert.equal(bitcall.otpRetailPriceCents(50), 125, "$0.50 cost uses the greater of 150% profit and the ₦1,000 floor");
    assert.equal(bitcall.otpRetailPriceCents(10), 82, "$0.10 OTP still earns the ₦1,000 minimum profit");
    assert.equal(bitcall.otpRetailPriceCents(99), 248, "$0.99 OTP uses 150% profit-on-cost when that is higher");
    assert.equal(bitcall.otpRetailPriceCents(100), 250, "$1.00 OTP earns 150% profit-on-cost");
    assert.equal(bitcall.otpRetailPriceCents(10, { VERIFYFLOW_USD_NGN_RATE: "1400.5" }), 82, "decimal FX rates are accepted");
    assert.throws(() => bitcall.otpRetailPriceCents(10, {}), error => error.code === "BITCALL_USD_NGN_RATE_MISSING");
    assert.throws(() => bitcall.otpRetailPriceCents(10, { VERIFYFLOW_USD_NGN_RATE: "0" }), error => error.code === "BITCALL_USD_NGN_RATE_INVALID");

    const plans = await bitcall.getEsimPlans();
    assert.equal(plans.items[0].planId, "pln_12345678901234567890");
    const esimQuote = await bitcall.quoteEsimProduct("pln_12345678901234567890");
    assert.deepEqual(esimQuote.productSnapshot.capabilities, { data: true, voice: true, sms: true, fiveG: true });
    assert.equal(esimQuote.productSnapshot.smsCount, 10);
    assert.equal(esimQuote.productSnapshot.voiceMinutes, 10);
    assert.equal(esimQuote.salePriceCents, 594); // EUR 3.00 × 1.10 USD rate × 1.80 = USD 5.94
    const esimOrder = await bitcall.createEsimOrder("pln_12345678901234567890");
    assert.equal(esimOrder.orderId, "ord_esim_1234567890");
    const esimDetail = await bitcall.getEsimOrder(esimOrder.orderId);
    const esimProfile = await bitcall.getEsimProfile(esimDetail.esims[0].iccid);
    assert.equal(esimProfile.activationCode.startsWith("LPA:"), true);
    const products = await bitcall.getHlrProducts();
    assert.equal(products[0].productCode, "hlr:V11");
    const hlrQuote = await bitcall.quoteHlrProduct("hlr:V11", ["+447700900123"]);
    assert.equal(hlrQuote.salePriceCents, 198); // EUR 1.00 × 1.10 USD rate × 1.80 = USD 1.98
    assert.equal(hlrQuote.supplierCurrency, "USD");
    assert.equal(hlrQuote.supplierInput.lookupType, "hlr-single");
    const mnpQuote = await bitcall.quoteHlrProduct("mnp:V11", ["+447700900123"]);
    assert.equal(mnpQuote.salePriceCents, 99);
    assert.equal(mnpQuote.supplierInput.lookupType, "mnp-single");
    const ntQuote = await bitcall.quoteHlrProduct("nt:V11", ["+447700900123", "+2348012345678"]);
    assert.equal(ntQuote.salePriceCents, 102);
    assert.equal(ntQuote.supplierInput.lookupType, "nt-batch");
    const hlrJob = await bitcall.submitHlrLookup({ lookupType: "hlr-batch", productCode: "hlr:V11", numbers: ["+447700900123", "+2348012345678"] });
    assert.equal(hlrJob.status, "queued");
    assert.deepEqual(JSON.parse(calls.at(-1).body).numbers, ["+447700900123", "+2348012345678"]);

    await assert.rejects(() => bitcall.request("GET", "/v1/otp/services", { env: {} }), error => error.code === "BITCALL_NOT_CONFIGURED");
    await assert.rejects(() => bitcall.createOtpActivation(""), error => error.code === "BITCALL_SERVICE_ID_REQUIRED");
    await assert.rejects(() => bitcall.getOtpActivation("not-an-activation"), error => error.code === "BITCALL_ACTIVATION_ID_INVALID");
    assert.equal(calls.filter(call => call.method === "POST").length, 3, "the client must not retry chargeable requests");
    console.log("Bitcall client tests passed (auth, account balance, pagination, exact OTP quote, activation, eSIM and HLR APIs, and no automatic purchase retries).");
  } finally {
    global.fetch = oldFetch;
    if (oldId === undefined) delete process.env.BITCALL_KEY_ID; else process.env.BITCALL_KEY_ID = oldId;
    if (oldSecret === undefined) delete process.env.BITCALL_API_SECRET; else process.env.BITCALL_API_SECRET = oldSecret;
    if (oldRate === undefined) delete process.env.VERIFYFLOW_EUR_USD_RATE; else process.env.VERIFYFLOW_EUR_USD_RATE = oldRate;
    if (oldNgnRate === undefined) delete process.env.VERIFYFLOW_USD_NGN_RATE; else process.env.VERIFYFLOW_USD_NGN_RATE = oldNgnRate;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
