"use strict";

const {retailPriceCents}=require("./retail-pricing");
const BASE_URL="https://dashboard.voidmob.com/api/v1";
function fail(code,message,status){const error=new Error(message||"VoidMob request failed.");error.code=code;if(status)error.status=status;return error;}
function safeId(value,label){const s=String(value||"").trim();if(!/^[A-Za-z0-9_-]{1,128}$/.test(s))throw fail("VOIDMOB_"+String(label||"ID").toUpperCase()+"_INVALID","The selected VoidMob product is invalid.",400);return s;}
// Read-only calls get one quick retry when VoidMob is briefly slow or unreachable.
// Purchases (POST) are never retried here: an unclear purchase result is reconciled instead.
async function request(method,path,options={}){
  const verb=String(method||"GET").toUpperCase();
  const retries=verb==="GET"?(options.retries==null?1:Math.max(0,Number(options.retries)||0)):0;
  for(let attempt=0;;attempt++){
    try{return await requestOnce(verb,path,options);}
    catch(error){
      const transient=error.code==="VOIDMOB_TIMEOUT"||error.code==="VOIDMOB_NETWORK_ERROR"||Number(error.status||0)>=500||Number(error.status||0)===429;
      if(!transient||attempt>=retries)throw error;
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
}
async function requestOnce(method,path,options={}){
  const token=String(process.env.VOIDMOB_API_KEY||"").trim();if(!token)throw fail("VOIDMOB_API_KEY_MISSING","VoidMob API credentials are not configured.",503);
  const headers={Authorization:"Bearer "+token,Accept:"application/json"};if(options.body!==undefined)headers["Content-Type"]="application/json";if(options.idempotencyKey)headers["Idempotency-Key"]=String(options.idempotencyKey);
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),Number(options.timeoutMs)||18000);let response;
  try{response=await fetch(BASE_URL+path,{method:method||"GET",headers,...(options.body!==undefined?{body:JSON.stringify(options.body)}:{}),signal:controller.signal});}
  catch(error){throw fail(error?.name==="AbortError"?"VOIDMOB_TIMEOUT":"VOIDMOB_NETWORK_ERROR",error?.name==="AbortError"?"VoidMob did not respond before the request timed out.":"VoidMob could not be reached.");}
  finally{clearTimeout(timeout);}
  const raw=await response.text();let payload=null;try{payload=raw?JSON.parse(raw):null;}catch{payload=raw;}
  const errorObject=payload?.error;
  if(!response.ok||payload?.success===false){const providerCode=String(errorObject?.code||payload?.code||"");const message=String(errorObject?.message||payload?.message||(typeof errorObject==="string"?errorObject:""));throw fail(providerCode?"VOIDMOB_"+providerCode.toUpperCase():"VOIDMOB_HTTP_"+response.status,message||"VoidMob returned an unsuccessful response.",response.status);}
  return payload&&typeof payload==="object"&&Object.hasOwn(payload,"data")?payload.data:payload;
}
async function getServices(country="us",options={}){const code=String(country||"").trim().toLowerCase();if(!/^[a-z]{2}$/.test(code))throw fail("VOIDMOB_COUNTRY_INVALID","Choose a valid country.",400);const data=await request("GET","/services?country="+encodeURIComponent(code),options);return Array.isArray(data?.services)?data.services:Array.isArray(data)?data:[];}
async function getDedicatedCountries(options={}){const data=await request("GET","/dedicated/countries",options);return Array.isArray(data)?data:Array.isArray(data?.countries)?data.countries:[];}
function rentalPriceField(days){return({3:"ltr_3d_price_cents",7:"ltr_7d_price_cents",14:"ltr_14d_price_cents",30:"ltr_30d_price_cents"})[Number(days)]||"";}
async function quoteLongTermNumber(serviceId,durationDays){
  const id=safeId(serviceId,"SERVICE");const days=Number(durationDays);const field=rentalPriceField(days);if(!field)throw fail("VOIDMOB_DURATION_INVALID","Choose a 3, 7, 14 or 30 day rental.",400);
  const service=(await getServices("us",{timeoutMs:10000})).find(row=>String(row.id)===id);const cost=Number(service?.[field]||0);
  if(!service||service.available!==true||!Number.isSafeInteger(cost)||cost<=0)throw fail("VOIDMOB_RENTAL_UNAVAILABLE","That VoidMob rental duration is no longer available. Refresh the catalogue.",409);
  return{provider:"voidmob",productName:String(service.name||"SMS number rental")+" · "+days+" days",supplierPriceCents:cost,supplierCurrency:"USD",salePriceCents:retailPriceCents(cost),
    supplierInput:{serviceId:id,country:"us",duration:days+"D",maxPriceCents:cost,autoRenew:false},
    productSnapshot:{supplier:"voidmob",serviceId:id,serviceName:String(service.name||"SMS number"),country:"us",durationDays:days,supplierPriceCents:cost,delivery:"SMS",quotedAt:new Date().toISOString()}};
}
async function quoteDedicatedNumber(country){
  const code=String(country||"").trim().toLowerCase();if(!/^[a-z]{2}$/.test(code))throw fail("VOIDMOB_COUNTRY_INVALID","Choose a valid country.",400);
  const row=(await getDedicatedCountries({timeoutMs:10000})).find(item=>String(item.country||"").toLowerCase()===code);const cost=Number(row?.quoted_price_cents||0);
  if(!row||row.in_stock!==true||!Number.isSafeInteger(cost)||cost<=0)throw fail("VOIDMOB_DEDICATED_UNAVAILABLE","Dedicated SMS numbers are currently out of stock for that country.",409);
  const name=String(row.name||code.toUpperCase());
  return{provider:"voidmob",productName:name+" dedicated number",supplierPriceCents:cost,supplierCurrency:"USD",salePriceCents:retailPriceCents(cost),
    supplierInput:{country:code,maxPriceCents:cost,autoRenew:false},productSnapshot:{supplier:"voidmob",country:code,countryName:name,supplierPriceCents:cost,billingPeriod:"monthly",delivery:"SMS",quotedAt:new Date().toISOString()}};
}
async function createRental(input,idempotencyKey){
  const serviceId=safeId(input?.serviceId,"SERVICE");const country=String(input?.country||"us").toLowerCase();const duration=String(input?.duration||"");const cap=Number(input?.maxPriceCents);
  if(country!=="us"||!["3D","7D","14D","30D"].includes(duration))throw fail("VOIDMOB_RENTAL_INPUT_INVALID","The selected rental configuration is invalid.",400);
  if(!Number.isSafeInteger(cap)||cap<=0)throw fail("VOIDMOB_PRICE_CAP_INVALID","The supplier price could not be verified.",400);if(!idempotencyKey)throw fail("VOIDMOB_IDEMPOTENCY_KEY_REQUIRED","A safe order reference is required.",400);
  return request("POST","/rentals",{idempotencyKey,body:{service_id:serviceId,country,duration,auto_renew:false,max_price_cents:cap}});
}
async function getRental(id){return request("GET","/rentals/"+encodeURIComponent(safeId(id,"RENTAL"))+"?messages_limit=50");}
async function createDedicatedNumber(input,idempotencyKey){
  const country=String(input?.country||"").toLowerCase();const cap=Number(input?.maxPriceCents);
  if(!/^[a-z]{2}$/.test(country))throw fail("VOIDMOB_COUNTRY_INVALID","Choose a valid country.",400);
  if(!Number.isSafeInteger(cap)||cap<=0)throw fail("VOIDMOB_PRICE_CAP_INVALID","The supplier price could not be verified.",400);if(!idempotencyKey)throw fail("VOIDMOB_IDEMPOTENCY_KEY_REQUIRED","A safe order reference is required.",400);
  return request("POST","/dedicated/numbers",{idempotencyKey,body:{country,auto_renew:false,max_price_cents:cap}});
}
async function getDedicatedNumber(id){return request("GET","/dedicated/numbers/"+encodeURIComponent(safeId(id,"DEDICATED_NUMBER"))+"?messages_limit=50");}
module.exports={request,getServices,getDedicatedCountries,quoteLongTermNumber,quoteDedicatedNumber,createRental,getRental,createDedicatedNumber,getDedicatedNumber};
