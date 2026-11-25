"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
const { openCatalogProductToken } = require("../lib/catalog-token");
function response() {
  return { statusCode: 0, headers: {}, setHeader(k,v) { this.headers[k]=v; }, end(body) { this.body=body; } };
}
async function main() {
  const oldFetch=global.fetch;
  const names=[
    "VERIFYFLOW_USD_NGN_RATE","PROXYCHEAP_API_KEY","PROXYCHEAP_API_SECRET",
    "PROXYCHEAP_FULFILMENT_ENABLED","PROXYCHEAP_AUTOBUY_CONFIRMED",
    "VERIFYFLOW_LIVE_ORDERS_ENABLED","VERIFYFLOW_CATALOG_TOKEN_SECRET"
  ];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  Object.assign(process.env,{
    VERIFYFLOW_USD_NGN_RATE:"1400",
    PROXYCHEAP_API_KEY:"proxycheap-test-key",
    PROXYCHEAP_API_SECRET:"proxycheap-test-secret",
    PROXYCHEAP_FULFILMENT_ENABLED:"true",
    PROXYCHEAP_AUTOBUY_CONFIRMED:"true",
    VERIFYFLOW_LIVE_ORDERS_ENABLED:"true",
    VERIFYFLOW_CATALOG_TOKEN_SECRET:"test-only-catalog-token-secret-32"
  });
  const calls=[];
  global.fetch=async(input,options={})=>{
    const url=new URL(String(input));
    calls.push({url,options});
    if(url.hostname==="api.proxy-cheap.com"&&url.pathname==="/v2/order"){
      assert.equal(options.method,"POST");
      assert.equal(options.headers["X-Api-Key"],"proxycheap-test-key");
      assert.equal(options.headers["X-Api-Secret"],"proxycheap-test-secret");
      return new Response(JSON.stringify({items:[{
        id:"rotating-mobile",name:"Private Supplier Name",
        plans:[{id:"basic",name:"Private Supplier Basic"}]
      }]}),{status:200});
    }
    if(url.hostname==="api.proxy-cheap.com"&&url.pathname==="/v2/order/rotating-mobile"){
      assert.deepEqual(JSON.parse(options.body),{planId:"basic"});
      return new Response(JSON.stringify({serviceId:"rotating-mobile"}),{status:200});
    }
    if(url.hostname==="api.proxy-cheap.com"&&url.pathname==="/v2/order/rotating-mobile/price"){
      assert.deepEqual(JSON.parse(options.body),{traffic:1,planId:"basic"});
      return new Response(JSON.stringify({finalPrice:2,currency:"USD"}),{status:200});
    }
    throw new Error("Unexpected supplier endpoint "+url.hostname+url.pathname);
  };
  try {
    const res=response();
    await handler({method:"GET",query:{country:"us"}},res);
    const body=JSON.parse(res.body);
    assert.equal(res.statusCode,200);
    assert.equal(body.ok,true);
    assert.equal(body.sections.sms.items.length,0);
    assert.equal(body.sections.rentals.items.length,0);
    assert.equal(body.sections.sms.message.includes("Telegram"),true);
    assert.match(body.sections.sms.message,/Not yet supported/);
    assert.equal(body.sections.proxies.items.length,1);
    const item=body.sections.proxies.items[0];
    assert.equal(item.name,"VerifyFlow Mobile Proxy · Package 1");
    assert.equal(item.priceCents,360,"the fixed 80% markup should be added to the $2 supplier price");
    assert.equal(item.available,true);
    assert.equal(item.orderingEnabled,true);
    const selection=openCatalogProductToken(item.id);
    assert.equal(selection.provider,"proxycheap");
    assert.equal(selection.productType,"mobile_proxy");
    assert.equal(selection.productId,"rotating-mobile");
    assert.equal(selection.planId,"basic");
    assert.equal(JSON.stringify(body).includes("Private Supplier Name"),false);
    assert.equal(JSON.stringify(body).includes("Private Supplier Basic"),false);
    assert.equal(JSON.stringify(body).toLowerCase().includes("proxycheap"),false,"supplier name must be hidden from the customer catalogue");
    assert.deepEqual(calls.map(call=>call.url.pathname),[
      "/v2/order","/v2/order/rotating-mobile","/v2/order/rotating-mobile/price"
    ]);
    console.log("Approved supplier catalogue tests passed (ProxyCheap mobile plans, fixed 80% markup, supplier masking and Telegram SMS unavailable).");
  } finally {
    global.fetch=oldFetch;
    for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
