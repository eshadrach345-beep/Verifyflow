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

  const domain = client.splitDomain("example.com");
  assert.deepEqual(domain, { name: "example", extension: "com" });
  assert.deepEqual(client.splitDomain("example.co.uk"), { name: "example.co", extension: "uk" });
  await client.request("POST", "mailcow/domains", {
    body: { domain, description: "VerifyFlow customer domain", owner_handle: "TESTHANDLE" }
  });
  assert.equal(calls.length, 2, "first authenticated API request should log in once");
  assert.equal(calls[0].url, "https://api.openprovider.eu/v1/auth/login");
  assert.equal(calls[1].url, "https://api.openprovider.eu/v1/mailcow/domains");
  assert.equal(calls[1].options.headers.Authorization, "Bearer test-bearer-token");

  await client.request("GET", "/mailcow/dkim", { query: { "domain.name": "example", "domain.extension": "com" } });
  assert.equal(calls.length, 3, "bearer token should be cached for subsequent requests");
  assert.match(calls[2].url, /^https:\/\/api\.openprovider\.eu\/v1\/mailcow\/dkim\?/);

  client.clearTokenCache();
  global.fetch = async () => new Response(JSON.stringify({ code: 401, desc: "Invalid credentials", data: {} }), {
    status: 401, headers: { "Content-Type": "application/json" }
  });
  await assert.rejects(() => client.login(), error => error.code === "OPENPROVIDER_AUTH_FAILED");
  console.log("Openprovider API client tests passed.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
