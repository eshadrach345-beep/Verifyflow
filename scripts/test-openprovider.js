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


  // SSL APIs are a separate permission surface from Mailcow and must use the same v1 bearer client.
  const sampleSslProduct = {
    id: 31,
    name: "PositiveSSL",
    brand_name: "Sectigo",
    category: "domain",
    validation_method: "domain",
    prices: [{
      period: 1,
      price: { reseller: { price: "9.59", currency: "USD" } }
    }]
  };
  assert.deepEqual(client.normalizeSslProductListPage({ results: [sampleSslProduct], total: 1 }), {
    results: [sampleSslProduct], total: 1
  });
  assert.deepEqual(client.normalizeSslProductListPage([sampleSslProduct]), {
    results: [sampleSslProduct], total: null
  });
  assert.throws(() => client.normalizeSslProductListPage({ unexpected: true }),
    error => error.code === "OPENPROVIDER_SSL_PRODUCT_LIST_UNCLEAR");
  await assert.rejects(() => client.listSslProducts({ limit: 1001 }),
    error => error.code === "OPENPROVIDER_SSL_PRODUCT_LIST_OPTIONS_INVALID");
  await assert.rejects(() => client.listSslApproverEmails({ productId: "x", domain: "example.com" }),
    error => error.code === "OPENPROVIDER_SSL_PRODUCT_ID_INVALID");
  await assert.rejects(() => client.listSslApproverEmails({ productId: 31, domain: "not-a-domain" }),
    error => error.code === "OPENPROVIDER_INVALID_DOMAIN");

  client.clearTokenCache();
  const sslCalls = [];
  global.fetch = async (url, options = {}) => {
    sslCalls.push({ url: String(url), options });
    if (String(url).endsWith("/auth/login")) {
      return new Response(JSON.stringify({ code: 0, desc: "", data: { token: "test-ssl-token" } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    if (String(url).includes("/ssl/products?")) {
      return new Response(JSON.stringify({ code: 0, desc: "", data: { results: [sampleSslProduct], total: 1 } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    if (String(url).includes("/ssl/orders?")) {
      return new Response(JSON.stringify({ code: 0, desc: "", data: { results: [{ id: 123, status: "PAI", product_id: 31, product_name: "PositiveSSL" }], total: 1 } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    if (String(url).includes("/ssl/approver-emails?")) {
      return new Response(JSON.stringify({ code: 0, desc: "", data: { results: ["admin@example.com", "postmaster@example.com"] } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    throw new Error("Unexpected Openprovider test URL: " + String(url));
  };
  const products = await client.listSslProducts({ limit: 1000, offset: 0, withPrice: true });
  assert.equal(products.results[0].id, 31);
  assert.equal(sslCalls[1].url, "https://api.openprovider.eu/v1/ssl/products?limit=1000&offset=0&with_price=true&with_supported_software=true&with_description=true");
  assert.equal(sslCalls[1].options.method, "GET");
  assert.equal(sslCalls[1].options.headers.Authorization, "Bearer test-ssl-token");
  const sslOrders = await client.listSslOrders({ limit: 1, offset: 0 });
  assert.equal(sslOrders.results[0].status, "PAI");
  assert.equal(sslCalls[2].url, "https://api.openprovider.eu/v1/ssl/orders?limit=1&offset=0");
  const approvers = await client.listSslApproverEmails({ productId: 31, domain: "example.com" });
  assert.deepEqual(approvers.emails, ["admin@example.com", "postmaster@example.com"]);
  assert.equal(sslCalls[3].url, "https://api.openprovider.eu/v1/ssl/approver-emails?product_id=31&domain=example.com");
  assert.equal(sslCalls[3].options.headers.Authorization, "Bearer test-ssl-token");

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
