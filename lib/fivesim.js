"use strict";

const { otpRetailPriceCents } = require("./otp-pricing");
const BASE_URL = "https://5sim.net/v1";

function fail(code,message,status){const error=new Error(message||"FiveSIM request failed.");error.code=code;if(status)error.status=status;return error;}
function countrySlug(value){const s=String(value||"").trim().toLowerCase();if(!/^[a-z0-9-]{2,80}$/.test(s))throw fail("FIVESIM_COUNTRY_INVALID","The selected FiveSIM country is invalid.",400);return s;}
function safePart(value,label){const s=String(value||"").trim().toLowerCase();if(!/^[a-z0-9._-]{1,120}$/.test(s))throw fail("FIVESIM_"+label.toUpperCase()+"_INVALID","The selected FiveSIM option is invalid.",400);return s;}
function orderId(value){const s=String(value||"").trim();if(!/^[0-9]{1,24}$/.test(s))throw fail("FIVESIM_ORDER_ID_INVALID","The FiveSIM order reference is invalid.",400);return s;}
async function request(path,options={}){
  const headers={Accept:"application/json"};
  if(options.auth!==false){const token=String(process.env.FIVESIM_API_KEY||"").trim();if(!token)throw fail("FIVESIM_API_KEY_MISSING","FiveSIM API credentials are not configured.",503);headers.Authorization="Bearer "+token;}
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),Number(options.timeoutMs)||18000);let response;
  try{response=await fetch(BASE_URL+path,{method:"GET",headers,signal:controller.signal});}
  catch(error){
    const aborted=error?.name==="AbortError";
    const chain=[];let current=error;
    for(let depth=0;current&&depth<4;depth++,current=current.cause){
      const name=String(current?.name||"Error").replace(/[^A-Za-z0-9_-]/g,"").slice(0,32);
      const causeCode=String(current?.code||"").replace(/[^A-Za-z0-9_-]/g,"").slice(0,40);
      const rawMessage=String(current?.message||"").replace(/Bearer\s+\S+/gi,"Bearer [redacted]").replace(/https?:\/\/\S+/gi,"[url]").replace(/[\r\n\t]+/g," ").replace(/[^A-Za-z0-9 _.:/()\-]/g,"").slice(0,100);
      chain.push({name,causeCode,rawMessage});
    }
    const deepest=chain[chain.length-1]||{};
    const causeCode=chain.find(item=>item.causeCode)?.causeCode||"";
    const causeName=deepest.name||chain[0]?.name||"Error";
    const code=aborted?"FIVESIM_TIMEOUT":causeCode?"FIVESIM_NETWORK_ERROR_"+causeCode:"FIVESIM_NETWORK_ERROR_"+causeName.toUpperCase();
    const detail=chain.map(item=>[item.name,item.causeCode,item.rawMessage].filter(Boolean).join("/")).filter(Boolean).join(" <- ").slice(0,240);
    const message=aborted?"FiveSIM did not respond before the request timed out.":"FiveSIM connection failed; safe diagnostic: "+(detail||causeName)+".";
    throw fail(code,message);
  }
  finally{clearTimeout(timeout);}
  const raw=await response.text();let payload=null;try{payload=raw?JSON.parse(raw):null;}catch{payload=raw;}
  if(!response.ok){const message=typeof payload==="string"?payload:String(payload?.message||payload?.error||payload?.detail||"");throw fail("FIVESIM_HTTP_"+response.status,message||"FiveSIM returned an unsuccessful response.",response.status);}
  if(payload&&typeof payload==="object"&&payload.success===false)throw fail("FIVESIM_PROVIDER_ERROR",String(payload.message||payload.error||"FiveSIM rejected the request."),response.status);
  return payload;
}
function unwrap(payload){return payload&&typeof payload==="object"&&payload.data!==undefined?payload.data:payload;}
function normalizeProfile(payload){
  const profile=unwrap(payload);
  if(!profile||typeof profile!=="object"||profile.balance==null||profile.balance==="")throw fail("FIVESIM_PROFILE_INVALID","FiveSIM returned an invalid account balance.",503);
  const balance=Number(profile.balance);
  const frozen=profile.frozen_balance==null||profile.frozen_balance===""?0:Number(profile.frozen_balance);
  if(!Number.isFinite(balance)||balance<0||!Number.isFinite(frozen)||frozen<0||frozen>balance+1e-7)throw fail("FIVESIM_PROFILE_INVALID","FiveSIM returned an invalid account balance.",503);
  const balanceCents=Math.floor(balance*100+1e-7);
  const frozenBalanceCents=Math.max(0,Math.ceil(frozen*100-1e-7));
  return {balanceCents,frozenBalanceCents,availableBalanceCents:Math.max(0,balanceCents-frozenBalanceCents),currency:"USD"};
}
async function getProfile(){return normalizeProfile(await request("/user/profile",{auth:true}));}
function getCountryRows(payload){
  const raw=unwrap(payload);
  if(Array.isArray(raw))return raw.map(row=>({code:String(row?.iso2||row?.isoCode||"").toLowerCase(),name:String(row?.text_en||row?.name||""),providerCountry:String(row?.slug||"").toLowerCase()})).filter(row=>/^[a-z]{2}$/.test(row.code)&&/^[a-z0-9-]{2,80}$/.test(row.providerCountry));
  const rows=[];
  for(const [slug,row] of Object.entries(raw||{})){
    if(!row||typeof row!=="object")continue;
    const iso=String(row.iso2||row.isoCode||row.country_code||Object.keys(row.iso&&typeof row.iso==="object"?row.iso:{})[0]||"").toLowerCase();
    const name=String(row.text_en||row.name||row.country||slug).trim();
    const providerCountry=String(row.slug||slug).toLowerCase();
    if(/^[a-z]{2}$/.test(iso)&&/^[a-z0-9-]{2,80}$/.test(providerCountry)&&name)rows.push({code:iso,name,providerCountry});
  }
  return rows.sort((a,b)=>a.code==="us"?-1:b.code==="us"?1:a.name.localeCompare(b.name));
}
async function getCountries(){return getCountryRows(await request("/guest/countries",{auth:false}));}
function productLabel(value){return String(value||"Other").replace(/[_-]+/g," ").replace(/\s+/g," ").replace(/\b[a-z]/g,c=>c.toUpperCase()).slice(0,100);}
async function getOtpOffers(country){
  const providerCountry=countrySlug(country);
  const payload=unwrap(await request("/guest/prices?country="+encodeURIComponent(providerCountry),{auth:false}));
  const root=payload?.[providerCountry]||payload?.[providerCountry.toUpperCase()]||payload;
  const offers=[];
  for(const [productRaw,operatorRows] of Object.entries(root||{})){
    const product=safePart(productRaw,"product");
    if(!operatorRows||typeof operatorRows!=="object")continue;
    for(const [operatorRaw,quote] of Object.entries(operatorRows)){
      const operator=safePart(operatorRaw,"operator");
      const cost=Number(quote?.cost??quote?.price);const count=Number(quote?.count??quote?.available??0);
      if(!Number.isFinite(cost)||cost<=0||!Number.isFinite(count)||count<=0)continue;
      const supplierPriceCents=Math.ceil(cost*100-1e-9);
      if(!Number.isSafeInteger(supplierPriceCents)||supplierPriceCents<=0)continue;
      offers.push({product,operator,name:productLabel(productRaw),providerCountry,supplierPriceCents,availableCount:Math.floor(count),deliveryRate:Number.isFinite(Number(quote?.rate))?Number(quote.rate):null});
    }
  }
  return offers.sort((a,b)=>a.supplierPriceCents-b.supplierPriceCents||a.name.localeCompare(b.name)||a.operator.localeCompare(b.operator));
}
async function quoteOtpProduct(product,isoCountry,providerCountry,operator){
  const productId=safePart(product,"product");const iso=String(isoCountry||"").trim().toLowerCase();const country=countrySlug(providerCountry);const op=safePart(operator||"any","operator");
  if(!/^[a-z]{2}$/.test(iso))throw fail("FIVESIM_COUNTRY_INVALID","The selected country is invalid.",400);
  const offer=(await getOtpOffers(country)).find(row=>row.product===productId&&row.operator===op);
  if(!offer||offer.availableCount<=0)throw fail("FIVESIM_PRODUCT_UNAVAILABLE","That FiveSIM OTP offer is no longer available. Refresh the catalogue.",409);
  return {provider:"fivesim",productName:offer.name,supplierPriceCents:offer.supplierPriceCents,supplierCurrency:"USD",salePriceCents:otpRetailPriceCents(offer.supplierPriceCents),
    supplierInput:{country,operator:op,product:productId,countryCode:iso,maxPriceCents:offer.supplierPriceCents},
    productSnapshot:{supplier:"fivesim",service:offer.name,product:productId,country,countryCode:iso,operator:op,supplierPriceCents:offer.supplierPriceCents,availableCount:offer.availableCount,deliveryRate:offer.deliveryRate,quotedAt:new Date().toISOString()}};
}
async function createOtpActivation(country,operator,product,maxPriceCents){
  const c=countrySlug(country);const op=safePart(operator||"any","operator");const p=safePart(product,"product");const cap=Number(maxPriceCents);
  if(!Number.isSafeInteger(cap)||cap<=0)throw fail("FIVESIM_PRICE_CAP_INVALID","The approved supplier price is invalid.",400);
  const offer=(await getOtpOffers(c)).find(row=>row.product===p&&row.operator===op);
  if(!offer||offer.availableCount<=0)throw fail("FIVESIM_PRODUCT_UNAVAILABLE","That FiveSIM OTP offer is no longer available. Refresh the catalogue.",409);
  if(offer.supplierPriceCents>cap)throw fail("FIVESIM_PRICE_CHANGED","FiveSIM's price increased after checkout. The order was not purchased.",409);
  // FiveSIM's documented buy endpoint is a GET purchase without an idempotency header.
  // Fulfilment marks a timeout as uncertain rather than automatically retrying.
  return request("/user/buy/activation/"+encodeURIComponent(c)+"/"+encodeURIComponent(op)+"/"+encodeURIComponent(p),{auth:true,timeoutMs:25000});
}
async function getOtpActivation(id){return request("/user/check/"+encodeURIComponent(orderId(id)),{auth:true});}
async function finishOtpActivation(id){return request("/user/finish/"+encodeURIComponent(orderId(id)),{auth:true});}
async function cancelOtpActivation(id){return request("/user/cancel/"+encodeURIComponent(orderId(id)),{auth:true});}
module.exports={request,getCountries,getOtpOffers,quoteOtpProduct,createOtpActivation,getOtpActivation,finishOtpActivation,cancelOtpActivation,getProfile,normalizeProfile};
