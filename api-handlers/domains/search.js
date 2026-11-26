"use strict";
const dynadot=require("../../lib/dynadot");
function json(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.end(JSON.stringify(body));}
function validDomain(value){const domain=String(value||"").trim().toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");return domain.length<=253&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)?domain:"";}
function money(value){const amount=Number(value);return Number.isFinite(amount)&&amount>0?amount:null;}
module.exports=async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return json(res,405,{ok:false,error:"Method not allowed."});}
 const domain=validDomain(req.query?.domain);if(!domain)return json(res,400,{ok:false,error:"Enter a valid domain name, such as example.com."});
 if(!dynadot.configured())return json(res,503,{ok:false,configured:false,error:"Domain search is temporarily unavailable."});
 try{
  const result=await dynadot.searchDomain(domain,{showPrice:true,currency:"usd"}),data=result?.data||{};
  const returnedName=String(data.domain_name||data.domainName||domain).toLowerCase();
  const unsupportedSuffixes=[".us",".ca",".eu"];
  const extensionSupported=!unsupportedSuffixes.some(suffix=>domain.endsWith(suffix));
  const unsupportedStatus = { status: "not_supported" };
  const status = !extensionSupported ? unsupportedStatus.status : data.available ? "available" : "unavailable";
  if(returnedName!==domain||typeof data.available!=="boolean")return json(res,502,{ok:false,error:"Dynadot returned an incomplete availability result."});
  const priceList=Array.isArray(data.price_list)?data.price_list:Array.isArray(data.priceList)?data.priceList:[],price=priceList[0]||null,supplierPriceUsd=money(price?.registration_price??price?.registrationPrice);
  const markup=Number(process.env.DYNADOT_RETAIL_MARKUP_PERCENT||20);
  const retailPriceUsd=supplierPriceUsd&&Number.isFinite(markup)&&markup>=0&&markup<=200?Math.ceil(supplierPriceUsd*(1+markup/100)*100)/100:null;
  return json(res,200,{ok:true,supplier:"dynadot",domain,available:data.available,status,
   premium:String(data.premium||"unknown").toLowerCase(),registrationSupported:extensionSupported&&Boolean(supplierPriceUsd),transferSupported:extensionSupported&&Boolean(money(price?.transfer_price??price?.transferPrice)),supplierPriceUsd,retailPriceUsd,currency:String(price?.currency||price?.currencyType||"USD").toUpperCase()});
 }catch(error){const mode=String(process.env.DYNADOT_MODE||"production").trim().toLowerCase();const apiHost=mode==="sandbox"?"api-sandbox.dynadot.com":"api.dynadot.com";console.error("[domains/search]",error.code||"DYNADOT_ERROR",{status:error.status||null,providerMessage:String(error.message||"").slice(0,180),providerBody:String(error.rawBody||"").slice(0,500),mode,apiHost,credentialsConfigured:dynadot.configured()});const status=error.code==="DYNADOT_INVALID_DOMAIN"?400:502;return json(res,status,{ok:false,error:status===400?"Enter a valid domain name.":"Dynadot could not verify this domain right now."});}
};
