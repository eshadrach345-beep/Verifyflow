"use strict";
const assert=require("node:assert/strict");
const {fulfilmentEnabledForOrder,enqueuePaidOrder,isFiveSimUncertainError}=require("../lib/fulfilment");
const {normalizeProfile}=require("../lib/fivesim");
const {normalizeSmmBalance}=require("../lib/smm-service");
assert.deepEqual(normalizeProfile({balance:12.34,frozen_balance:2.34}),{
 balanceCents:1234,frozenBalanceCents:234,availableBalanceCents:1000,currency:"USD"
});
assert.deepEqual(normalizeProfile({data:{balance:"0.00"}}),{
 balanceCents:0,frozenBalanceCents:0,availableBalanceCents:0,currency:"USD"
});
assert.throws(()=>normalizeProfile({balance:"bad"}),error=>error.code==="FIVESIM_PROFILE_INVALID");
assert.deepEqual(normalizeSmmBalance({balance:"18.50",currency:"USD"}),{balance:18.5,currency:"USD"});
assert.deepEqual(normalizeSmmBalance({data:{balance:"25000",currency:"NGN"}}),{balance:25000,currency:"NGN"});
assert.throws(()=>normalizeSmmBalance({balance:"unknown",currency:"USD"}),error=>error.code==="SMM_BALANCE_RESPONSE_INVALID");
assert.equal(isFiveSimUncertainError({code:"FIVESIM_TIMEOUT"}),true);
assert.equal(isFiveSimUncertainError({code:"FIVESIM_NETWORK_ERROR"}),true);
assert.equal(isFiveSimUncertainError({code:"FIVESIM_NETWORK_ERROR_ENOTFOUND"}),true);
assert.equal(isFiveSimUncertainError({code:"FIVESIM_NETWORK_ERROR_TLS"}),true);
assert.equal(isFiveSimUncertainError({code:"FIVESIM_HTTP_401",status:401}),false);
assert.equal(isFiveSimUncertainError({code:"FIVESIM_HTTP_503",status:503}),true);
const fulfilmentSource=require("node:fs").readFileSync(require.resolve("../lib/fulfilment"),"utf8");
assert.match(fulfilmentSource,/SUPPLIER_INSUFFICIENT_BALANCE/);
assert.match(fulfilmentSource,/SUPPLIER_BALANCE_UNVERIFIED/);
assert.match(fulfilmentSource,/const required = rate \* quantity \/ 1000/);
assert.match(fulfilmentSource,/job\.provider === "proxycheap" && job\.product_type === "mobile_proxy"/);
assert.match(fulfilmentSource,/proxycheap\.getBalance\(\)/);
assert.match(fulfilmentSource,/availableBalance \* 100/);
const approved={
 SQUAD_ENVIRONMENT:"LIVE",VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
 FIVESIM_API_KEY:"fivesim-key",FIVESIM_FULFILMENT_ENABLED:"true",FIVESIM_AUTOBUY_CONFIRMED:"true",
 VOIDMOB_API_KEY:"voidmob-key",VOIDMOB_FULFILMENT_ENABLED:"true",VOIDMOB_AUTOBUY_CONFIRMED:"true",
 JUSTANOTHERPANEL_API_KEY:"jap-test-key",JUSTANOTHERPANEL_FULFILMENT_ENABLED:"true",JUSTANOTHERPANEL_AUTOBUY_CONFIRMED:"true",
 PROXYCHEAP_API_KEY:"proxycheap-key",PROXYCHEAP_API_SECRET:"proxycheap-secret",PROXYCHEAP_FULFILMENT_ENABLED:"true",PROXYCHEAP_AUTOBUY_CONFIRMED:"true"
};
assert.equal(fulfilmentEnabledForOrder("fivesim",{},approved,"sms_otp"),true);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...approved,FIVESIM_AUTOBUY_CONFIRMED:"false"},"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("voidmob",{},approved,"long_term_number"),true);
assert.equal(fulfilmentEnabledForOrder("voidmob",{},approved,"dedicated_number"),true);
assert.equal(fulfilmentEnabledForOrder("voidmob",{}, {...approved,VOIDMOB_FULFILMENT_ENABLED:"false"},"long_term_number"),false);
assert.equal(fulfilmentEnabledForOrder("bitcall",{},approved,"sms_otp"),false,"retired Bitcall must never perform supplier purchases");
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{},approved,"smm_service"),true);
assert.equal(fulfilmentEnabledForOrder("proxycheap",{},approved,"mobile_proxy"),true);
assert.equal(fulfilmentEnabledForOrder("proxycheap",{}, {...approved,PROXYCHEAP_AUTOBUY_CONFIRMED:"false"},"mobile_proxy"),false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{}, {...approved,JUSTANOTHERPANEL_FULFILMENT_ENABLED:"false"},"smm_service"),false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{}, {...approved,JUSTANOTHERPANEL_API_KEY:""},"smm_service"),false);
assert.equal(fulfilmentEnabledForOrder("justanotherpanel",{},approved,"sms_otp"),false);
const cloudzy={...approved,CLOUDZY_FULFILMENT_ENABLED:"true",CLOUDZY_AUTOBUY_CONFIRMED:"true",CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED:"true",CRON_SECRET:"cron-secret"};
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzy,"rdp_server"),false,"Cloudzy is disabled unless explicitly approved");
const cloudzyApproved={...cloudzy,VERIFYFLOW_CLOUDZY_ENABLED:"true"};
assert.equal(fulfilmentEnabledForOrder("cloudzy",{},cloudzyApproved,"rdp_server"),true);
assert.equal(fulfilmentEnabledForOrder("cloudzy",{}, {...cloudzyApproved,CRON_SECRET:""},"rdp_server"),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{sandboxTest:true},approved,"sms_otp"),false);
assert.equal(fulfilmentEnabledForOrder("fivesim",{}, {...approved,SQUAD_ENVIRONMENT:"SANDBOX"},"sms_otp"),false);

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
async function testJustAnotherPanelPaidOrderIsQueued(){
 const statements=[];
 const client={async query(sql,values=[]){
  statements.push({sql:String(sql),values});
  if(String(sql).includes("SELECT id, provider, status, metadata FROM vf_orders"))return{rowCount:1,rows:[{id:"order-jap-test",provider:"justanotherpanel",status:"paid",metadata:{checkout:{supplierInput:{serviceId:"1234",link:"https://example.com/post",quantity:1000},supplierPriceCents:250,supplierCurrency:"USD"}}}]};
  if(String(sql).includes("INSERT INTO vf_fulfilment_jobs"))return{rowCount:1,rows:[{id:"job-jap-test"}]};
  return{rowCount:1,rows:[]};
 }};
 assert.equal(await enqueuePaidOrder(client,"order-jap-test"),true);
 const insert=statements.find(x=>x.sql.includes("INSERT INTO vf_fulfilment_jobs"));
 assert.ok(insert);assert.equal(insert.values[1],"justanotherpanel");
}
testRetiredBitcallOrderIsNotQueued().then(testFiveSimPaidOrderIsQueued).then(testVoidMobPaidOrderIsQueued).then(testJustAnotherPanelPaidOrderIsQueued)
 .then(()=>console.log("Fulfilment safety tests passed (FiveSIM OTP, VoidMob, JAP SMM auto-fulfilment queue, retired Bitcall orders blocked, Cloudzy and SMM gates)."))
 .catch(error=>{console.error(error);process.exitCode=1;});
