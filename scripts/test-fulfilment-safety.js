"use strict";
const assert = require("node:assert/strict");
const { fulfilmentEnabledForOrder, enqueuePaidOrder } = require("../lib/fulfilment");
const liveApproved = {
  SQUAD_ENVIRONMENT:"LIVE", VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
  GRIZZLYSMS_FULFILMENT_ENABLED:"true", GRIZZLYSMS_AUTOBUY_CONFIRMED:"true",
  FIVESIM_FULFILMENT_ENABLED:"true", FIVESIM_AUTOBUY_CONFIRMED:"true",
  BITCALL_FULFILMENT_ENABLED:"true", BITCALL_AUTOBUY_CONFIRMED:"true",
  JUSTANOTHERPANEL_FULFILMENT_ENABLED:"true", JUSTANOTHERPANEL_AUTOBUY_CONFIRMED:"true"
};
assert.equal(fulfilmentEnabledForOrder("grizzlysms",{},liveApproved),true);
assert.equal(fulfilmentEnabledForOrder("fivesim",{},liveApproved),true);
assert.equal(fulfilmentEnabledForOrder("bitcall",{},liveApproved,"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("bitcall",{},liveApproved,"hlr_lookup"),true);
assert.equal(fulfilmentEnabledForOrder("bitcall",{},liveApproved,"esim"),false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{},liveApproved),true);
for(const retired of ["voidmob","herosms","peakerr"]) assert.equal(fulfilmentEnabledForOrder(retired,{},liveApproved),false);
assert.equal(fulfilmentEnabledForOrder("grizzlysms",{}, {...liveApproved,SQUAD_ENVIRONMENT:"SANDBOX"}),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...liveApproved,FIVESIM_AUTOBUY_CONFIRMED:"false"}),false);
assert.equal(fulfilmentEnabledForOrder("grizzlysms",{}, {...liveApproved,GRIZZLYSMS_AUTOBUY_CONFIRMED:"false"}),false);
assert.equal(fulfilmentEnabledForOrder("grizzlysms",{sandboxTest:true},liveApproved),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{noFulfilment:true},liveApproved),false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{}, {...liveApproved,JUSTANOTHERPANEL_FULFILMENT_ENABLED:"false"}),false);
const cloudzyApproved={...liveApproved,CLOUDZY_FULFILMENT_ENABLED:"true",CLOUDZY_AUTOBUY_CONFIRMED:"true",CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"true",CRON_SECRET:"cron-secret"};
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzyApproved,"rdp_server"),true);
assert.equal(fulfilmentEnabledForOrder("cloudzy",{}, {...cloudzyApproved,CRON_SECRET:""},"rdp_server"),false);
assert.equal(fulfilmentEnabledForOrder("cloudzy",{}, {...cloudzyApproved,CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"false"},"rdp_server"),false);
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzyApproved,"sms_otp"),false);
async function testFiveSimPaidOrderIsQueued() {
  const statements=[];
  const client={async query(sql,values=[]){
    statements.push({sql:String(sql),values});
    if(String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders")) return {rowCount:1,rows:[{id:"order-fivesim-test",provider:"fivesim",status:"paid",metadata:{checkout:{supplierInput:{service:"telegram"},supplierPriceCents:40,supplierCurrency:"USD"}}}]};
    if(String(sql).includes("INSERT INTO vf_fulfilment_jobs")) return {rowCount:1,rows:[{id:"job-fivesim-test"}]};
    return {rowCount:1,rows:[]};
  }};
  const queued=await enqueuePaidOrder(client,"order-fivesim-test");
  assert.equal(queued,true);
  const insert=statements.find(entry=>entry.sql.includes("INSERT INTO vf_fulfilment_jobs"));
  assert.ok(insert);
  assert.equal(insert.values[1],"fivesim");
}
testFiveSimPaidOrderIsQueued().then(()=>console.log("Fulfilment safety tests passed (retired providers blocked, GrizzlySMS/5SIM gates, and paid 5SIM queueing).")).catch(error=>{console.error(error);process.exitCode=1;});
