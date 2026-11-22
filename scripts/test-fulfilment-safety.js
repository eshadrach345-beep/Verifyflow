"use strict";
const assert = require("node:assert/strict");
const { fulfilmentEnabledForOrder, enqueuePaidOrder } = require("../lib/fulfilment");

const liveApproved = {
  SQUAD_ENVIRONMENT: "LIVE",
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  VOIDMOB_FULFILMENT_ENABLED: "true",
  VOIDMOB_AUTOBUY_CONFIRMED: "true",
  HEROSMS_FULFILMENT_ENABLED: "true",
  HEROSMS_AUTOBUY_CONFIRMED: "true",
  GRIZZLYSMS_FULFILMENT_ENABLED: "true",
  GRIZZLYSMS_AUTOBUY_CONFIRMED: "true",
  FIVESIM_FULFILMENT_ENABLED: "true",
  FIVESIM_AUTOBUY_CONFIRMED: "true",
  BITCALL_FULFILMENT_ENABLED: "true",
  BITCALL_AUTOBUY_CONFIRMED: "true",
  PEAKERR_FULFILMENT_ENABLED: "true",
  PEAKERR_AUTOBUY_CONFIRMED: "true",
  JUSTANOTHERPANEL_FULFILMENT_ENABLED: "true",
  JUSTANOTHERPANEL_AUTOBUY_CONFIRMED: "true"
};

assert.equal(fulfilmentEnabledForOrder("voidmob", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("herosms", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("grizzlysms", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("fivesim", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("bitcall", {}, liveApproved, "sms_otp"), true);
assert.equal(fulfilmentEnabledForOrder("bitcall", {}, liveApproved, "hlr_lookup"), true);
assert.equal(fulfilmentEnabledForOrder("bitcall", {}, liveApproved, "esim"), false);
assert.equal(fulfilmentEnabledForOrder("bitcall", {}, { ...liveApproved, BITCALL_AUTOBUY_CONFIRMED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("peakerr", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("voidmob", {}, { ...liveApproved, SQUAD_ENVIRONMENT: "SANDBOX" }), false);
assert.equal(fulfilmentEnabledForOrder("herosms", {}, { ...liveApproved, SQUAD_ENVIRONMENT: "SANDBOX" }), false);
assert.equal(fulfilmentEnabledForOrder("grizzlysms", {}, { ...liveApproved, SQUAD_ENVIRONMENT: "SANDBOX" }), false);
assert.equal(fulfilmentEnabledForOrder("fivesim", {}, { ...liveApproved, SQUAD_ENVIRONMENT: "SANDBOX" }), false);
assert.equal(fulfilmentEnabledForOrder("fivesim", {}, { ...liveApproved, FIVESIM_AUTOBUY_CONFIRMED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("grizzlysms", {}, { ...liveApproved, GRIZZLYSMS_AUTOBUY_CONFIRMED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("grizzlysms", {}, { ...liveApproved, GRIZZLYSMS_FULFILMENT_ENABLED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("peakerr", {}, { ...liveApproved, SQUAD_ENVIRONMENT: "SANDBOX" }), false);
assert.equal(fulfilmentEnabledForOrder("voidmob", { sandboxTest: true }, liveApproved), false);
assert.equal(fulfilmentEnabledForOrder("herosms", { noFulfilment: true }, liveApproved), false);
assert.equal(fulfilmentEnabledForOrder("voidmob", {}, { ...liveApproved, VERIFYFLOW_LIVE_ORDERS_ENABLED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("herosms", {}, { ...liveApproved, HEROSMS_AUTOBUY_CONFIRMED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("voidmob", {}, { ...liveApproved, VOIDMOB_FULFILMENT_ENABLED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("peakerr", {}, { ...liveApproved, PEAKERR_AUTOBUY_CONFIRMED: "false" }), false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel", {}, { ...liveApproved, JUSTANOTHERPANEL_FULFILMENT_ENABLED: "false" }), false);

async function testFiveSimPaidOrderIsQueued() {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql: String(sql), values });
      if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) {
        return {
          rowCount: 1,
          rows: [{
            id: "order-fivesim-test",
            provider: "fivesim",
            status: "paid",
            metadata: { checkout: { supplierInput: { service: "telegram" }, supplierPriceCents: 40, supplierCurrency: "USD" } }
          }]
        };
      }
      if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return { rowCount: 1, rows: [{ id: "job-fivesim-test" }] };
      return { rowCount: 1, rows: [] };
    }
  };
  const queued = await enqueuePaidOrder(client, "order-fivesim-test");
  assert.equal(queued, true, "Paid 5SIM orders must be accepted by the fulfilment queue");
  const jobInsert = statements.find(entry => entry.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(jobInsert, "Paid 5SIM order must create a supplier fulfilment job");
  assert.equal(jobInsert.values[1], "fivesim", "5SIM job must retain the selected supplier");
}
testFiveSimPaidOrderIsQueued().then(() => {
  console.log("Fulfilment safety tests passed (sandbox hard stop, Bitcall OTP/HLR gates, and paid 5SIM queueing).");
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

