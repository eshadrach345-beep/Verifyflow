"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { fulfilmentEnabledForOrder, enqueuePaidOrder } = require("../lib/fulfilment");
const businessEmail = require("../lib/business-email");
const dynadot = require("../lib/dynadot");

const liveEnv = {
  SQUAD_ENVIRONMENT: "LIVE",
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  OPENPROVIDER_API_URL: "https://api.openprovider.eu/v1",
  OPENPROVIDER_USERNAME: "test-user",
  OPENPROVIDER_PASSWORD: "test-password",
  OPENPROVIDER_RESELLER_HANDLE: "TEST-HANDLE",
  OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "700",
  DYNADOT_API_KEY: "test-dynadot-key",
  DYNADOT_API_SECRET: "test-dynadot-secret",
  SUPABASE_JWT_SECRET: "test-supabase-jwt-secret-that-is-long-enough",
  NEXT_PUBLIC_WEBMAIL_URL: "https://mail.example.test"
};

async function testVerifiedPaymentGate() {
  for (const provider of ["squad", "nowpayments", "wallet"]) {
    assert.equal(businessEmail.isBusinessEmailPaymentVerified({
      payment_status: "paid", payment_provider: provider, verified_at: new Date(), order_status: "paid"
    }), true);
  }
  for (const row of [
    { payment_status: "paid", payment_provider: "squad", verified_at: null, order_status: "paid" },
    { payment_status: "pending", payment_provider: "squad", verified_at: new Date(), order_status: "awaiting_payment" },
    { payment_status: "paid", payment_provider: "squad", verified_at: new Date(), order_status: "refunded" }
  ]) assert.equal(businessEmail.isBusinessEmailPaymentVerified(row), false);
}

function testFulfilmentGate() {
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, liveEnv, "business_email"), true);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, liveEnv, "rdp_server"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", { sandboxTest: true }, liveEnv, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", { noFulfilment: true }, liveEnv, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "" }, "business_email"), false);
  assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...liveEnv, SQUAD_ENVIRONMENT: "SANDBOX" }, "business_email"), false);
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
  assert.equal(records.length, 3);
  assert.deepEqual(records.map(item => item.type).sort(), ["CNAME", "CNAME", "TXT"]);
  assert.ok(records.some(item => item.host === "dkim._domainkey" && item.type === "TXT"));
  assert.ok(!JSON.stringify(records).includes("must-not-be-copied"));
  assert.equal(businessEmail.validDateOrNull("not-a-date"), null);
  assert.ok(businessEmail.validDateOrNull("2027-01-01T00:00:00Z") instanceof Date);
}

