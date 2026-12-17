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
  if(!response.ok){const message=typeof payload==="string"?payload:String(payload?.message||payload?.error||payload?.detail||"");if(options.textIsRefusal&&response.status>=400&&response.status<500&&response.status!==401&&response.status!==429&&message)throw textRefusal(message);throw fail("FIVESIM_HTTP_"+response.status,message||"FiveSIM returned an unsuccessful response.",response.status);}
  if(payload&&typeof payload==="object"&&payload.success===false)throw fail("FIVESIM_PROVIDER_ERROR",String(payload.message||payload.error||"FiveSIM rejected the request."),response.status);
  // 5SIM answers some refusals (for example "no free phones") with plain text and HTTP 200.
  // On a purchase that text means nothing was bought, so it is a definite, refundable failure.
  if(options.textIsRefusal&&typeof payload==="string")throw textRefusal(payload);
  return payload;
}
function textRefusal(text){
  const t=String(text||"").trim().toLowerCase().slice(0,120);
  const error=/no free phones|no numbers/.test(t)?fail("FIVESIM_NO_NUMBERS","No numbers are available from this operator right now.",409)
    :/not enough (user )?balance/.test(t)?fail("SUPPLIER_INSUFFICIENT_BALANCE","FiveSIM has insufficient balance for this activation.",402)
    :/bad country|select country|bad operator|select operator|no product|bad product/.test(t)?fail("FIVESIM_PRODUCT_UNAVAILABLE","That FiveSIM OTP offer is not available.",409)
    :/not enough rating/.test(t)?fail("FIVESIM_ACCOUNT_RESTRICTED","FiveSIM refused the purchase for this account.",409)
    :fail("FIVESIM_BUY_REFUSED","FiveSIM refused the purchase: "+t.replace(/[^a-z0-9 .,:-]/g,"").slice(0,80),409);
  error.noPurchase=true;
  return error;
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
async function getCountries(options={}){return getCountryRows(await request("/guest/countries",{auth:false,timeoutMs:options.timeoutMs}));}
function productLabel(value){return String(value||"Other").replace(/[_-]+/g," ").replace(/\s+/g," ").replace(/\b[a-z]/g,c=>c.toUpperCase()).slice(0,100);}
async function getOtpOffers(country,options={}){
  const providerCountry=countrySlug(country);
  const payload=unwrap(await request("/guest/prices?country="+encodeURIComponent(providerCountry),{auth:false,timeoutMs:options.timeoutMs}));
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
// Pools whose 5SIM delivery rate is below this are never sold: they issue numbers that
// almost never get the SMS (e.g. WhatsApp pools at 0%). Set FIVESIM_MIN_DELIVERY_RATE=0 to turn off.
function minDeliveryRate(){const v=Number(process.env.FIVESIM_MIN_DELIVERY_RATE);return Number.isFinite(v)&&v>=0?v:15;}
function deliversWell(row){return (Number(row?.deliveryRate)||0)>=minDeliveryRate();}
// The saved operator if it is in stock, delivers well (and within the price cap), otherwise the
// cheapest well-delivering in-stock operator for the same product (best delivery rate on ties).
function pickOffer(offers,product,operator,maxSupplierCents){
  const inStock=(Array.isArray(offers)?offers:[]).filter(row=>row.product===product&&row.availableCount>0&&deliversWell(row));
  const capped=maxSupplierCents==null?inStock:inStock.filter(row=>row.supplierPriceCents<=Number(maxSupplierCents));
  const exact=capped.find(row=>row.operator===operator);
  if(exact)return exact;
  return capped.slice().sort((a,b)=>a.supplierPriceCents-b.supplierPriceCents||(Number(b.deliveryRate)||0)-(Number(a.deliveryRate)||0)||b.availableCount-a.availableCount)[0]||null;
}
async function quoteOtpProduct(product,isoCountry,providerCountry,operator){
  const productId=safePart(product,"product");const iso=String(isoCountry||"").trim().toLowerCase();const country=countrySlug(providerCountry);const op=safePart(operator||"any","operator");
  if(!/^[a-z]{2}$/.test(iso))throw fail("FIVESIM_COUNTRY_INVALID","The selected country is invalid.",400);
  // Stock per operator changes constantly. If the operator saved in the catalogue
  // has sold out, quote the same number from the cheapest in-stock operator.
  const offer=pickOffer(await getOtpOffers(country),productId,op);
  if(!offer)throw fail("FIVESIM_PRODUCT_UNAVAILABLE","That number is sold out right now. Refresh the catalogue or choose another service.",409);
  return {provider:"fivesim",productName:offer.name,supplierPriceCents:offer.supplierPriceCents,supplierCurrency:"USD",salePriceCents:otpRetailPriceCents(offer.supplierPriceCents),
    supplierInput:{country,operator:offer.operator,product:productId,countryCode:iso,maxPriceCents:offer.supplierPriceCents},
    productSnapshot:{supplier:"fivesim",service:offer.name,product:productId,country,countryCode:iso,operator:offer.operator,requestedOperator:op,supplierPriceCents:offer.supplierPriceCents,availableCount:offer.availableCount,deliveryRate:offer.deliveryRate,quotedAt:new Date().toISOString()}};
}
async function createOtpActivation(country,operator,product,maxPriceCents,options={}){
  const c=countrySlug(country);const op=safePart(operator||"any","operator");const p=safePart(product,"product");const cap=Number(maxPriceCents);
  if(!Number.isSafeInteger(cap)||cap<=0)throw fail("FIVESIM_PRICE_CAP_INVALID","The approved supplier price is invalid.",400);
  const offers=await getOtpOffers(c);
  // Buy from the paid operator, or another in-stock operator that costs no more
  // than the supplier price approved when the customer paid.
  // An operator that has just run out ("no free phones") is skipped for the next in-stock one
  // within the approved price, up to 3 operators. A refusal means nothing was bought, so retrying is safe.
  const tried=new Set();
  let lastRefusal=null;
  for(let attempt=0;attempt<3;attempt++){
    const remaining=offers.filter(row=>!tried.has(row.operator));
    const offer=pickOffer(remaining,p,attempt===0?op:"",cap);
    if(!offer)break;
    tried.add(offer.operator);
    try{
      // FiveSIM's documented buy endpoint is a GET purchase without an idempotency header.
      // Fulfilment marks a timeout as uncertain and reconciles it against the 5SIM order list.
      return await request("/user/buy/activation/"+encodeURIComponent(c)+"/"+encodeURIComponent(offer.operator)+"/"+encodeURIComponent(p),{auth:true,timeoutMs:25000,textIsRefusal:true});
    }catch(error){
      if(error.code!=="FIVESIM_NO_NUMBERS")throw error;
      lastRefusal=error;
    }
  }
  // Last try, like "any operator" on the 5SIM website: 5SIM picks whichever operator has a number.
  // Its price can differ, so it is accepted only up to what the customer paid (never at a loss);
  // a dearer number is cancelled at once, which returns its cost to the 5SIM balance.
  const anyCap=Number(options.anyCapCents);
  // "any" lets 5SIM pick a pool we can't vet, so it is only used when the delivery filter is off.
  if(minDeliveryRate()<=0&&Number.isSafeInteger(anyCap)&&anyCap>0&&!tried.has("any")){
    try{
      const bought=await request("/user/buy/activation/"+encodeURIComponent(c)+"/any/"+encodeURIComponent(p),{auth:true,timeoutMs:25000,textIsRefusal:true});
      const priceCents=bought&&bought.price!=null?Math.ceil(Number(bought.price)*100-1e-9):null;
      if(priceCents!=null&&Number.isFinite(priceCents)&&priceCents>anyCap&&/^[0-9]{1,24}$/.test(String(bought.id||""))){
        try{await cancelOtpActivation(bought.id);}catch{return bought;} // could not cancel: deliver it rather than waste it
        throw Object.assign(fail("FIVESIM_PRICE_CHANGED","The only available number costs more than this order allows.",409),{noPurchase:true});
      }
      return bought;
    }catch(error){
      if(error.code!=="FIVESIM_NO_NUMBERS"&&error.code!=="FIVESIM_PRODUCT_UNAVAILABLE")throw error;
      lastRefusal=error;
    }
  }
  if(lastRefusal)throw lastRefusal;
  if(offers.some(row=>row.product===p&&row.availableCount>0))throw Object.assign(fail("FIVESIM_PRICE_CHANGED","FiveSIM's price increased after checkout. The order was not purchased.",409),{noPurchase:true});
  throw Object.assign(fail("FIVESIM_PRODUCT_UNAVAILABLE","That FiveSIM OTP offer is no longer available. Refresh the catalogue.",409),{noPurchase:true});
}
// Recent activations on the 5SIM account, newest first, used to reconcile purchases whose
// response was lost (timeout or unreadable answer).
async function listRecentActivations(limit=50){
  const payload=await request("/user/orders?category=activation&limit="+Math.min(100,Math.max(1,Number(limit)||50))+"&offset=0&order=id&reverse=true",{auth:true});
  const total=Number(payload?.Total??payload?.total);
  let rows=Array.isArray(payload?.Data)?payload.Data:Array.isArray(payload?.data)?payload.data:Array.isArray(payload)?payload:null;
  // An account with no activations at all answers {"Data":null,"Total":0}.
  if(!rows&&payload&&typeof payload==="object"&&(payload.Data===null||payload.data===null)&&total===0)rows=[];
  if(!rows){
    console.error("[fivesim/orders-shape]",JSON.stringify({type:typeof payload,keys:payload&&typeof payload==="object"?Object.keys(payload).slice(0,12):null,text:typeof payload==="string"?payload.slice(0,80):null}));
    throw fail("FIVESIM_ORDERS_INVALID","FiveSIM returned an unreadable order list.",503);
  }
  const list=rows.map(row=>({id:String(row.id??""),product:String(row.product||"").toLowerCase(),operator:String(row.operator||"").toLowerCase(),
    status:String(row.status||""),phone:row.phone?String(row.phone):null,createdAt:Date.parse(row.created_at||row.createdAt||"")}))
    .filter(row=>/^[0-9]{1,24}$/.test(row.id));
  list.total=Number.isFinite(total)?total:null;
  return list;
}
async function getOtpActivation(id){return request("/user/check/"+encodeURIComponent(orderId(id)),{auth:true});}
async function finishOtpActivation(id){return request("/user/finish/"+encodeURIComponent(orderId(id)),{auth:true});}
async function cancelOtpActivation(id){return request("/user/cancel/"+encodeURIComponent(orderId(id)),{auth:true});}
module.exports={pickOffer,deliversWell,minDeliveryRate,listRecentActivations,textRefusal,request,getCountries,getOtpOffers,quoteOtpProduct,createOtpActivation,getOtpActivation,finishOtpActivation,cancelOtpActivation,getProfile,normalizeProfile};
