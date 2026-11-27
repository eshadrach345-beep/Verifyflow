"use strict";
const assert=require("node:assert/strict");
const {fulfilmentEnabledForOrder,enqueuePaidOrder,canManuallyCompleteSmmOrder}=require("../lib/fulfilment");
const approved={
 SQUAD_ENVIRONMENT:"LIVE",VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
 FIVESIM_API_KEY:"fivesim-key",FIVESIM_FULFILMENT_ENABLED:"true",FIVESIM_AUTOBUY_CONFIRMED:"true",
 VOIDMOB_API_KEY:"voidmob-key",VOIDMOB_FULFILMENT_ENABLED:"true",VOIDMOB_AUTOBUY_CONFIRMED:"true",
 JUSTANOTHERPANEL_FULFILMENT_ENABLED:"true",JUSTANOTHERPANEL_AUTOBUY_CONFIRMED:"true"
};
assert.equal(fulfilmentEnabledForOrder("fivesim",{},approved,"sms_otp"),true);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...approved,FIVESIM_AUTOBUY_CONFIRMED:"false"},"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("voidmob",{},approved,"long_term_number"),true);
assert.equal(fulfilmentEnabledForOrder("voidmob",{},approved,"dedicated_number"),true);
assert.equal(fulfilmentEnabledForOrder("voidmob",{}, {...approved,VOIDMOB_FULFILMENT_ENABLED:"false"},"long_term_number"),false);
assert.equal(fulfilmentEnabledForOrder("bitcall",{},approved,"sms_otp"),false,"retired Bitcall must never perform supplier purchases");
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{},approved),true);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{}, {...approved,JUSTANOTHERPANEL_FULFILMENT_ENABLED:"false"}),false);
const cloudzy={...approved,CLOUDZY_FULFILMENT_ENABLED:"true",CLOUDZY_AUTOBUY_CONFIRMED:"true",CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"true",CRON_SECRET:"cron-secret"};
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzy,"rdp_server"),false,"Cloudzy is disabled unless explicitly approved");
const cloudzyApproved={...cloudzy,VERIFYFLOW_CLOUDZY_ENABLED:"true"};
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzyApproved,"rdp_server"),true);
assert.equal(fulfilmentEnabledForOrder("cloudzy",{}, {...cloudzyApproved,CRON_SECRET:""},"rdp_server"),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{sandboxTest:true},approved,"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...approved,SQUAD_ENVIRONMENT:"SANDBOX"},"sms_otp"),false);
const safeSmmFallback={
 provider:"justanotherpanel",productType:"smm_service",fulfilmentStatus:"unknown",
 orderStatus:"processing",paymentStatus:"paid",supplierNotCreatedConfirmed:true
};
assert.equal(canManuallyCompleteSmmOrder(safeSmmFallback),true,"a paid, unknown JAP SMM order can use fallback only after explicit supplier reconciliation");
assert.equal(canManuallyCompleteSmmOrder({...safeSmmFallback,supplierNotCreatedConfirmed:false}),false,"never allow fallback without supplier dashboard confirmation");
assert.equal(canManuallyCompleteSmmOrder({...safeSmmFallback,paymentStatus:"pending"}),false,"never complete an unpaid SMM order");
assert.equal(canManuallyCompleteSmmOrder({...safeSmmFallback,fulfilmentStatus:"pending"}),false,"normal pending supplier jobs must use automatic fulfilment");
assert.equal(canManuallyCompleteSmmOrder({...safeSmmFallback,provider:"voidmob"}),false,"manual SMM fallback is restricted to JAP");
assert.equal(canManuallyCompleteSmmOrder({...safeSmmFallback,productType:"sms_otp"}),false,"manual SMM fallback cannot complete other products");

async function testRetiredBitcallOrderIsNotQueued(){
 const statements=[];
 const client={async query(sql,values=[]){
  statements.push({sql:String(sql),values});
  if(String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders"))return{rowCount:1,rows:[{id:"order-bitcall-legacy",provider:"bitcall",status:"paid",metadata:{checkout:{supplierInput:{serviceId:"legacy"},supplierPriceCents:40,supplierCurrency:"USD"}}}]};
  return{rowCount:1,rows:[]};
 }};
 assert.equal(await enqueuePaidOrder(client,"order-bitcall-legacy"),false,"retired supplier orders are not queued for purchase");
 assert.equal(statements.some(x=>x.sql.includes("INSERT INTO vf_fulfilment_jobs")),false);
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
testRetiredBitcallOrderIsNotQueued().then(testFiveSimPaidOrderIsQueued).then(testVoidMobPaidOrderIsQueued)
 .then(()=>console.log("Fulfilment safety tests passed (FiveSIM OTP, VoidMob rentals/dedicated numbers, retired Bitcall orders blocked and reserved for manual review, Cloudzy and SMM gates)."))
 .catch(error=>{console.error(error);process.exitCode=1;});
