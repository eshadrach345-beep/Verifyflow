"use strict";
const assert=require("node:assert/strict");
const {fulfilmentEnabledForOrder,enqueuePaidOrder}=require("../lib/fulfilment");
const approved={
 SQUAD_ENVIRONMENT:"LIVE",VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
 BITCALL_KEY_ID:"legacy-bitcall-key",BITCALL_API_SECRET:"legacy-bitcall-secret",
 BITCALL_FULFILMENT_ENABLED:"true",BITCALL_AUTOBUY_CONFIRMED:"true",
 FIVESIM_API_KEY:"fivesim-key",FIVESIM_FULFILMENT_ENABLED:"true",FIVESIM_AUTOBUY_CONFIRMED:"true",
 VOIDMOB_API_KEY:"voidmob-key",VOIDMOB_FULFILMENT_ENABLED:"true",VOIDMOB_AUTOBUY_CONFIRMED:"true",
 JUSTANOTHERPANEL_FULFILMENT_ENABLED:"true",JUSTANOTHERPANEL_AUTOBUY_CONFIRMED:"true"
};
assert.equal(fulfilmentEnabledForOrder("fivesim",{},approved,"sms_otp"),true);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...approved,FIVESIM_AUTOBUY_CONFIRMED:"false"},"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("voidmob",{},approved,"long_term_number"),true);
assert.equal(fulfilmentEnabledForOrder("voidmob",{},approved,"dedicated_number"),true);
assert.equal(fulfilmentEnabledForOrder("voidmob",{}, {...approved,VOIDMOB_FULFILMENT_ENABLED:"false"},"long_term_number"),false);
assert.equal(fulfilmentEnabledForOrder("bitcall",{},approved,"sms_otp"),true,"already-paid Bitcall OTP orders can finish");
assert.equal(fulfilmentEnabledForOrder("bitcall",{}, {...approved,BITCALL_AUTOBUY_CONFIRMED:"false"},"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{},approved),true);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{}, {...approved,JUSTANOTHERPANEL_FULFILMENT_ENABLED:"false"}),false);
const cloudzy={...approved,CLOUDZY_FULFILMENT_ENABLED:"true",CLOUDZY_AUTOBUY_CONFIRMED:"true",CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"true",CRON_SECRET:"cron-secret"};
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzy,"rdp_server"),true);
assert.equal(fulfilmentEnabledForOrder("cloudzy",{}, {...cloudzy,CRON_SECRET:""},"rdp_server"),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{sandboxTest:true},approved,"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...approved,SQUAD_ENVIRONMENT:"SANDBOX"},"sms_otp"),false);

async function testLegacyBitcallPaidOrderIsQueued(){
 const statements=[];
 const client={async query(sql,values=[]){
  statements.push({sql:String(sql),values});
  if(String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders"))return{rowCount:1,rows:[{id:"order-bitcall-legacy",provider:"bitcall",status:"paid",metadata:{checkout:{supplierInput:{serviceId:"POOL-US-whatsapp"},supplierPriceCents:40,supplierCurrency:"USD"}}}]};
  if(String(sql).includes("INSERT INTO vf_fulfilment_jobs"))return{rowCount:1,rows:[{id:"job-bitcall-legacy"}]};
  return{rowCount:1,rows:[]};
 }};
 assert.equal(await enqueuePaidOrder(client,"order-bitcall-legacy"),true);
 const insert=statements.find(x=>x.sql.includes("INSERT INTO vf_fulfilment_jobs"));
 assert.ok(insert);assert.equal(insert.values[1],"bitcall");
}
async function testFiveSimPaidOrderIsQueued(){
 const statements=[];
 const client={async query(sql,values=[]){
  statements.push({sql:String(sql),values});
  if(String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders"))return{rowCount:1,rows:[{id:"order-fivesim-test",provider:"fivesim",status:"paid",metadata:{checkout:{supplierInput:{country:"us",operator:"virtual1",product:"whatsapp"},supplierPriceCents:40,supplierCurrency:"USD"}}}]};
  if(String(sql).includes("INSERT INTO vf_fulfilment_jobs"))return{rowCount:1,rows:[{id:"job-fivesim-test"}]};
  return{rowCount:1,rows:[]};
 }};
 assert.equal(await enqueuePaidOrder(client,"order-fivesim-test"),true);
 const insert=statements.find(x=>x.sql.includes("INSERT INTO vf_fulfilment_jobs"));
 assert.ok(insert);assert.equal(insert.values[1],"fivesim");
}
async function testVoidMobPaidOrderIsQueued(){
 const statements=[];
 const client={async query(sql,values=[]){
  statements.push({sql:String(sql),values});
  if(String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders"))return{rowCount:1,rows:[{id:"order-voidmob-test",provider:"voidmob",status:"paid",metadata:{checkout:{supplierInput:{serviceId:"svc_telegram",duration:"7D",country:"us"},supplierPriceCents:2500,supplierCurrency:"USD"}}}]};
  if(String(sql).includes("INSERT INTO vf_fulfilment_jobs"))return{rowCount:1,rows:[{id:"job-voidmob-test"}]};
  return{rowCount:1,rows:[]};
 }};
 assert.equal(await enqueuePaidOrder(client,"order-voidmob-test"),true);
 const insert=statements.find(x=>x.sql.includes("INSERT INTO vf_fulfilment_jobs"));
 assert.ok(insert);assert.equal(insert.values[1],"voidmob");
}
testLegacyBitcallPaidOrderIsQueued().then(testFiveSimPaidOrderIsQueued).then(testVoidMobPaidOrderIsQueued)
 .then(()=>console.log("Fulfilment safety tests passed (FiveSIM OTP, VoidMob rentals/dedicated numbers, legacy Bitcall orders retained, Cloudzy and SMM gates)."))
 .catch(error=>{console.error(error);process.exitCode=1;});
