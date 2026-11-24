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
const fivesimApproved = {...liveApproved, FIVESIM_API_KEY:"fivesim-key", FIVESIM_FULFILMENT_ENABLED:"true", FIVESIM_AUTOBUY_CONFIRMED:"true"};
assert.equal(fulfilmentEnabledForOrder("fivesim", {}, fivesimApproved, "sms_otp"), true);
assert.equal(fulfilmentEnabledForOrder("fivesim", {}, {...fivesimApproved, FIVESIM_AUTOBUY_CONFIRMED:"false"}, "sms_otp"), false);
const voidmobApproved = {...liveApproved, VOIDMOB_API_KEY:"voidmob-key", VOIDMOB_FULFILMENT_ENABLED:"true", VOIDMOB_AUTOBUY_CONFIRMED:"true"};
assert.equal(fulfilmentEnabledForOrder("voidmob", {}, voidmobApproved, "long_term_number"), true);
assert.equal(fulfilmentEnabledForOrder("voidmob", {}, voidmobApproved, "dedicated_number"), true);
assert.equal(fulfilmentEnabledForOrder("voidmob", {}, {...voidmobApproved, VOIDMOB_FULFILMENT_ENABLED:"false"}, "long_term_number"), false);
const proxycheapApproved = {...liveApproved, PROXYCHEAP_API_KEY:"proxy-key", PROXYCHEAP_API_SECRET:"proxy-secret", PROXYCHEAP_FULFILMENT_ENABLED:"true", PROXYCHEAP_AUTOBUY_CONFIRMED:"true"};
assert.equal(fulfilmentEnabledForOrder("proxycheap", {}, proxycheapApproved, "mobile_proxy"), true);
assert.equal(fulfilmentEnabledForOrder("proxycheap", {}, {...proxycheapApproved, PROXYCHEAP_AUTOBUY_CONFIRMED:"false"}, "mobile_proxy"), false);
assert.equal(fulfilmentEnabledForOrder("proxycheap", {}, {...proxycheapApproved, PROXYCHEAP_API_SECRET:""}, "mobile_proxy"), false);
const cloudzyApproved = {...liveApproved, CLOUDZY_FULFILMENT_ENABLED:"true", CLOUDZY_AUTOBUY_CONFIRMED:"true", CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"true", CRON_SECRET:"cron-secret"};
assert.equal(fulfilmentEnabledForOrder("cloudzy", {}, cloudzyApproved, "rdp_server"), true);
assert.equal(fulfilmentEnabledForOrder("cloudzy", {}, {...cloudzyApproved, CRON_SECRET:""}, "rdp_server"), false);
assert.equal(fulfilmentEnabledForOrder("cloudzy", {}, cloudzyApproved, "sms_otp"), false);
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
async function testFiveSimPaidOrderIsQueued() {
  const statements = [];
  const client = { async query(sql, values = []) {
    statements.push({ sql: String(sql), values });
    if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) return { rowCount: 1, rows: [{ id:"order-fivesim-test", provider:"fivesim", status:"paid", metadata:{ checkout:{ supplierInput:{ product:"whatsapp", country:"us", operator:"virtual1" }, supplierPriceCents:40, supplierCurrency:"USD" } } }] };
    if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return { rowCount: 1, rows: [{ id:"job-fivesim-test" }] };
    return { rowCount: 1, rows: [] };
  }};
  assert.equal(await enqueuePaidOrder(client, "order-fivesim-test"), true);
  const insert = statements.find(entry => entry.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1], "fivesim");
}
async function testVoidMobPaidOrderIsQueued() {
  const statements = [];
  const client = { async query(sql, values = []) {
    statements.push({ sql: String(sql), values });
    if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) return { rowCount: 1, rows: [{ id:"order-voidmob-test", provider:"voidmob", status:"paid", metadata:{ checkout:{ supplierInput:{ serviceId:"svc_telegram", duration:"7D", country:"us" }, supplierPriceCents:2500, supplierCurrency:"USD" } } }] };
    if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return { rowCount: 1, rows: [{ id:"job-voidmob-test" }] };
    return { rowCount: 1, rows: [] };
  }};
  assert.equal(await enqueuePaidOrder(client, "order-voidmob-test"), true);
  const insert = statements.find(entry => entry.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1], "voidmob");
}
async function testProxyCheapPaidOrderIsQueued() {
  const statements = [];
  const client = { async query(sql, values = []) {
    statements.push({ sql: String(sql), values });
    if (String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) return { rowCount: 1, rows: [{ id:"order-proxycheap-test", provider:"proxycheap", status:"paid", metadata:{ checkout:{ supplierInput:{ serviceId:"rotating-mobile", config:{traffic:1} }, supplierPriceCents:100, supplierCurrency:"USD" } } }] };
    if (String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return { rowCount: 1, rows: [{ id:"job-proxycheap-test" }] };
    return { rowCount: 1, rows: [] };
  }};
  assert.equal(await enqueuePaidOrder(client, "order-proxycheap-test"), true);
  const insert = statements.find(entry => entry.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1], "proxycheap");
}
testBitcallPaidOrderIsQueued().then(testFiveSimPaidOrderIsQueued).then(testVoidMobPaidOrderIsQueued).then(testProxyCheapPaidOrderIsQueued).then(() => console.log("Fulfilment safety tests passed (FiveSIM OTP, VoidMob rentals/dedicated numbers, legacy Bitcall and existing supplier gates).")).catch(error => { console.error(error); process.exitCode = 1; });
