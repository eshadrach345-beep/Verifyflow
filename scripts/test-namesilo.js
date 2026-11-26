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
    console.log("NameSilo API tests passed (transfer availability, base64 EPP handling, transfer status, domain info and renewal term validation).");
  } finally {
    global.fetch = originalFetch;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
