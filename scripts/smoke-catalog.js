"use strict";
const assert = require("node:assert/strict");
const handler = require("../api-handlers/catalog");
function response() {
  return { statusCode:0, headers:{}, setHeader(name,value){this.headers[name]=value;}, end(body){this.body=body;} };
}
async function main() {
  const originalFetch=global.fetch;
  const names=["BITCALL_KEY_ID","BITCALL_API_SECRET","GRIZZLYSMS_API_KEY","FIVESIM_API_KEY"];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  for(const name of names) delete process.env[name];
  let calls=0;
  global.fetch=async()=>{calls+=1;throw new Error("No supplier API should be called without credentials");};
  try {
    const res=response();
    await handler({method:"GET",query:{country:"us"}},res);
    const body=JSON.parse(res.body);
    assert.equal(res.statusCode,200);
    assert.equal(res.headers["Cache-Control"],"public, s-maxage=60, stale-while-revalidate=300");
    assert.equal(body.ok,true);
    assert.equal(body.country,"us");
    for(const category of ["sms","rentals","esim","hlr","proxies","dedicated"]) assert.equal(body.sections[category].items.length,0);
    assert.equal(body.summary.sms,0);
    assert.equal(body.summary.esim,0);
    assert.equal(body.summary.hlr,0);
    assert.equal(calls,0,"no supplier API call may occur without configured credentials");
    const wrongMethod=response();
    await handler({method:"POST",query:{country:"us"}},wrongMethod);
    assert.equal(wrongMethod.statusCode,405);
    const invalidCountry=response();
    await handler({method:"GET",query:{country:"USA"}},invalidCountry);
    assert.equal(invalidCountry.statusCode,400);
    console.log("Catalogue smoke tests passed (GrizzlySMS/5SIM fail-closed setup, empty service families, method and country validation).");
  } finally {
    global.fetch=originalFetch;
    for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
