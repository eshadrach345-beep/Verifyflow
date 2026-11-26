"use strict";
const dynadot = require("../../lib/dynadot");
function json(res,status,body,cache="private, no-store"){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",cache);res.setHeader("X-Content-Type-Options","nosniff");res.end(JSON.stringify(body));}
function firstPrice(value){
 const item=Array.isArray(value)?value[0]:value;if(item==null)return null;
 if(typeof item==="number"||typeof item==="string"){const n=Number(String(item).replace(/[^0-9.]/g,""));return Number.isFinite(n)&&n>0?n:null;}
 if(typeof item==="object")for(const key of ["price","amount","value","registration_price","renewal_price"]){if(item[key]!=null){const n=Number(String(item[key]).replace(/[^0-9.]/g,""));if(Number.isFinite(n)&&n>0)return n;}}
 return null;
}
function normalizeTld(item){
 const tld=String(item?.tld||"").trim().toLowerCase().replace(/^\./,"");
 const labels=tld.split(".");
 if(!labels.length || labels.some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    labels[labels.length-1].length<2 || labels[labels.length-1].length>63)return null;
 const registrationUsd=firstPrice(item.all_years_register_price??item.allYearsRegisterPrice??item.registration_price??item.registrationPrice);
 const renewalUsd=firstPrice(item.all_years_renew_price??item.allYearsRenewPrice??item.renewal_price??item.renewalPrice);
 const transferUsd=firstPrice(item.transfer_price??item.transferPrice);
 if(!registrationUsd)return null;
 return {tld:"."+tld,registrationUsd,renewalUsd,transferUsd,currency:String(item.currency||item.currencyType||"USD").toUpperCase(),priceUnit:String(item.price_unit||item.priceUnit||"year")};
}
module.exports=async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return json(res,405,{ok:false,error:"Method not allowed."});}
 if(!dynadot.configured())return json(res,503,{ok:false,configured:false,error:"Domain search is temporarily unavailable."});
 try{
  const rows=[];
  for(let page=0;page<20;page++){
   const reply=await dynadot.getTldPrices({currency:"usd",page,pageSize:100});
   const data=reply?.data||{};
   const pageRows=Array.isArray(data.tld_price_list)?data.tld_price_list:Array.isArray(data.tldPriceList)?data.tldPriceList:[];
   rows.push(...pageRows);
   if(pageRows.length<100 || data.has_next_page===false || data.hasNextPage===false || data.pagination_result?.has_next_page===false || data.paginationResult?.hasNextPage===false)break;
  }
  const items=rows.map(normalizeTld).filter(Boolean);
  if(!items.length)return json(res,502,{ok:false,error:"Dynadot returned no usable domain prices."});
  const markup=Number(process.env.DYNADOT_RETAIL_MARKUP_PERCENT||20);
  if(!Number.isFinite(markup)||markup<0||markup>200)return json(res,503,{ok:false,error:"Domain pricing is temporarily unavailable."});
  const priced=items.map(item=>{
   const extension=item.tld.slice(1),eligible=!["us","ca","eu"].includes(extension);
   return {...item,registrationSupported:eligible,registrationSupportLabel:eligible?"Supported":"Not yet supported",
    transferSupported:eligible&&Number(item.transferUsd)>0,transferSupportLabel:eligible&&Number(item.transferUsd)>0?"Supported":"Not yet supported",
    retailRegistrationUsd:Math.ceil(item.registrationUsd*(1+markup/100)*100)/100,
    retailRenewalUsd:item.renewalUsd==null?null:Math.ceil(item.renewalUsd*(1+markup/100)*100)/100,
    retailTransferUsd:item.transferUsd==null?null:Math.ceil(item.transferUsd*(1+markup/100)*100)/100};
  });
  const orderingEnabled = process.env.VERCEL_ENV !== "preview" && process.env.DYNADOT_COMMERCE_ENABLED === "true" && process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true";
  return json(res,200,{ok:true,currency:"USD",markupPercent:markup,updatedAt:new Date().toISOString(),count:priced.length,items:priced,
   orderingEnabled,purchaseMessage:orderingEnabled?"Dynadot registration, transfer and renewal checkout is enabled.":"Domain checkout is paused until Dynadot sandbox and wallet-order reconciliation checks are complete."},"public, s-maxage=300, stale-while-revalidate=600");
 }catch(error){const mode=String(process.env.DYNADOT_MODE||"production").trim().toLowerCase();const apiHost=mode==="sandbox"?"api-sandbox.dynadot.com":"api.dynadot.com";console.error("[domains/catalog]",error.code||"DYNADOT_ERROR",{status:error.status||null,providerMessage:String(error.message||"").slice(0,180),providerBody:String(error.rawBody||"").slice(0,500),mode,apiHost,credentialsConfigured:dynadot.configured()});return json(res,502,{ok:false,error:"Dynadot domain prices could not be loaded."});}
};
module.exports.normalizeTld = normalizeTld;
