"use strict";
const assert=require("node:assert/strict");
const handler=require("../api-handlers/catalog");
const {openCatalogProductToken}=require("../lib/catalog-token");
function response(){return{statusCode:0,headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};}
async function main(){
  const oldFetch=global.fetch;
  const names=[
    "BITCALL_KEY_ID","BITCALL_API_SECRET","FIVESIM_API_KEY","VOIDMOB_API_KEY",
    "VERIFYFLOW_EUR_USD_RATE","VERIFYFLOW_SMS_MARKUP_PERCENT","VERIFYFLOW_SMS_MIN_MARKUP_CENTS",
    "VERIFYFLOW_LIVE_ORDERS_ENABLED","BITCALL_FULFILMENT_ENABLED","BITCALL_AUTOBUY_CONFIRMED",
    "FIVESIM_FULFILMENT_ENABLED","FIVESIM_AUTOBUY_CONFIRMED","VOIDMOB_FULFILMENT_ENABLED",
    "VOIDMOB_AUTOBUY_CONFIRMED","PROXYCHEAP_API_KEY","PROXYCHEAP_API_SECRET","VERIFYFLOW_CATALOG_TOKEN_SECRET"
  ];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  Object.assign(process.env,{
    BITCALL_KEY_ID:"bitcall-test-key",BITCALL_API_SECRET:"bitcall-test-secret",
    FIVESIM_API_KEY:"fivesim-test-key",VOIDMOB_API_KEY:"voidmob-test-key",
    VERIFYFLOW_EUR_USD_RATE:"1.10",VERIFYFLOW_SMS_MARKUP_PERCENT:"50",
    VERIFYFLOW_SMS_MIN_MARKUP_CENTS:"5",VERIFYFLOW_CATALOG_TOKEN_SECRET:"test-only-catalog-token-secret-32",
    VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
    BITCALL_FULFILMENT_ENABLED:"false",BITCALL_AUTOBUY_CONFIRMED:"false",
    FIVESIM_FULFILMENT_ENABLED:"false",FIVESIM_AUTOBUY_CONFIRMED:"false",
    VOIDMOB_FULFILMENT_ENABLED:"false",VOIDMOB_AUTOBUY_CONFIRMED:"false",
    PROXYCHEAP_API_KEY:"proxycheap-test-key",PROXYCHEAP_API_SECRET:"proxycheap-test-secret"
  });
  global.fetch=async input=>{
    const url=new URL(String(input));
    if(url.hostname==="5sim.net"&&url.pathname==="/v1/guest/countries"){
      return new Response(JSON.stringify({
        usa:{iso:{us:1},prefix:{"+1":1},text_en:"United States"},
        canada:{iso:{ca:1},prefix:{"+1":1},text_en:"Canada"}
      }),{status:200});
    }
    if(url.hostname==="5sim.net"&&url.pathname==="/v1/guest/prices"){
      assert.equal(url.searchParams.get("country"),"usa");
      return new Response(JSON.stringify({usa:{
        whatsapp:{
          virtual1:{cost:0.25,count:7,rate:99.1},
          virtual2:{cost:0.20,count:5,rate:90.0}
        },
        telegram:{any:{cost:0.30,count:3,rate:88.0}}
      }}),{status:200});
    }
    if(url.hostname==="dashboard.voidmob.com"&&url.pathname==="/api/v1/services"){
      return new Response(JSON.stringify({success:true,data:{country:"us",services:[{
        id:"svc_telegram",name:"Telegram",quoted_price_cents:35,base_price_cents:40,
        price_ceiling_cents:45,available:true,ltr_3d_price_cents:1500,
        ltr_7d_price_cents:2500,ltr_14d_price_cents:0,ltr_30d_price_cents:7500
      }]}}),{status:200});
    }
    if(url.hostname==="dashboard.voidmob.com"&&url.pathname==="/api/v1/dedicated/countries"){
      return new Response(JSON.stringify({success:true,data:[
        {country:"us",name:"United States",quoted_price_cents:4000,base_price_cents:4500,in_stock:true},
        {country:"ca",name:"Canada",quoted_price_cents:4500,base_price_cents:5000,in_stock:true},
        {country:"gb",name:"United Kingdom",quoted_price_cents:5000,base_price_cents:5500,in_stock:false}
      ]}),{status:200});
    }
    if(url.hostname==="api.bitcall.io"&&url.pathname==="/v1/hlr/products"){
      return new Response(JSON.stringify({data:[
        {productCode:"hlr:V11",category:"hlr",price:{amount:1,currency:"EUR"}},
        {productCode:"mnp:V11",category:"mnp",price:{amount:0.5,currency:"EUR"}},
        {productCode:"nt:V11",category:"nt",price:{amount:0.25,currency:"EUR"}}
      ],meta:{hasNext:false}}),{status:200});
    }
    if(url.hostname==="api.proxy-cheap.com"&&url.pathname==="/v2/order"){
      return new Response(JSON.stringify({items:[{id:"rotating-mobile",name:"Rotating Mobile",plans:[{id:"basic",name:"Basic"}]}]}),{status:200});
    }
    if(url.hostname==="api.proxy-cheap.com"&&url.pathname==="/v2/order/rotating-mobile"){
      return new Response(JSON.stringify({serviceId:"rotating-mobile"}),{status:200});
    }
    if(url.hostname==="api.proxy-cheap.com"&&url.pathname==="/v2/order/rotating-mobile/price"){
      return new Response(JSON.stringify({finalPrice:2,currency:"USD"}),{status:200});
    }
    throw new Error("Unexpected supplier endpoint "+url.hostname+url.pathname);
  };
  try{
    const res=response();
    await handler({method:"GET",query:{country:"us"}},res);
    const body=JSON.parse(res.body);
    assert.equal(res.statusCode,200);
    assert.equal(body.ok,true);
    assert.equal(body.sections.sms.items.length,2,"equivalent FiveSIM operator pools should collapse into one row per service");
    assert.equal(body.sections.sms.items.every(item=>item.orderingEnabled===false),true,"FiveSIM fulfilment must remain disabled until explicitly approved");
    assert.equal(body.sections.sms.items.every(item=>!Object.prototype.hasOwnProperty.call(item,"poolLabel")&&!/virtual[0-9]/i.test(item.name)),true,
      "Supplier pool labels must not be exposed in the customer catalogue");
    const otp=openCatalogProductToken(body.sections.sms.items[0].id);
    assert.equal(otp.provider,"fivesim");
    assert.equal(otp.productType,"sms_otp");
    assert.equal(otp.productId,"whatsapp");
    assert.equal(otp.providerCountry,"usa");
    assert.equal(otp.operator,"virtual2","the cheapest in-stock WhatsApp pool should be retained inside the signed server token");
    assert.equal(body.sections.sms.items[0].priceCents,92,"the cheapest WhatsApp pool should be priced using the ₦1,000 minimum-profit rule");
    assert.equal(body.sections.esim.items.length,0);
    assert.match(body.sections.esim.message,/coming soon/i);
    assert.equal(body.sections.hlr.items.length,0,"HLR/MNP/NT must remain deferred from checkout");
    assert.match(body.sections.hlr.message,/coming soon/i);
    assert.equal(body.sections.webphone.items.length,0);
    assert.match(body.sections.webphone.message,/coming soon/i);
    assert.equal(body.sections.rentals.items.length,1);
    assert.equal(body.sections.rentals.items[0].orderingEnabled,false);
    const rental=openCatalogProductToken(body.sections.rentals.items[0].id);
    assert.equal(rental.provider,"voidmob");
    assert.equal(rental.productType,"long_term_number");
    assert.equal(rental.productId,"svc_telegram");
    assert.deepEqual(body.sections.rentals.items[0].durations.map(row=>row.days),[3,7,30]);
    assert.equal(body.sections.dedicated.items.length,3);
    assert.equal(body.sections.dedicated.items.find(row=>row.country==="gb").inStock,false);
    const dedicated=openCatalogProductToken(body.sections.dedicated.items[0].id);
    assert.equal(dedicated.provider,"voidmob");
    assert.equal(dedicated.productType,"dedicated_number");
    assert.equal(body.sections.proxies.items.length,1);
    assert.equal(body.sections.proxies.items[0].available,false);
    assert.equal(openCatalogProductToken(body.sections.proxies.items[0].id).provider,"proxycheap");
    assert.equal(openCatalogProductToken(body.sections.proxies.items[0].id).planId,"basic");
    assert.equal(body.countries[0].code,"us");
    assert.equal(body.summary.esim,0);
    assert.equal(JSON.stringify(body).includes("fivesim-test-key"),false);
    assert.equal(JSON.stringify(body).includes("voidmob-test-key"),false);
    console.log("VerifyFlow multi-supplier catalogue tests passed (deduplicated FiveSIM OTP, VoidMob rentals/dedicated numbers, eSIM Coming soon, Bitcall HLR and mobile proxies).");
  }finally{
    global.fetch=oldFetch;
    for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