async function testDynadotDnsSetupAppendsSafely() {
  const previousFetch = global.fetch;
  const previous = {
    DYNADOT_API_KEY: process.env.DYNADOT_API_KEY,
    DYNADOT_API_SECRET: process.env.DYNADOT_API_SECRET,
    DYNADOT_MODE: process.env.DYNADOT_MODE
  };
  Object.assign(process.env, {
    DYNADOT_API_KEY: "test-dynadot-key",
    DYNADOT_API_SECRET: "test-dynadot-secret",
    DYNADOT_MODE: "production"
  });
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: new URL(String(url)), options });
    const payload = calls.length === 1
      ? { code: 200, message: "success", data: { glue_info: { dns_main_list: [], dns_sub_list: [], glue_type: "dns" } } }
      : { code: 200, message: "success", data: {} };
    return new Response(JSON.stringify(payload), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  };
  try {
    const dkim = [
      { host: "selector1._domainkey", type: "CNAME", value: "selector1.dkim.provider.test" },
      { host: "dkim._domainkey", type: "TXT", value: "v=DKIM1; k=rsa; p=public-key-material" }
    ];
    assert.equal(await businessEmail.configureDynadotDns("example.com", dkim), true);
    assert.equal(calls.length, 2, "DNS configuration reads current settings once and appends missing records once");
    assert.equal(calls[0].url.origin, "https://api.dynadot.com");
    assert.equal(calls[0].url.pathname, "/restful/v2/domains/example.com/records");
    assert.equal(calls[0].options.method, "GET");
    assert.equal(calls[1].url.pathname, "/restful/v2/domains/example.com/records");
    assert.equal(calls[1].options.method, "POST");
    const body = JSON.parse(calls[1].options.body);
    assert.equal(body.add_dns_to_current_setting, true, "existing DNS records must be preserved");
    assert.equal(body.ttl, 3600);
    assert.deepEqual(body.dns_main_list.map(row => row.record_type).sort(), ["mx", "txt"]);
    assert.deepEqual(body.dns_sub_list.map(row => row.record_type).sort(), ["cname", "cname", "cname", "txt"]);
    assert.ok(body.dns_main_list.some(row => row.record_value1 === "mail.op-email.eu" && row.record_value2 === "10"));
    assert.ok(body.dns_main_list.some(row => row.record_value1 === "v=spf1 mx a -all"));
    assert.ok(body.dns_sub_list.some(row => row.sub_host === "autodiscover"));
    assert.ok(body.dns_sub_list.some(row => row.sub_host === "autoconfig"));
    assert.ok(body.dns_sub_list.some(row => row.sub_host === "selector1._domainkey"));
    assert.ok(calls[0].options.headers.Authorization === "Bearer test-dynadot-key");
    assert.ok(calls[1].options.headers["X-Signature"], "DNS write must use the authenticated Dynadot HMAC client");

    const externalNameserverCalls = [];
    global.fetch = async (url, options = {}) => {
      externalNameserverCalls.push({ url: new URL(String(url)), options });
      return new Response(JSON.stringify({
        code: 200, message: "success",
        data: { glue_info: { dns_main_list: [], dns_sub_list: [], glue_type: "name_servers" } }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    await assert.rejects(
      () => businessEmail.configureDynadotDns("example.com", []),
      error => error.code === "BUSINESS_EMAIL_DNS_NOT_DYNADOT"
    );
    assert.equal(externalNameserverCalls.length, 1,
      "a third-party nameserver domain must not receive a Dynadot DNS write");
  } finally {
    global.fetch = previousFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function testOpenproviderQueueIsIdempotent() {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql: String(sql), values });
      if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) {
        return { rowCount: 1, rows: [{
          id: "order-business-email-test", provider: "openprovider", status: "paid",
          metadata: { checkout: { supplierInput: { domain: "example.com", quantity: 2 }, supplierCurrency: "USD" } }
        }] };
      }
      if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return { rowCount: 1, rows: [{ id: "job-business-email-test" }] };
      return { rowCount: 1, rows: [] };
    }
  };
  assert.equal(await enqueuePaidOrder(client, "order-business-email-test"), true);
  const insert = statements.find(item => item.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1], "openprovider");
  assert.ok(insert.sql.includes("ON CONFLICT (order_id) DO NOTHING"));
}

function testPersistedIntegrationGuards() {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const fulfilment = read("lib/fulfilment.js");
  const business = read("lib/business-email.js");
  const checkout = read("api-handlers/orders/create.js");
  const migration = read("db/migrations/025_business_email.sql");
  const routes = read("api/index.js");

  const handoff = fulfilment.indexOf('if (job.provider === "openprovider" && job.product_type === "business_email")');
  const genericState = fulfilment.indexOf("let supplierData = result.supplierData;", handoff);
  assert.ok(handoff >= 0 && genericState > handoff);
  assert.ok(fulfilment.includes('!row.verified_at || !["squad", "nowpayments", "wallet"].includes(String(row.payment_provider || "").toLowerCase())'));
  assert.ok(checkout.includes('if (productType === "business_email")'));
  assert.ok(business.includes('["autodiscover", "autoconfig"]'));
  assert.ok(business.includes("mail.op-email.eu"));
  assert.ok(business.includes("OPENPROVIDER_SEAT_ORDER_RESPONSE_UNCLEAR"));
  assert.ok(business.includes("provider='dynadot'"));
  assert.ok(!business.includes("namesilo"));
  assert.ok(business.includes("configureDynadotDns"));
  assert.ok(migration.includes("vf_business_email_domain_address_uq"));
  assert.ok(routes.includes('"business-email/overview"') && routes.includes('"business-email/password"'));
}

async function main() {
  await testVerifiedPaymentGate();
  testFulfilmentGate();
  testDkimNormalization();
  await testDynadotDnsSetupAppendsSafely();
  await testOpenproviderQueueIsIdempotent();
  testPersistedIntegrationGuards();
  console.log("Business Email integration safety tests passed (wallet verification, Openprovider routing, Dynadot DNS, idempotent queue and separate mailbox protection).");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
