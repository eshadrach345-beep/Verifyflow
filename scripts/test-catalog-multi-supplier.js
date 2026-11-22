"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
const { openCatalogProductToken, sealCatalogProductToken } = require("../lib/catalog-token");
function response() {
  return { statusCode:0, headers:{}, setHeader(k,v){this.headers[k]=v;}, end(body){this.body=body;} };
}
async function main() {
  const oldFetch=global.fetch;
  const names=["GRIZZLYSMS_API_KEY","FIVESIM_API_KEY","BITCALL_KEY_ID","BITCALL_API_SECRET","VERIFYFLOW_SMS_MARKUP_PERCENT","VERIFYFLOW_SMS_MIN_MARKUP_CENTS","VERIFYFLOW_LIVE_ORDERS_ENABLED","GRIZZLYSMS_FULFILMENT_ENABLED","GRIZZLYSMS_AUTOBUY_CONFIRMED","FIVESIM_FULFILMENT_ENABLED","FIVESIM_AUTOBUY_CONFIRMED","VERIFYFLOW_CATALOG_TOKEN_SECRET"];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  Object.assign(process.env,{
    GRIZZLYSMS_API_KEY:"grizzly-test-key",FIVESIM_API_KEY:"fivesim-test-key",
    VERIFYFLOW_SMS_MARKUP_PERCENT:"50",VERIFYFLOW_SMS_MIN_MARKUP_CENTS:"5",
    VERIFYFLOW_CATALOG_TOKEN_SECRET:"test-only-catalog-token-secret-32",
    VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
    GRIZZLYSMS_FULFILMENT_ENABLED:"false",GRIZZLYSMS_AUTOBUY_CONFIRMED:"false",
    FIVESIM_FULFILMENT_ENABLED:"false",FIVESIM_AUTOBUY_CONFIRMED:"false"
  });
  global.fetch=async input=>{
    const url=new URL(String(input));
    if(url.hostname==="api.grizzlysms.com"){
      const action=url.searchParams.get("action");
      if(action==="getCountries")return new Response(JSON.stringify({countries:[{id:1,eng:"United States"}]}),{status:200});
      if(action==="getServicesList")return new Response(JSON.stringify({services:[{code:"wa",name:"WhatsApp"}]}),{status:200});
      if(action==="getPrices")return new Response(JSON.stringify({prices:{"1":{wa:{cost:0.2,count:9}}}}),{status:200});
      throw new Error("Unexpected GrizzlySMS action "+action);
    }
    if(url.hostname==="5sim.net"){
      if(url.pathname==="/v1/guest/countries")return new Response(JSON.stringify({usa:{iso:{US:"us"},text_en:"USA"}}),{status:200});
      if(url.pathname==="/v1/guest/products/usa/any")return new Response(JSON.stringify({WhatsApp:{Category:"activation",Qty:7,Price:0.25}}),{status:200});
      throw new Error("Unexpected 5SIM endpoint "+url.pathname);
    }
    throw new Error("Unexpected supplier host "+url.hostname);
  };
  try {
    sealCatalogProductToken({provider:"grizzlysms",productType:"sms_otp",productId:"wa",country:"us",productName:"WhatsApp"});
    sealCatalogProductToken({provider:"fivesim",productType:"sms_otp",productId:"WhatsApp",country:"us",productName:"WhatsApp"});
    const res=response();
    await handler({method:"GET",query:{country:"us"}},res);
    const body=JSON.parse(res.body);
    assert.equal(res.statusCode,200);
    assert.equal(body.ok,true);
    assert.equal(body.sections.sms.items.length,2);
    const providers=body.sections.sms.items.map(item=>openCatalogProductToken(item.id).provider).sort();
    assert.deepEqual(providers,["fivesim","grizzlysms"]);
    assert.ok(body.sections.sms.items.every(item=>item.orderingEnabled===false));
    assert.ok(body.sections.sms.items.every(item=>item.priceCents>0));
    assert.equal(body.countries.find(row=>row.code==="us")?.name,"United States");
    for(const item of body.sections.sms.items){
      const selection=openCatalogProductToken(item.id);
      assert.equal(selection.productType,"sms_otp");
      assert.equal(selection.country,"us");
    }
    assert.equal(JSON.stringify(body).includes("grizzly-test-key"),false);
    assert.equal(JSON.stringify(body).includes("fivesim-test-key"),false);
    console.log("GrizzlySMS + 5SIM catalogue tests passed (merged stock, encrypted provider routing, retail prices and fulfilment lock).");
  } finally {
    global.fetch=oldFetch;
    for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
