"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { fulfilmentEnabledForOrder, enqueuePaidOrder } = require("../lib/fulfilment");

const approved = {
  SQUAD_ENVIRONMENT: "LIVE",
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  PROXYCHEAP_API_KEY: "proxycheap-key",
  PROXYCHEAP_API_SECRET: "proxycheap-secret",
  PROXYCHEAP_FULFILMENT_ENABLED: "true",
  PROXYCHEAP_AUTOBUY_CONFIRMED: "true",
  JUSTANOTHERPANEL_FULFILMENT_ENABLED: "true",
  JUSTANOTHERPANEL_AUTOBUY_CONFIRMED: "true",
  OPENPROVIDER_API_URL: "https://api.openprovider.eu/v1",
  OPENPROVIDER_USERNAME: "test-user",
  OPENPROVIDER_PASSWORD: "test-password",
  OPENPROVIDER_RESELLER_HANDLE: "TEST-HANDLE",
  OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "700",
  DYNADOT_API_KEY: "dynadot-key",
  DYNADOT_API_SECRET: "dynadot-secret",
  SUPABASE_JWT_SECRET: "test-supabase-jwt-secret-that-is-long-enough",
  NEXT_PUBLIC_WEBMAIL_URL: "https://mail.example.test"
};

assert.equal(fulfilmentEnabledForOrder("proxycheap", {}, approved, "mobile_proxy"), true);
assert.equal(fulfilmentEnabledForOrder("proxycheap", {}, { ...approved, PROXYCHEAP_AUTOBUY_CONFIRMED: "false" }, "mobile_proxy"), false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel", {}, approved, "smm_service"), true);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel", {}, { ...approved, JUSTANOTHERPANEL_FULFILMENT_ENABLED: "false" }, "smm_service"), false);
assert.equal(fulfilmentEnabledForOrder("openprovider", {}, approved, "business_email"), true);
assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...approved, DYNADOT_API_SECRET: "" }, "business_email"), false);
assert.equal(fulfilmentEnabledForOrder("openprovider", {}, { ...approved, NAMESILO_API_KEY: "" }, "business_email"), true,
  "Openprovider Business Email must no longer depend on NameSilo");
assert.equal(fulfilmentEnabledForOrder("manual", {}, approved, "manual_service"), false,
  "manual hosting and SSL orders must not trigger supplier auto-buy");

for (const provider of ["cloudzy", "bitcall", "fivesim", "voidmob", "namesilo", "resellerspanel"]) {
  assert.equal(fulfilmentEnabledForOrder(provider, {}, approved, "sms_otp"), false,
    provider + " must be blocked from all new automated fulfilment");
}
assert.equal(fulfilmentEnabledForOrder("proxycheap", { sandboxTest: true }, approved, "mobile_proxy"), false);
assert.equal(fulfilmentEnabledForOrder("proxycheap", {}, { ...approved, SQUAD_ENVIRONMENT: "SANDBOX" }, "mobile_proxy"), false);

const adminFulfilment = fs.readFileSync("api-handlers/admin/fulfilment.js", "utf8");
assert.ok(adminFulfilment.includes('if (current.status === "unknown")') &&
  !adminFulfilment.includes("retry_unknown") &&
  !adminFulfilment.includes('current.provider === "voidmob"'),
  "Admin must never retry an order with an unknown supplier outcome, including historical VoidMob orders.");


async function attemptQueue(provider) {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql: String(sql), values });
      if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) {
        return {
          rowCount: 1,
          rows: [{
            id: "order-" + provider + "-test",
            provider,
            status: "paid",
            metadata: { checkout: { supplierInput: { serviceId: "test-service" }, supplierPriceCents: 100, supplierCurrency: "USD" } }
          }]
        };
      }
      if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) {
        return { rowCount: 1, rows: [{ id: "job-" + provider + "-test" }] };
      }
      return { rowCount: 1, rows: [] };
    }
  };
  const queued = await enqueuePaidOrder(client, "order-" + provider + "-test");
  return { queued, statements };
}

async function main() {
  for (const provider of ["cloudzy", "bitcall", "fivesim", "voidmob", "namesilo", "resellerspanel"]) {
    const result = await attemptQueue(provider);
    assert.equal(result.queued, false, provider + " historical orders must not enter new fulfilment queues");
    assert.equal(result.statements.some(row => row.sql.includes("INSERT INTO vf_fulfilment_jobs")), false);
  }
  for (const provider of ["proxycheap", "justanotherpanel", "openprovider"]) {
    const result = await attemptQueue(provider);
    assert.equal(result.queued, true, provider + " must remain eligible for its approved service category");
    assert.equal(result.statements.some(row => row.sql.includes("INSERT INTO vf_fulfilment_jobs")), true);
  }
  const manual = await attemptQueue("manual");
  assert.equal(manual.queued, true, "manual hosting/SSL should be queued for human fulfilment");
  console.log("Fulfilment safety tests passed (only Dynadot-controlled domain flows, Openprovider, JAP, ProxyCheap and manual orders are supported; legacy suppliers remain blocked).");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
