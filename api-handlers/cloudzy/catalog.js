"use strict";
const {getCloudzyCatalog,BILLING_CYCLES}=require("../../lib/cloudzy");
const {sealCatalogProductToken}=require("../../lib/catalog-token");
function json(res,status,body){
  res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control",status===200?"public, s-maxage=60, stale-while-revalidate=300":"private, no-store");
  res.setHeader("X-Content-Type-Options","nosniff");res.end(JSON.stringify(body));
}
module.exports=async function handler(req,res){
  if(req.method!=="GET"){res.setHeader("Allow","GET");return json(res,405,{ok:false,items:[],message:"Method not allowed."});}
  if(process.env.VERIFYFLOW_CLOUDZY_ENABLED!=="true")return json(res,200,{ok:true,items:[],regions:[],osTemplates:[],apps:[],appCatalogAvailable:false,appCatalogSource:"disabled",message:"Cloud server and RDP services are not currently offered."});
  if(!process.env.CLOUDZY_TOKEN)return json(res,200,{ok:true,items:[],regions:[],osTemplates:[],apps:[],appCatalogAvailable:false,appCatalogSource:"cloudzy_unified_api",message:"Cloudzy catalogue is being configured. Add CLOUDZY_TOKEN in Vercel."});
  try{
    const catalog=await getCloudzyCatalog();
    const orderingEnabled=String(process.env.SQUAD_ENVIRONMENT||"").toUpperCase()==="LIVE"&&process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED==="true"&&process.env.CLOUDZY_FULFILMENT_ENABLED==="true"&&process.env.CLOUDZY_AUTOBUY_CONFIRMED==="true"&&process.env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED==="true"&&Boolean(process.env.CRON_SECRET);
    const items=catalog.plans.map(plan=>({
      id:sealCatalogProductToken({provider:"cloudzy",productType:"rdp_server",productId:plan.id,country:"us",productName:plan.name}),
      title:plan.name,name:plan.name,slug:plan.slug,instanceType:plan.instanceType,cpuCores:plan.cpuCores,
      memoryMb:plan.memoryMb,diskGb:plan.diskGb,bandwidthTb:plan.bandwidthTb,
      priceCents:Math.ceil(plan.priceCents*1.80-1e-9),currency:plan.currency,available:plan.inStock,
      orderingEnabled:orderingEnabled&&plan.inStock,regions:catalog.regions,osTemplates:plan.osTemplates,
      billingCycles:plan.billingCycles
    })).sort((a,b)=>a.priceCents-b.priceCents||a.title.localeCompare(b.title));
    return json(res,200,{
      ok:true,items,regions:catalog.regions,osTemplates:catalog.osTemplates,apps:catalog.apps,
      appCount:catalog.apps.length,appCatalogReturned:catalog.appCatalogReturned,appCatalogAvailable:catalog.appCatalogAvailable,
      appCatalogError:catalog.appCatalogError,appCatalogComplete:catalog.appCatalogComplete===true,
      appCatalogSource:"cloudzy_unified_api",appCatalogTotal:catalog.appCatalogTotal,
      billingCycles:[...BILLING_CYCLES],updatedAt:new Date().toISOString(),
      message:items.length?(orderingEnabled?null:"Cloudzy plans and One-Click Apps are listed. Checkout remains locked until payment and Cloudzy fulfilment launch checks are confirmed."):"No Cloudzy plans with a compatible operating system are currently available."
    });
  }catch(error){
    console.error("[cloudzy/catalog]",error.code||"CLOUDZY_CATALOG_ERROR");
    return json(res,503,{ok:false,items:[],regions:[],osTemplates:[],apps:[],appCatalogAvailable:false,appCatalogSource:"cloudzy_unified_api",message:"Cloudzy catalogue is temporarily unavailable."});
  }
};
