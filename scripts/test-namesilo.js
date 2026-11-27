"use strict";

const assert = require("node:assert/strict");

async function main() {
  process.env.NAMESILO_API_KEY = "namesilo-unit-test-key";
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed, options });
    return new Response(JSON.stringify({
      reply: {
        code: 300,
        detail: "success",
        domain: parsed.searchParams.get("domain") || "example.com",
        status: "Pending at Registry",
        expires: "2027-12-01"
      }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const namesilo = require("../lib/namesilo");
    const availability = await namesilo.checkTransferAvailability("example.com");
    assert.equal(availability.code, 300);
    const availabilityCall = calls.at(-1);
    assert.equal(availabilityCall.url.pathname, "/api/checkTransferAvailability");
    assert.equal(availabilityCall.url.searchParams.get("domains"), "example.com");
    assert.equal(availabilityCall.options.method, "GET");

    await namesilo.transferDomain({ domain: "example.com", authCode: "test-auth-code" });
    const transferCall = calls.at(-1);
    assert.equal(transferCall.url.pathname, "/api/transferDomain");
    assert.equal(transferCall.url.searchParams.get("domain"), "example.com");
    const encoded = transferCall.url.searchParams.get("auth");
    assert.ok(encoded.startsWith("base64:"));
    assert.equal(Buffer.from(encoded.slice(7), "base64").toString("utf8"), "test-auth-code");
    assert.equal(transferCall.url.searchParams.get("private"), "1");
    assert.equal(transferCall.url.searchParams.get("auto_renew"), "0");

    const status = await namesilo.checkTransferStatus("example.com");
    assert.equal(status.status, "Pending at Registry");
    assert.equal(calls.at(-1).url.pathname, "/api/checkTransferStatus");

    const info = await namesilo.getDomainInfo("example.com");
    assert.equal(info.expires, "2027-12-01");
    assert.equal(calls.at(-1).url.pathname, "/api/getDomainInfo");

    await namesilo.renewDomain({ domain: "example.com", years: 2 });
    assert.equal(calls.at(-1).url.pathname, "/api/renewDomain");
    assert.equal(calls.at(-1).url.searchParams.get("years"), "2");

    await assert.rejects(
      () => namesilo.transferDomain({ domain: "example.com", authCode: "" }),
      error => error.code === "NAMESILO_INVALID_TRANSFER_CODE"
    );
    await assert.rejects(
      () => namesilo.renewDomain({ domain: "example.com", years: 11 }),
      error => error.code === "NAMESILO_INVALID_RENEWAL_TERM"
    );
    assert.ok(calls.every(call => call.url.searchParams.get("key") === "namesilo-unit-test-key"));

    global.fetch = async () => new Response(JSON.stringify({
      reply: { code: 500, detail: "temporary supplier failure" }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
    await assert.rejects(
      () => namesilo.transferDomain({ domain: "example.com", authCode: "test-auth-code" }),
      error => error.code === "NAMESILO_500" && error.providerCode === 500 &&
        error.outcomeUnknown === true && error.status >= 500 && namesilo.isOutcomeUnknown(error)
    );

    global.fetch = async () => new Response(JSON.stringify({
      reply: { code: 400, detail: "invalid request" }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
    await assert.rejects(
      () => namesilo.transferDomain({ domain: "example.com", authCode: "test-auth-code" }),
      error => error.code === "NAMESILO_400" && error.providerCode === 400 &&
        error.outcomeUnknown === false && error.status === 422 && !namesilo.isOutcomeUnknown(error)
    );

    global.fetch = async () => new Response("temporary upstream error", { status: 503 });
    await assert.rejects(
      () => namesilo.renewDomain({ domain: "example.com", years: 1 }),
      error => error.code === "NAMESILO_HTTP_503" && error.httpStatus === 503 &&
        error.outcomeUnknown === true && namesilo.isOutcomeUnknown(error)
    );
    // Domain bare-name search is a read-only batch operation across the selected priced extensions.
    const savedNamesiloMethods = {
      configured: namesilo.configured, getPrices: namesilo.getPrices, checkAvailability: namesilo.checkAvailability
    };
    try {
      namesilo.configured = () => true;
      namesilo.getPrices = async () => [
        { tld: ".com", registrationUsd: 11.05 },
        { tld: ".net", registrationUsd: 15.00 },
        { tld: ".org", registrationUsd: 12.00 },
        { tld: ".co.uk", registrationUsd: 9.00 }
      ];
      const availabilityBatches = [];
      namesilo.checkAvailability = async domains => {
        availabilityBatches.push(domains);
        return {
          available: { domain: [{ domain: "sample.com" }, { domain: "sample.co.uk" }] },
          unavailable: { domain: ["sample.net"] },
          invalid: { domain: [] }
        };
      };
      const searchHandler = require("../api-handlers/domains/search");
      async function invokeDomainSearch(query) {
        const response = {
          statusCode: 200, headers: {},
          setHeader(name, value) { this.headers[name] = value; },
          end(body) { this.body = String(body || ""); }
        };
        await searchHandler({ method: "GET", query }, response);
        return { status: response.statusCode, body: JSON.parse(response.body) };
      }
      const suggestions = await invokeDomainSearch({ name: "sample" });
      assert.equal(suggestions.status, 200);
      assert.equal(suggestions.body.ok, true);
      assert.deepEqual(availabilityBatches[0], "sample.com,sample.net,sample.org");
      assert.deepEqual(suggestions.body.results.map(row => row.status), ["available", "unavailable", "unknown"]);
      assert.equal(suggestions.body.results[0].domain, "sample.com");
      const exact = await invokeDomainSearch({ domain: "sample.co.uk" });
      assert.equal(exact.status, 200);
      assert.equal(exact.body.domain, "sample.co.uk");
      assert.equal(exact.body.status, "available");
      assert.equal(exact.body.supplierPriceUsd, 9);
      assert.equal(availabilityBatches[1], "sample.co.uk");
    } finally {
      namesilo.configured = savedNamesiloMethods.configured;
      namesilo.getPrices = savedNamesiloMethods.getPrices;
      namesilo.checkAvailability = savedNamesiloMethods.checkAvailability;
    }
    // Domain price snapshots are cached, and a short upstream outage must
    // serve the last verified prices while keeping checkout disabled.
    const savedEnv = {
      VERCEL_ENV: process.env.VERCEL_ENV,
      VERIFYFLOW_LIVE_ORDERS_ENABLED: process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED,
      NAMESILO_RETAIL_MARKUP_PERCENT: process.env.NAMESILO_RETAIL_MARKUP_PERCENT
    };
    try {
      process.env.VERCEL_ENV = "production";
      process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = "true";
      process.env.NAMESILO_RETAIL_MARKUP_PERCENT = "20";
      global.fetch = async () => new Response(JSON.stringify({
        reply: { code: 300, prices: { com: { registration: 10, renew: 12, transfer: 8 } } }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      const freshPrices = await namesilo.getPrices({ forceRefresh: true });
      assert.equal(freshPrices.length, 1);
      assert.equal(freshPrices[0].tld, ".com");
      const freshInfo = namesilo.getPriceCacheInfo();
      assert.equal(freshInfo.stale, false);
      assert.equal(freshInfo.count, 1);

      global.fetch = async () => new Response("NameSilo temporarily unavailable", { status: 503 });
      const stalePrices = await namesilo.getPrices({ forceRefresh: true });
      assert.deepEqual(stalePrices, freshPrices, "last verified catalogue must survive a temporary NameSilo outage");
      const staleInfo = namesilo.getPriceCacheInfo();
      assert.equal(staleInfo.stale, true);
      assert.equal(staleInfo.updatedAt, freshInfo.updatedAt);

      const catalogHandler = require("../api-handlers/domains/catalog");
      const catalogResponse = {
        statusCode: 200, headers: {},
        setHeader(name, value) { this.headers[name] = value; },
        end(body) { this.body = String(body || ""); }
      };
      await catalogHandler({ method: "GET" }, catalogResponse);
      const catalogBody = JSON.parse(catalogResponse.body);
      assert.equal(catalogResponse.statusCode, 200);
      assert.equal(catalogBody.ok, true);
      assert.equal(catalogBody.priceDataStale, true);
      assert.equal(catalogBody.orderingEnabled, false, "stale domain prices must never allow checkout");
      assert.equal(catalogBody.updatedAt, freshInfo.updatedAt);
      assert.match(catalogResponse.headers["Cache-Control"], /s-maxage=3600/);
    } finally {
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    console.log("NameSilo API and domain-search tests passed (transfer, renewal, bare-name batch suggestions and multi-label TLD handling).");
  } finally {
    global.fetch = originalFetch;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
