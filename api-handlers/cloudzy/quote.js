"use strict";
const {getRdpCatalog,getCloudzyApp,validateCloudzyAppParameters,quotePlan,BILLING_CYCLES}=require("../../lib/cloudzy");
const {openCatalogProductToken}=require("../../lib/catalog-token");
const {sameOrigin,readJson,sendJson}=require("../../lib/auth");
module.exports=async function handler(req,res){
  if(req.method!=="POST"){res.setHeader("Allow","POST");return sendJson(res,405,{ok:false,error:"Method not allowed."});}
  if(process.env.VERIFYFLOW_CLOUDZY_ENABLED!=="true")return sendJson(res,410,{ok:false,error:"Cloud server and RDP services are not currently offered."});
  if(!sameOrigin(req))return sendJson(res,403,{ok:false,error:"Request could not be verified."});
  let body;try{body=await readJson(req);}catch{return sendJson(res,400,{ok:false,error:"Submit a valid Cloudzy server configuration."});}
  try{
    const selection=openCatalogProductToken(String(body.productId||""));
    if(selection.provider!=="cloudzy"||selection.productType!=="rdp_server")return sendJson(res,400,{ok:false,error:"Choose a valid Cloudzy server plan."});
    const region=String(body.region||"").trim(),osTemplateId=String(body.osTemplateId||"").trim(),billingCycle=String(body.billingCycle||"monthly").trim().toLowerCase();
    if(!BILLING_CYCLES.has(billingCycle))return sendJson(res,400,{ok:false,error:"Choose a supported Cloudzy billing cycle."});
    const catalog=await getRdpCatalog(),plan=catalog.plans.find(x=>x.id===selection.productId),selectedRegion=catalog.regions.find(x=>x.id===region),selectedOs=plan?.osTemplates.find(x=>x.id===osTemplateId);
    const selectedCycle=plan?.billingCycles?.find(x=>x.billingCycle===billingCycle);
    if(!plan||!selectedRegion||!selectedOs||plan.inStock===false||!selectedCycle||selectedCycle.available!==true)
      return sendJson(res,409,{ok:false,error:"That Cloudzy billing cycle is not available for this plan. Refresh the catalogue and choose another cycle."});
    const name=String(body.applicationName||"").trim();let application=null,applicationDisplayName="";
    if(name){
      application=catalog.apps.find(x=>x.name===name||x.id===name);
      if(!application||application.minRamMb>plan.memoryMb||application.minVcpu>plan.cpuCores||(application.supportedOsIds.length&&!application.supportedOsIds.includes(osTemplateId)))
        return sendJson(res,409,{ok:false,error:"That One-Click App is not compatible with this plan or operating system."});
      const details=await getCloudzyApp(application.id || application.name);
      if(details.enabled===false)return sendJson(res,409,{ok:false,error:"That Cloudzy One-Click App is disabled."});
      try{validateCloudzyAppParameters(details,body.applicationParams||{});}catch(error){if(error.status===400)return sendJson(res,400,{ok:false,error:error.message});throw error;}
      applicationDisplayName=application.displayName;
    }else if(body.applicationParams&&Object.keys(body.applicationParams).length)return sendJson(res,400,{ok:false,error:"Choose an app before submitting its settings."});
    const quote=await quotePlan({planId:plan.id,region,billingCycle,includeIpv4:true});
    const supplierPriceCents=Number(quote.grandTotalCents),currency=String(quote.currency||"").toUpperCase();
    if(!Number.isSafeInteger(supplierPriceCents)||supplierPriceCents<=0||currency!=="USD")return sendJson(res,503,{ok:false,error:"Cloudzy could not confirm the final USD configuration price."});
    const billingCycleLabel=billingCycle==="semi-annually"?"Semi-annual":billingCycle==="annually"?"Annual":billingCycle.charAt(0).toUpperCase()+billingCycle.slice(1);
    return sendJson(res,200,{ok:true,priceCents:Math.ceil(supplierPriceCents*1.80-1e-9),supplierPriceCents,currency,billingCycle,billingCycleLabel,planName:plan.name,regionName:selectedRegion.name,osTemplateName:selectedOs.name,osTemplateFamily:selectedOs.family,applicationName:application?.name||null,applicationDisplayName});
  }catch(error){
    console.error("[cloudzy/quote]",error.code||"CLOUDZY_QUOTE_ERROR");
    const status=error.status===400?400:error.status===409?409:503;
    return sendJson(res,status,{ok:false,error:status===400||status===409?error.message:"Cloudzy could not quote this server configuration right now."});
  }
};
