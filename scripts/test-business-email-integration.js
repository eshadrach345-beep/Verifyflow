"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { fulfilmentEnabledForOrder, enqueuePaidOrder } = require("../lib/fulfilment");
const businessEmail = require("../lib/business-email");
const namesilo = require("../lib/namesilo");
const openprovider = require("../lib/openprovider");

const liveEnv = {
  SQUAD_ENVIRONMENT: "LIVE",
  VERIFYFLOW_BUSINESS_EMAIL_ENABLED: "true",
  VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED: "true",
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  OPENPROVIDER_API_URL: "https://api.openprovider.eu/v1",
  OPENPROVIDER_USERNAME: "test-user",
  OPENPROVIDER_PASSWORD: "test-password",
  OPENPROVIDER_RESELLER_HANDLE: "TEST-HANDLE",
  OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "700",
  NAMESILO_API_KEY: "test-namesilo-key",
  BUSINESS_EMAIL_ENCRYPTION_KEY: "test-business-email-encryption-key-that-is-long-enough",
  NEXT_PUBLIC_WEBMAIL_URL: "https://mail.verifyflow.us.ci"
};

async function testVerifiedPaymentGate() {
  assert.equal(businessEmail.isBusinessEmailPaymentVerified({
    payment_status: "paid", payment_provider: "squad", verified_at: new Date(), order_status: "paid"
  }), true);
  assert.equal(businessEmail.isBusinessEmailPaymentVerified({
    payment_status: "paid", payment_provider: "nowpayments", verified_at: new Date(), order_status: "paid"
  }), true);
  assert.equal(businessEmail.isBusinessEmailPaymentVerified({
    payment_status: "paid", payment_provider: "wallet", verified_at: new Date(), order_status: "paid"
  }), true);
  for (const row of [
    { payment_status: "paid", payment_provider: "squad", verified_at: null, order_status: "paid" },
    { payment_status: "pending", payment_provider: "squad", verified_at: new Date(), order_status: "awaiting_payment" },
    { payment_status: "paid", payment_provider: "squad", verified_at: new Date(), order_status: "refunded" }
  ]) assert.equal(businessEmail.isBusinessEmailPaymentVerified(row), false);
}

function testFulfilmentGate() {
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, liveEnv, "business_email"), true);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, NAMESILO_API_KEY: "" }, "business_email"), true,
    "missing NameSilo DNS credentials must not prevent the Openprovider mailbox provisioning attempt.");
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED: "false" }, "business_email"), true);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, Object.fromEntries(Object.entries(liveEnv).filter(([key]) => key !== "VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED")), "business_email"), true);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, VERIFYFLOW_BUSINESS_EMAIL_ENABLED: "false" }, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, NEXT_PUBLIC_WEBMAIL_URL: "https://verifyflow.us.ci" }, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, NEXT_PUBLIC_WEBMAIL_URL: "https://mail.example.test" }, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, liveEnv, "rdp_server"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", { sandboxTest: true }, liveEnv, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", { noFulfilment: true }, liveEnv, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "" }, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, SQUAD_ENVIRONMENT: "SANDBOX" }, "business_email"), false);
}


function testOpenproviderInventoryShapeDiagnostics() {
  assert.throws(
    () => openprovider.normalizeDomainListPage({ unexpected_payload: true }),
    error => {
      assert.equal(error.code, "OPENPROVIDER_DOMAIN_LIST_UNCLEAR");
      assert.equal(error.responseReceived, true);
      assert.equal(error.responseDataType, "object");
      assert.deepEqual(error.responseKeys, ["unexpected_payload"]);
      return true;
    }
  );
  assert.throws(
    () => openprovider.normalizeDomainListPage(null),
    error => error.code === "OPENPROVIDER_DOMAIN_LIST_UNCLEAR" &&
      error.responseReceived === true && error.responseDataType === "null"
  );
}

