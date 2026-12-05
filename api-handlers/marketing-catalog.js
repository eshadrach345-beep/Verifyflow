"use strict";
const {getPool}=require("../lib/auth");
const {calculateSmmRetailRateMinorPer1000}=require("../lib/smm-pricing");
const {describeSmmServiceName}=require("../lib/smm-categorizer");
const {syncInBackground}=require("../lib/smm-price-sync");
function sendJson(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","public, s-maxage=60, stale-while-revalidate=300");res.setHeader("X-Content-Type-Options","nosniff");res.end(JSON.stringify(body));}
module.exports=async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return sendJson(res,405,{ok:false,error:"Method not allowed."});}
 try{
  // Keep stored supplier rates in step with the supplier (background, at most every 20 minutes).
  try{syncInBackground({pool:getPool()});}catch(e){}
  const result=await getPool().query("SELECT id,platform,subcategory,classification_status,product_name,description,min_quantity,max_quantity,supplier_rate,supplier_currency FROM vf_smm_products WHERE is_active=TRUE AND provider='justanotherpanel' ORDER BY platform,product_name");
  const items=result.rows.flatMap(row=>{
   const price=calculateSmmRetailRateMinorPer1000({supplierRate:row.supplier_rate,supplierCurrency:row.supplier_currency,usdNgnRate:process.env.VERIFYFLOW_USD_NGN_RATE});
   if(!Number.isSafeInteger(price)||price<=0)return [];
   const service=describeSmmServiceName(row.product_name,row.description,row.platform);
   return [{id:row.id,platform:row.platform,category:row.platform,subcategory:row.subcategory||"Other",classificationStatus:row.classification_status||"needs_review",name:service.displayName,description:service.summary,fullDescription:service.fullDescription,min:Number(row.min_quantity),max:Number(row.max_quantity),pricePer1000Minor:price}];
  });
  return sendJson(res,200,{ok:true,items,count:items.length,updatedAt:new Date().toISOString()});
 }catch(error){console.error("[marketing-catalog]",error.code||error.message);return sendJson(res,503,{ok:false,message:"Social media products are temporarily unavailable."});}
};
