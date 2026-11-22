"use strict";
const assert = require("node:assert/strict");
const { fulfilmentEnabledForOrder, enqueuePaidOrder } = require("../lib/fulfilment");
const liveApproved = {
  SQUAD_ENVIRONMENT: "LIVE", VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  BITCALL_KEY_ID: "bitcall-key", BITCALL_API_SECRET: "bitcall-secret",
  BITCALL_FULFILMENT_ENABLED: "true", BITCALL_AUTOBUY_CONFIRMED: "true",
  JUSTANOTHERPANEL_FULFILMENT_ENABLED: "true", JUSTANOTHERPANEL_AUTOBUY_CONFIRMED: "true"
};
for (const type of ["sms_otp", "esim", "hlr_lookup"]) assert.equal(fulfilmentEnabledForOrder("bitcall", {}, liveApproved, type), true);
assert.equal(fulfilmentEnabledForOrder("bitcall", {}, {...liveApproved, BITCALL_AUTOBUY_CONFIRMED:"false"}, "sms_otp"), false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel", {}, liveApproved), true);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel", {}, {...liveApproved, JUSTANOTHERPANEL_FULFILMENT_ENABLED:"false"}), false);
const cloudzyApproved = {...liveApproved, CLOUDZY_FULFILMENT_ENABLED:"true", CLOUDZY_AUTOBUY_CONFIRMED:"true", CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"true", CRON_SECRET:"cron-secret"};
assert.equal(fulfilmentEnabledForOrder("cloudzy", {}, cloudzyApproved, "rdp_server"), true);
assert.equal(fulfilmentEnabledForOrder("cloudzy", {}, {...cloudzyApproved, CRON_SECRET:""}, "rdp_server"), false);
assert.equal(fulfilmentEnabledForOrder("cloudzy", {}, cloudzyApproved, "sms_otp"), false);
for (const retired of ["voidmob", "herosms", "peakerr", "grizzlysms", "fivesim"]) assert.equal(fulfilmentEnabledForOrder(retired, {}, liveApproved), false);
assert.equal(fulfilmentEnabledForOrder("bitcall", {sandboxTest:true}, liveApproved, "sms_otp"), false);
assert.equal(fulfilmentEnabledForOrder("bitcall", {}, {...liveApproved, SQUAD_ENVIRONMENT:"SANDBOX"}, "sms_otp"), false);
async function testBitcallPaidOrderIsQueued() {
  const statements = [];
  const client = { async query(sql, values = []) {
    statements.push({ sql: String(sql), values });
    if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) return { rowCount: 1, rows: [{ id:"order-bitcall-test", provider:"bitcall", status:"paid", metadata:{ checkout:{ supplierInput:{ serviceId:"POOL-US-whatsapp" }, supplierPriceCents:40, supplierCurrency:"USD" } } }] };
    if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return { rowCount: 1, rows: [{ id:"job-bitcall-test" }] };
    return { rowCount: 1, rows: [] };
  }};
  assert.equal(await enqueuePaidOrder(client, "order-bitcall-test"), true);
  const insert = statements.find(entry => entry.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1], "bitcall");
}
testBitcallPaidOrderIsQueued().then(() => console.log("Fulfilment safety tests passed (Bitcall/JAP/Cloudzy gates, retired suppliers blocked, Bitcall queueing).")).catch(error => { console.error(error); process.exitCode = 1; });
