"use strict";

const assert = require("node:assert/strict");
const client = require("../lib/openprovider");

(async () => {
  process.env.OPENPROVIDER_API_URL = "https://api.openprovider.eu/v1";
  process.env.OPENPROVIDER_USERNAME = "unit-test-user";
  process.env.OPENPROVIDER_PASSWORD = "unit-test-password";
  process.env.OPENPROVIDER_RESELLER_HANDLE = "TESTHANDLE";
  client.clearTokenCache();

  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/auth/login")) {
      return new Response(JSON.stringify({ code: 0, desc: "", data: { token: "test-bearer-token" } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ code: 0, desc: "", data: { success: true, id: 123456, quota: 15, expired_at: "2027-01-01T00:00:00Z" } }), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  };

  assert.equal(await client.authenticate(), true, "authentication helper must confirm the bearer-token login without exposing the token");
  assert.equal(calls.length, 1, "authentication check should perform one login");

  const domain = client.splitDomain("example.com");
  assert.deepEqual(domain, { name: "example", extension: "com" });
  const sampleDomain = { domain: { name: "example", extension: "com" } };
  assert.deepEqual(client.normalizeDomainListPage([sampleDomain]), { results: [sampleDomain], total: null },
    "a bare domain array must be recognized");
  assert.deepEqual(client.normalizeDomainListPage({ results: [sampleDomain], total: 1 }), { results: [sampleDomain], total: 1 },
    "the results/total list shape must be recognized");
  assert.deepEqual(client.normalizeDomainListPage({ domains: [sampleDomain] }), { results: [sampleDomain], total: null },
    "a domains array wrapper must be recognized");
  assert.deepEqual(client.normalizeDomainListPage({ items: [sampleDomain] }), { results: [sampleDomain], total: null },
    "an items array wrapper must be recognized");
  assert.deepEqual(client.normalizeDomainListPage({ domain: sampleDomain.domain }), { results: [{ domain: sampleDomain.domain }], total: 1 },
    "a single-domain response must be recognized");
  assert.throws(() => client.normalizeDomainListPage({ message: "unexpected" }),
    error => error.code === "OPENPROVIDER_DOMAIN_LIST_UNCLEAR");
  await client.request("POST", "mailcow/domains", {
    body: { domain, description: "VerifyFlow customer domain", owner_handle: "TESTHANDLE" }
  });
  assert.equal(calls.length, 2, "API request should reuse the authenticated bearer token");
  assert.equal(calls[0].url, "https://api.openprovider.eu/v1/auth/login");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    username: "unit-test-user", password: "unit-test-password", ip: "0.0.0.0"
  }, "Openprovider login must include the documented client IP field.");
  assert.equal(calls[1].url, "https://api.openprovider.eu/v1/mailcow/domains");
  assert.equal(calls[1].options.headers.Authorization, "Bearer test-bearer-token");

  await client.request("GET", "/mailcow/dkim", { query: { "domain.name": "example", "domain.extension": "com" } });
  assert.equal(calls.length, 3, "bearer token should be cached for subsequent requests");
  assert.match(calls[2].url, /^https:\/\/api\.openprovider\.eu\/v1\/mailcow\/dkim\?/);

  await client.createMailboxSeats(3, "1");
  assert.equal(calls[3].url, "https://api.openprovider.eu/v1/mailcow/orders");
  assert.deepEqual(JSON.parse(calls[3].options.body), { quantity: "3", period: "1" });

  await client.assignMailbox({
    domain: { name: "example", extension: "com" },
    mailbox: "sales",
    name: "Sales Team",
    password: "Strong!Mailbox2026",
    resetPassword: false,
    subscriptionPeriod: "1"
  });
  assert.equal(calls[4].url, "https://api.openprovider.eu/v1/mailcow/orders/assign");
  assert.deepEqual(JSON.parse(calls[4].options.body), {
    name: "Sales Team",
    domain: { name: "example", extension: "com" },
    mailbox: "sales",
    password: "Strong!Mailbox2026",
    reset_password: false,
    subscription_period: "1"
  });

  client.clearTokenCache();
  global.fetch = async () => new Response(JSON.stringify({ code: 401, desc: "Invalid credentials", data: {} }), {
    status: 401, headers: { "Content-Type": "application/json" }
  });
  await assert.rejects(() => client.request("GET", "mailcow/dkim"), error => error.code === "OPENPROVIDER_AUTH_FAILED");
  console.log("Openprovider API client tests passed.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