async function testOpenproviderEmptyMailcowInventory() {
  const keys = ["OPENPROVIDER_API_URL", "OPENPROVIDER_USERNAME", "OPENPROVIDER_PASSWORD", "OPENPROVIDER_RESELLER_HANDLE"];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  const previousFetch = global.fetch;
  const urls = [];
  try {
    for (const [key, value] of Object.entries(liveEnv)) {
      if (keys.includes(key)) process.env[key] = value;
    }
    openprovider.clearTokenCache();
    global.fetch = async (url, options = {}) => {
      urls.push(String(url));
      if (String(url).endsWith("/auth/login")) {
        return new Response(JSON.stringify({
          code: 0,
          data: { token: "test-openprovider-token", expires_at: "2030-01-01T00:00:00Z" },
          desc: ""
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      assert.equal(String(url), "https://api.openprovider.eu/v1/mailcow/domains/list?limit=1&offset=0");
      assert.equal(options.method, "GET");
      assert.match(options.headers.Authorization, /^Bearer /);
      return new Response(JSON.stringify({
        code: 99,
        data: null,
        desc: "No data returned"
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const inventory = await openprovider.listDomains({ limit: 1, maxPages: 1 });
    assert.deepEqual(inventory, { results: [], total: 0 },
      "Openprovider code 99 means an empty Mailcow inventory for the read-only list endpoint");
    assert.equal(urls.length, 2);
    assert.equal(urls[1], "https://api.openprovider.eu/v1/mailcow/domains/list?limit=1&offset=0");
  } finally {
    global.fetch = previousFetch;
    openprovider.clearTokenCache();
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function testOpenproviderNonEmptyInventoryErrorsStillBlock() {
  const keys = ["OPENPROVIDER_API_URL", "OPENPROVIDER_USERNAME", "OPENPROVIDER_PASSWORD", "OPENPROVIDER_RESELLER_HANDLE"];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  const previousFetch = global.fetch;
  try {
    for (const [key, value] of Object.entries(liveEnv)) {
      if (keys.includes(key)) process.env[key] = value;
    }
    openprovider.clearTokenCache();
    global.fetch = async url => {
      if (String(url).endsWith("/auth/login")) {
        return new Response(JSON.stringify({
          code: 0,
          data: { token: "test-openprovider-token", expires_at: "2030-01-01T00:00:00Z" },
          desc: ""
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        code: 2401, data: null, desc: "Mailcow inventory permission denied"
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    await assert.rejects(
      openprovider.listDomains({ limit: 1, maxPages: 1 }),
      error => error.code === "OPENPROVIDER_API_ERROR" && Number(error.providerCode) === 2401
    );
  } finally {
    global.fetch = previousFetch;
    openprovider.clearTokenCache();
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function testOpenproviderApiErrorDiagnostics() {
  const keys = ["OPENPROVIDER_API_URL", "OPENPROVIDER_USERNAME", "OPENPROVIDER_PASSWORD", "OPENPROVIDER_RESELLER_HANDLE"];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  const previousFetch = global.fetch;
  let calls = 0;
  try {
    for (const [key, value] of Object.entries(liveEnv)) {
      if (keys.includes(key)) process.env[key] = value;
    }
    openprovider.clearTokenCache();
    global.fetch = async (url, options = {}) => {
      calls += 1;
      if (String(url).endsWith("/auth/login")) {
        return new Response(JSON.stringify({
          code: 0,
          data: { token: "test-openprovider-token", expires_at: "2030-01-01T00:00:00Z" },
          desc: ""
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      assert.equal(String(url), "https://api.openprovider.eu/v1/mailcow/domains/list?limit=1&offset=0");
      assert.equal(options.method, "GET");
      assert.match(options.headers.Authorization, /^Bearer /);
      return new Response(JSON.stringify({
        code: 2401,
        data: null,
        desc: "Mailcow inventory permission denied"
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    await assert.rejects(
      openprovider.request("GET", "mailcow/domains/list", { query: { limit: 1, offset: 0 } }),
      error => {
        assert.equal(error.code, "OPENPROVIDER_API_ERROR");
        assert.equal(error.providerHttpStatus, 200);
        assert.equal(error.providerCode, 2401);
        assert.equal(error.providerDescription, "Mailcow inventory permission denied");
        assert.equal(error.responseReceived, true);
        return true;
      }
    );
    assert.equal(calls, 2, "a read-only API error should retain diagnostic details after one authentication call");
  } finally {
    global.fetch = previousFetch;
    openprovider.clearTokenCache();
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function testOpenproviderSeatOrderResponses() {
  assert.deepEqual(businessEmail.normalizeSeatOrderResponse({ success: true }), {
    id: null, quota: null, expiresAt: null
  }, "a documented explicit success response must be accepted even when Create order returns no ID");
  assert.deepEqual(businessEmail.normalizeSeatOrderResponse({ success: true, id: 123456, quota: 15, expired_at: "2027-01-01T00:00:00Z" }), {
    id: "123456", quota: 15, expiresAt: new Date("2027-01-01T00:00:00Z")
  });
  assert.throws(() => businessEmail.normalizeSeatOrderResponse({ success: false }),
    error => error.code === "OPENPROVIDER_SEAT_ORDER_REJECTED");
  assert.throws(() => businessEmail.normalizeSeatOrderResponse({}),
    error => error.code === "OPENPROVIDER_SEAT_ORDER_RESPONSE_UNCLEAR" && error.outcomeUnknown === true);
  assert.throws(() => businessEmail.normalizeSeatOrderResponse({ success: true, id: "not-a-number" }),
    error => error.code === "OPENPROVIDER_SEAT_ORDER_RESPONSE_UNCLEAR");
}

function testBusinessEmailCheckoutGate() {
  const keys = Object.keys(liveEnv);
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(liveEnv)) process.env[key] = value;
    assert.equal(businessEmail.fulfilmentConfigured(), true, "complete supplier and DNS configuration should allow an automatic provisioning attempt");
    delete process.env.VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED;
    assert.equal(businessEmail.fulfilmentConfigured(), true, "automatic provisioning attempts must not require a prior successful live mailbox test");
    assert.equal(businessEmail.manualCheckoutConfigured(), true, "secure paid checkout must remain available for manual fallback");
    process.env.VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED = "false";
    assert.equal(businessEmail.fulfilmentConfigured(), true, "an old false live-test flag must not disable the requested automatic attempt");
    assert.equal(businessEmail.manualCheckoutConfigured(), true, "manual fallback checkout must not depend on supplier live-test confirmation");
    delete process.env.NAMESILO_API_KEY;
    assert.equal(businessEmail.fulfilmentConfigured(), true, "automatic Openprovider provisioning must still be attempted before the manual DNS fallback when NameSilo API credentials are absent");
    assert.equal(businessEmail.dnsAutomationConfigured(), false, "the admin must be told that DNS automation is unavailable");
    assert.equal(businessEmail.manualCheckoutConfigured(), true, "manual checkout must not depend on supplier or DNS credentials");
    delete process.env.OPENPROVIDER_API_URL;
    delete process.env.OPENPROVIDER_USERNAME;
    delete process.env.OPENPROVIDER_PASSWORD;
    delete process.env.OPENPROVIDER_RESELLER_HANDLE;
    assert.equal(businessEmail.fulfilmentConfigured(), false, "automatic provisioning must remain unavailable when Openprovider itself is not configured");
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function testBrandedWebmailUrl() {
  const previous = process.env.NEXT_PUBLIC_WEBMAIL_URL;
  try {
    process.env.NEXT_PUBLIC_WEBMAIL_URL = "https://verifyflow.us.ci";
    assert.equal(businessEmail.webmailUrl(), "", "the storefront URL must not be accepted as webmail");
    process.env.NEXT_PUBLIC_WEBMAIL_URL = "https://mail.example.test";
    assert.equal(businessEmail.webmailUrl(), "", "an unapproved hostname must not be accepted");
    process.env.NEXT_PUBLIC_WEBMAIL_URL = "https://mail.verifyflow.us.ci";
    assert.equal(businessEmail.webmailUrl(), "https://mail.verifyflow.us.ci");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_WEBMAIL_URL;
    else process.env.NEXT_PUBLIC_WEBMAIL_URL = previous;
  }
}

function testDkimNormalization() {
  const records = businessEmail.normalizeDkim({
    dkim_record: [
      { name: "selector1._domainkey.example.com", record_type: "CNAME", value: "selector1.dkim.provider.test." },
      { name: "selector2._domainkey.example.com", record_type: "CNAME", value: "selector2.dkim.provider.test." }
    ],
    txt_record: {
      name: "dkim._domainkey.example.com",
      record_type: "TXT",
      value: "v=DKIM1; k=rsa; p=public-key-material"
    },
    private_key: "must-not-be-copied"
  }, "example.com");
  assert.equal(records.length, 3, "all DKIM CNAMEs and the separate DKIM TXT record must be retained");
  assert.deepEqual(records.map(item => item.type).sort(), ["CNAME", "CNAME", "TXT"]);
  assert.ok(records.some(item => item.host === "dkim._domainkey" && item.type === "TXT"));
  assert.ok(!JSON.stringify(records).includes("must-not-be-copied"));
  assert.equal(businessEmail.validDateOrNull("not-a-date"), null);
  assert.ok(businessEmail.validDateOrNull("2027-01-01T00:00:00Z") instanceof Date);
}

async function testOpenproviderQueueIsIdempotent() {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql: String(sql), values });
      if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) {
        return {
          rowCount: 1,
          rows: [{
            id: "order-business-email-test",
            provider: "openprovider",
            status: "paid",
            metadata: {
              checkout: {
                supplierInput: { domain: "example.com", quantity: 2 },
                supplierCurrency: "USD"
              }
            }
          }]
        };
      }
      if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) {
        return { rowCount: 1, rows: [{ id: "job-business-email-test" }] };
      }
      return { rowCount: 1, rows: [] };
    }
  };
  assert.equal(await enqueuePaidOrder(client, "order-business-email-test"), true);
  const insert = statements.find(item => item.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1], "openprovider");
  assert.ok(insert.sql.includes("ON CONFLICT (order_id) DO NOTHING"));
}

async function testNameSiloDnsHelpers() {
  const previousFetch = global.fetch;
  const previousKey = process.env.NAMESILO_API_KEY;
  process.env.NAMESILO_API_KEY = "test-namesilo-key";
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: new URL(String(url)), options });
    return new Response(JSON.stringify({
      reply: { code: 300, detail: "success", resource_record: [] }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    await namesilo.listDnsRecords("example.com");
    await namesilo.addDnsRecord({
      domain: "example.com", type: "MX", host: "@",
      value: "mail.op-email.eu", priority: 10, ttl: 3600
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url.pathname, "/api/dnsListRecords");
    assert.equal(calls[1].url.pathname, "/api/dnsAddRecord");
    assert.equal(calls[1].url.searchParams.get("rrtype"), "MX");
    assert.equal(calls[1].url.searchParams.get("rrhost"), "@");
    assert.equal(calls[1].url.searchParams.get("rrvalue"), "mail.op-email.eu");
    assert.equal(calls[1].url.searchParams.get("rrdistance"), "10");
    assert.equal(calls[1].url.searchParams.get("rrttl"), "3600");
    assert.equal(calls[0].url.searchParams.get("key"), "test-namesilo-key");
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.NAMESILO_API_KEY;
    else process.env.NAMESILO_API_KEY = previousKey;
  }
}

function testPersistedIntegrationGuards() {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const fulfilment = read("lib/fulfilment.js");
  const business = read("lib/business-email.js");
  const checkout = read("api-handlers/orders/create.js");
  const migration = read("db/migrations/025_business_email.sql");
  const readiness = read("lib/launch-readiness.js");
  const domainIndexMigration = read("db/migrations/033_business_email_domain_order_index.sql");
  const routes = read("api/index.js");
  const customerPage = read("business-email.js");
  const customerHtml = read("business-email.html");
  const openproviderProbe = read("api-handlers/admin/openprovider-probe.js");
  const manualQueue = read("api-handlers/admin/business-email-queue.js");
  const domainTools = read("lib/business-email-domain.js");
  const externalDomainMigration = read("db/migrations/035_business_email_external_domains.sql");

  const handoff = fulfilment.indexOf('if (job.provider === "openprovider" && job.product_type === "business_email")');
  const genericState = fulfilment.indexOf("let supplierData = result.supplierData;", handoff);
  assert.ok(handoff >= 0 && genericState > handoff, "Business Email must bypass the generic supplier-state mapper after persisting its own DNS state");
  assert.ok(fulfilment.includes('!row.verified_at || !["squad", "nowpayments", "wallet"].includes(String(row.payment_provider || "").toLowerCase())'));
  assert.ok(checkout.includes('if (productType === "business_email")') &&
    checkout.includes("if (!businessEmail.manualCheckoutConfigured())") &&
    checkout.includes('selectedProvider = "openprovider"') &&
    checkout.includes("businessEmailManualFallback") &&
    checkout.includes('persistCheckoutSelection(client, { userId: user.id, orderId, quote })') &&
    checkout.includes("'paid', 'wallet', NOW()"));
  assert.ok(customerHtml.includes('id="vf-mail-domain-type"') &&
    customerHtml.includes('id="vf-mail-issue-verification"') &&
    customerHtml.includes('id="vf-mail-authorize-dns"') &&
    customerPage.includes('domainVerificationToken: domainTypeSelect.value === "external"'),
    "customers must be able to verify an existing domain and explicitly opt into NameSilo DNS automation.");
  assert.ok(customerPage.includes('paymentMethod: "wallet"') &&
    customerPage.includes("data.walletPaid === true") &&
    !customerPage.includes("Fulfilled manually by VerifyFlow") &&
    customerPage.includes("Automatic Openprovider setup first"),
    "Business Email must use the real wallet checkout response and explain automatic-first fulfilment to customers");
  const adminFulfilment = read("api-handlers/admin/fulfilment.js");
  assert.ok(routes.includes('"admin/business-email-queue"') &&
    read("admin.html").includes('id="business-email-queue-panel"') &&
    read("admin-business-email.js").includes('"/api/admin/business-email-queue"') &&
    read("admin-business-email.js").includes('document.getElementById("refresh")?.addEventListener("click", loadQueue)') &&
    read("admin-business-email.js").includes('action: "complete_business_email_manual"') &&
    adminFulfilment.includes('if (String(body.action || "") === "complete_business_email_manual")') &&
    adminFulfilment.includes('["completed", "submitting"].includes(row.fulfilment_status)') &&
    adminFulfilment.includes('["active", "provisioning", "dns_pending"].includes(row.subscription_status)') &&
    adminFulfilment.includes("The owner confirmed that all Business Email mailboxes and domain mail DNS were configured and tested."),
    "Paid fallback orders must be visible and securely markable as complete only after the owner confirms mailbox and DNS tests.");
  const inventoryPreflightIndex = business.indexOf("const inventory = await openprovider.listDomains({ limit: 1000, maxPages: 100 });");
  const seatPurchaseIndex = business.indexOf("openprovider.createMailboxSeats(");
  const domainCreateIndex = business.indexOf("openprovider.addDomain({ domain: parts");
  assert.ok(inventoryPreflightIndex >= 0 && seatPurchaseIndex > inventoryPreflightIndex &&
    domainCreateIndex > seatPurchaseIndex &&
    business.includes("No mailbox seats were purchased."),
    "Openprovider inventory permission must be checked before buying mailbox seats; domain creation stays after the seat purchase.");
  assert.ok(business.includes('["autodiscover", "autoconfig"]'));
  assert.ok(business.includes("mail.op-email.eu"));
  assert.ok(business.includes('process.env.VERIFYFLOW_BUSINESS_EMAIL_ENABLED === "true"'));
  assert.ok(!fulfilment.includes('env.VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED === "true"'));
  assert.ok(checkout.includes('selectedProvider = "openprovider"') &&
    checkout.includes("businessEmailManualFallback"),
    "Business Email must attempt Openprovider first while allowing secure paid manual fallback when auto provisioning is unavailable.");
  assert.ok(fulfilment.includes('env.VERIFYFLOW_BUSINESS_EMAIL_ENABLED === "true"'));
  const businessFulfilmentGate = business.slice(
    business.indexOf("function fulfilmentConfigured()"),
    business.indexOf("function registeredDomainParts")
  );
  assert.ok(!fulfilment.includes("env.NAMESILO_API_KEY") && !businessFulfilmentGate.includes("namesilo.configured()"),
    "NameSilo DNS credentials must not block the initial Openprovider mailbox provisioning attempt.");
  assert.ok(business.includes("dnsAutomationConfigured") && openproviderProbe.includes("nameSiloDnsAutomationConfigured") &&
    manualQueue.includes("dnsRecords:") &&
    manualQueue.includes("businessEmail.dnsAutomationConfigured()") &&
    read("admin-business-email.js").includes("DNS records to verify or add at NameSilo") &&
    read("admin-business-email.js").includes("Automatic Openprovider setup is still in progress."),
    "When DNS automation is unavailable, the owner must receive the exact DNS records needed for manual fallback and cannot complete an in-flight order.");
  assert.ok(fulfilment.includes('mail.verifyflow.us.ci'));
  assert.ok(business.includes("OPENPROVIDER_SEAT_ORDER_RESPONSE_UNCLEAR") &&
    business.includes("normalizeSeatOrderResponse") &&
    business.includes("seatOrderInfo.id"),
    "Create mailbox seats must accept explicit success=true even if Openprovider omits an order ID.");
  assert.ok(fulfilment.includes("env.BUSINESS_EMAIL_ENCRYPTION_KEY"), "Openprovider fulfilment must use the dedicated mailbox encryption key");
  assert.ok(!fulfilment.includes("env.SUPABASE_JWT_SECRET"), "Openprovider fulfilment must not depend on the Supabase JWT signing secret");
  assert.ok(migration.includes("vf_business_email_domain_address_uq"));
  assert.ok(domainIndexMigration.includes("CREATE INDEX IF NOT EXISTS vf_business_email_subscriptions_domain_order_idx"));
  assert.ok(domainIndexMigration.includes("ON public.vf_business_email_subscriptions (domain_order_id)"));
  assert.ok(readiness.includes('"033_business_email_domain_order_index"'));
  assert.match(migration, /ALTER TABLE public\.vf_business_email_subscriptions ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /ALTER TABLE public\.vf_business_email_mailboxes ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.vf_business_email_subscriptions FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.vf_business_email_mailboxes FROM PUBLIC, anon, authenticated/);
  assert.ok(routes.includes('"business-email/overview"') && routes.includes('"business-email/password"') &&
    routes.includes('"business-email/domain-verification"'));
  assert.ok(domainTools.includes("createVerificationChallenge") && domainTools.includes("verifyDomainDns") &&
    domainTools.includes("timingSafeEqual"), "external domain ownership proof must be signed, time-limited and checked against live DNS TXT.");
  assert.ok(externalDomainMigration.includes("ALTER COLUMN domain_order_id DROP NOT NULL"),
    "external domain subscriptions must not require a VerifyFlow domain-registration order.");
  assert.ok(business.includes("authorizeNameSiloDns") && business.includes("requestedDnsMode") &&
    business.includes("businessEmailDomain.buildDnsRecords"),
    "NameSilo DNS automation must require explicit customer permission and publish customer-facing fallback records.");
  assert.ok(routes.includes('"admin/business-email-queue"') &&
    manualQueue.includes("businessEmail.decryptPassword") &&
    manualQueue.includes("p.status='paid'") &&
    manualQueue.includes("p.verified_at IS NOT NULL"),
    "only authenticated admins may retrieve decrypted mailbox credentials for verified paid manual orders");
  assert.ok(business.includes('row.status === "pending" && row.order_status === "paid" ? "manual_pending" : row.status') &&
    customerPage.includes("Payment received — setup queued with VerifyFlow"),
    "customers must see a clear paid/manual-fulfilment status while mailbox setup is pending");
  assert.ok(customerPage.includes("data-reveal-mailbox") &&
    customerPage.includes('"/api/business-email/password"'),
    "customers must be able to securely retrieve their mailbox credentials from their account page");
  const openproviderClient = read("lib/openprovider.js");
  assert.ok(openproviderClient.includes("Number(error?.providerCode) === 99") &&
    openproviderClient.includes("return { results: [], total: 0 }"),
    "Openprovider's documented no-data code must be treated as an empty Mailcow domain inventory, not a fatal permission failure.");
  assert.ok(openproviderProbe.includes("probeBrandedWebmail") &&
    openproviderProbe.includes("webmailHttpsReachable") &&
    openproviderProbe.includes("readyForCustomerMailboxTest") &&
    openproviderProbe.includes("mailboxProvisioningTested: false") &&
    openproviderProbe.includes("sendReceiveTested: false") &&
    openproviderProbe.includes("inventoryResponseShape") &&
    openproviderProbe.includes("openprovider.listDomains({ limit: 1, maxPages: 1 })") &&
    openproviderProbe.includes("emptyInventory") &&
    openproviderProbe.includes("readyForCustomerCheckout: businessEmail.manualCheckoutConfigured()") &&
    openproviderProbe.includes("automaticProvisioningAttemptEnabled") &&
    openproviderProbe.includes("manualFulfilmentFallbackAvailable") &&
    openproviderProbe.includes("providerHttpStatus") &&
    openproviderProbe.includes("providerMessage") &&
    openproviderProbe.includes("providerResponseKeys") &&
    openproviderProbe.includes("providerResponseDataType") &&
    openproviderProbe.includes("statisticsReadable") &&
    openproviderProbe.includes("apiBasePath"),
    "The admin Openprovider probe must use the shared inventory parser, show automatic-first readiness and manual fallback, and never claim untested mail delivery.");
}

async function main() {
  await testVerifiedPaymentGate();
  testFulfilmentGate();
  testBusinessEmailCheckoutGate();
  testBrandedWebmailUrl();
  testDkimNormalization();
  await testOpenproviderQueueIsIdempotent();
  testOpenproviderSeatOrderResponses();
  await testOpenproviderApiErrorDiagnostics();
  testOpenproviderInventoryShapeDiagnostics();
  await testOpenproviderEmptyMailcowInventory();
  await testOpenproviderNonEmptyInventoryErrorsStillBlock();
  await testNameSiloDnsHelpers();
  testPersistedIntegrationGuards();
  console.log("Business Email integration safety tests passed (external payment gate, provider routing, idempotent queue, DKIM, DNS, and duplicate mailbox protection).");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
