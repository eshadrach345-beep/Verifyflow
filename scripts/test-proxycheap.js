"use strict";
const assert = require("node:assert/strict");

async function main() {
  process.env.PROXYCHEAP_API_KEY = "test-key";
  process.env.PROXYCHEAP_API_SECRET = "test-secret";
  process.env.PROXYCHEAP_MARGIN_PERCENT = "65"; // ignored: pricing is fixed at 80%.
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    let payload = {};
    if (String(url).endsWith("/v2/order")) payload = { items: [{ id: "rotating-mobile", name: "Rotating Mobile", plans: [{ id: "basic", name: "Basic" }] }] };
    else if (String(url).endsWith("/v2/order/rotating-mobile")) payload = { serviceId: "rotating-mobile", countries: ["US", "GB"] };
    else if (String(url).endsWith("/price")) payload = { finalPrice: 4.25, currency: "USD" };
    else if (String(url).endsWith("/execute")) payload = { id: "order-123", totalPrice: "4.25" };
    else if (String(url).endsWith("/orders/order-123/proxies")) payload = [{ id: 1, status: "ACTIVE", proxyType: "HTTP", authentication: { username: "proxy-user", password: "proxy-pass" }, connection: { connectIp: "192.0.2.10", httpPort: 8080 } }];
    else if (String(url).endsWith("/account/balance")) payload = { balance: 100 };
    return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    delete require.cache[require.resolve("../lib/proxycheap")];
    const pc = require("../lib/proxycheap");

    const checkoutSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/orders/create.js"), "utf8");
    const dashboardCheckoutSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../dashboard-checkout.js"), "utf8");
    const probeSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/admin/proxycheap-probe.js"), "utf8");
    const supplierAdminSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/admin/suppliers.js"), "utf8");
    const quoteSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/proxies/quote.js"), "utf8");
    assert.ok(!quoteSource.includes('provider: "proxycheap"'), "public proxy quotes must not expose the upstream supplier");
    assert.ok(!quoteSource.includes("supplierPriceCents: quote.supplierPriceCents"), "public proxy quotes must not disclose wholesale cost");
    assert.ok(!quoteSource.includes("Proxy-Cheap proxy"), "public proxy quote fallback must use VerifyFlow wording");
    assert.ok(dashboardCheckoutSource.includes("Price confirmed by VerifyFlow."));
    assert.ok(!dashboardCheckoutSource.includes("Price confirmed by Proxy-Cheap."), "supplier name must not appear in customer-facing proxy pricing");
    assert.ok(supplierAdminSource.includes("catalogue = await proxycheap.getServices();"),
      "The supplier admin connection status must be based on the authenticated catalogue request.");
    assert.ok(supplierAdminSource.includes("catch (balanceError)") &&
      supplierAdminSource.includes("balance unavailable ("),
      "A failed optional balance request must not mark a successful catalogue connection as disconnected.");
    assert.ok(!supplierAdminSource.includes("Promise.all([proxycheap.getServices(), proxycheap.getBalance()])"),
      "The admin status must not couple catalogue connectivity to the optional balance endpoint.");
    assert.ok(probeSource.includes("const raw = await pc.getServices();"),
      "The admin probe must verify the authenticated Proxy-Cheap REST catalogue.");
    assert.ok(probeSource.includes("catch (balanceError)") && probeSource.includes("balanceErrorCode"),
      "An optional balance endpoint failure must not hide a successful supplier API authentication.");
    assert.ok(!probeSource.includes("Promise.all([pc.getServices(), pc.getBalance()])"),
      "The optional balance lookup must not be able to fail the primary connectivity check.");
    const proxyGate = checkoutSource.indexOf('if (process.env.VERCEL_ENV === "production" && (', checkoutSource.indexOf('} else if (productType === "mobile_proxy")'));
    const proxyQuote = checkoutSource.indexOf("const supplierQuote = await proxycheap.getPrice", proxyGate);
    const walletOrderCreation = checkoutSource.indexOf("createWalletOrder({", proxyGate);
    assert.ok(proxyGate >= 0 && proxyQuote > proxyGate && walletOrderCreation > proxyQuote,
      "Proxy-Cheap readiness gate and live supplier quote must run before wallet payment is taken");
    assert.ok(checkoutSource.includes('process.env.PROXYCHEAP_FULFILMENT_ENABLED !== "true"'));
    assert.ok(checkoutSource.includes('process.env.PROXYCHEAP_AUTOBUY_CONFIRMED !== "true"'));
    assert.ok(checkoutSource.includes("!process.env.PROXYCHEAP_API_KEY || !process.env.PROXYCHEAP_API_SECRET"));
    const services = await pc.getServices();
    assert.equal(services.items[0].id, "rotating-mobile");
    const existingMockFetch = global.fetch;
    const fallbackMethods = [];
    global.fetch = async (url, options = {}) => {
      if (String(url).endsWith("/v2/order")) {
        fallbackMethods.push(options.method);
        if (options.method === "POST") return new Response("", { status: 405 });
        return new Response(JSON.stringify({ services: [{ id: "rotating-mobile" }] }), {
          status: 200, headers: { "Content-Type": "application/json" }
        });
      }
      throw new Error("Unexpected fallback test request");
    };
    const fallbackServices = await pc.getServices();
    assert.equal(fallbackServices.services[0].id, "rotating-mobile");
    assert.deepEqual(fallbackMethods, ["POST", "GET"], "The services endpoint must retry GET when the documented POST method is rejected");
    global.fetch = existingMockFetch;
    const setup = await pc.getSetup("rotating-mobile", "basic");
    assert.deepEqual(setup.countries, ["US", "GB"]);
    const quote = await pc.getPrice("rotating-mobile", { planId: "basic", quantity: 1, country: "US", traffic: 1 });
    assert.deepEqual(pc.quotePrice(quote), { supplierPriceCents: 425, salePriceCents: 765, supplierCurrency: "USD" });
    const order = await pc.executeOrder("rotating-mobile", { planId: "basic", quantity: 1, country: "US", traffic: 1 });
    assert.equal(order.id, "order-123");
    const proxies = await pc.getOrderProxies(order.id);
    assert.equal(proxies[0].status, "ACTIVE");
    assert.equal((await pc.getBalance()).balance, 100);
    assert.deepEqual(pc.buildMobileConfig({ traffic: 5 }, "basic"), { traffic: 5, planId: "basic" });
    assert.deepEqual(pc.buildMobileConfig({ traffic: 5, planId: "basic" }), { traffic: 5, planId: "basic" });
    assert.throws(() => pc.buildMobileConfig({ traffic: 0 }), e => e.code === "PROXYCHEAP_INVALID_INPUT");
    assert.throws(() => pc.buildMobileConfig({ traffic: 1.5 }), e => e.code === "PROXYCHEAP_INVALID_INPUT");
    assert.deepEqual(pc.buildProxyConfig("rotating-mobile", { traffic: 5 }, "basic"), { planId: "basic", traffic: 5 });
    assert.deepEqual(pc.buildProxyConfig("rotating-residential", { traffic: 2, country: "US", region: "California" }, "basic"),
      { planId: "basic", traffic: 2, country: "US", region: "California" });
    assert.deepEqual(pc.buildProxyConfig("static-datacenter-ipv4", { quantity: 2, months: 3 }, "premium"),
      { planId: "premium", quantity: 2, period: { unit: "months", value: 3 } });
    assert.deepEqual(pc.buildProxyConfig("static-residential-ipv4", {
      quantity: 1, months: 1, country: "US", region: "New York", city: "New York City", ispId: "isp-123"
    }, "basic"), {
      planId: "basic", quantity: 1, period: { unit: "months", value: 1 },
      country: "US", region: "New York", city: "New York City", ispId: "isp-123"
    });
    assert.throws(() => pc.buildProxyConfig("static-datacenter-ipv4", { quantity: 101 }), e => e.code === "PROXYCHEAP_INVALID_INPUT");
    assert.throws(() => pc.buildProxyConfig("static-residential-ipv4", { quantity: 1, region: "New York" }), e => e.code === "PROXYCHEAP_INVALID_INPUT");
    assert.equal(pc.extractOrderId(order), "order-123");
    const summary = pc.summarizeProxies({ status: "ACTIVE" }, proxies);
    assert.equal(summary.status, "active");
    assert.deepEqual(summary.gateway, { host: "192.0.2.10", port: 8080, username: "proxy-user", password: "proxy-pass", protocol: "HTTP" });
    assert.ok(calls.filter(call => !call.url.endsWith("/account/balance")).every(call => call.options.headers["X-Api-Key"] === "test-key" && call.options.headers["X-Api-Secret"] === "test-secret"));
    const balanceCall = calls.find(call => call.url.endsWith("/account/balance"));
    assert.equal(balanceCall.options.headers["X-Api-Key"], "test-key");
    assert.equal(balanceCall.options.headers["X-Api-Secret"], undefined);
    assert.ok(calls.some(call => call.url === "https://api.proxy-cheap.com/v2/order"));
    assert.throws(() => pc.getSetup("../bad"), e => e.code === "PROXYCHEAP_INVALID_INPUT");
    assert.throws(() => pc.quotePrice({ finalPrice: -1, currency: "USD" }), e => e.code === "PROXYCHEAP_INVALID_PRICE");
    process.env.PROXYCHEAP_API_SECRET = "";
    await assert.rejects(() => pc.getServices(), e => e.code === "PROXYCHEAP_NOT_CONFIGURED");
    console.log("Proxy-Cheap API tests passed.");
  } finally {
    global.fetch = originalFetch;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
