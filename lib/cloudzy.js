"use strict";
const DEFAULT_BASE="https://dash.cloudzy.com";
const BILLING_CYCLES=new Set(["hourly","daily","weekly","monthly","quarterly","semi-annually","annually"]);
function apiBase(){const raw=String(process.env.CLOUDZY_API_BASE_URL||process.env.CLOUDZY_URL||DEFAULT_BASE).trim().replace(/\/+$/,"")||DEFAULT_BASE;if(/\/api\/v1$/i.test(raw))return raw;if(/\/api$/i.test(raw))return raw+"/v1";return raw+"/api/v1";}
function apiError(message,code,status){const e=new Error(message||"Cloudzy API request failed.");e.code=code||"CLOUDZY_API_ERROR";if(status)e.status=status;return e;}
function safeId(value,label="resource"){const id=String(value||"").trim();if(!id||id.length>180||/[\r\n]/.test(id))throw apiError("Choose a valid Cloudzy "+label+".","CLOUDZY_INVALID_ID",400);return id;}
function dataOf(p){return p&&p.data!==undefined?p.data:p;}
function listOf(p,keys=[]){const d=dataOf(p);if(Array.isArray(d))return d;if(!d||typeof d!=="object")return[];for(const k of keys)if(Array.isArray(d[k]))return d[k];return Array.isArray(d.items)?d.items:[];}
async function request(method,path,body,options={}){
 const token=String(process.env.CLOUDZY_TOKEN||"").trim();if(!token)throw apiError("Cloudzy token is not configured. Add CLOUDZY_TOKEN in Vercel.","CLOUDZY_NOT_CONFIGURED",503);
 const url=apiBase()+path,headers={Accept:"application/json",Authorization:"Bearer "+token};if(body!==undefined)headers["Content-Type"]="application/json";if(options.idempotencyKey)headers["Idempotency-Key"]=String(options.idempotencyKey);
 const mutation=!["GET","HEAD","OPTIONS"].includes(String(method||"GET").toUpperCase())&&!/\/pricing\/quote$/.test(path);let response;
 try{response=await fetch(url,{method:method||"GET",headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(Number(options.timeoutMs)||25000)});}
 catch(cause){const e=apiError(mutation?"Cloudzy could not confirm whether the operation completed.":"Cloudzy could not be reached.",mutation?"CLOUDZY_OUTCOME_UNKNOWN":"CLOUDZY_NETWORK_ERROR",503);e.cause=cause;throw e;}
 const raw=await response.text();let p={};try{p=raw?JSON.parse(raw):{};}catch{}
 if(!response.ok)throw apiError(String(p?.detail||p?.message||p?.error||"Cloudzy API request failed.").slice(0,240),"CLOUDZY_HTTP_"+response.status,response.status);
 if(p?.success===false||p?.code==="FAILED")throw apiError(String(p?.detail||p?.message||p?.data?.error||"Cloudzy rejected the request.").slice(0,240),"CLOUDZY_PROVIDER_ERROR",502);
 return p;
}
async function getCatalogSources(){
 const [pricing,regions,oses,appPayload]=await Promise.all([request("GET","/pricing/catalog"),request("GET","/regions"),request("GET","/os-templates"),request("GET","/ocas")]);
 const c=dataOf(pricing)||{},ad=dataOf(appPayload),rawApps=listOf(appPayload,["applications","apps","ocas"]),apps=rawApps.map(mapApp).filter(x=>x.name&&x.enabled);
 const rawTotal=ad?.total??ad?.count??ad?.totalCount,parsedTotal=rawTotal==null||rawTotal===""?NaN:Number(rawTotal);
 const totalKnown=Number.isSafeInteger(parsedTotal)&&parsedTotal>=rawApps.length&&parsedTotal>=0;
 return{plans:Array.isArray(c.plans)?c.plans:[],prices:Array.isArray(c.prices)?c.prices:[],regions:listOf(regions,["regions"]),osTemplates:listOf(oses,["osTemplates","templates","operatingSystems"]),apps,appCatalogAvailable:apps.length>0,appCatalogReturned:rawApps.length,appCatalogComplete:rawApps.length>0&&totalKnown&&rawApps.length>=parsedTotal,appCatalogTotal:totalKnown?parsedTotal:null,appCatalogSource:"cloudzy_unified_api",appCatalogError:apps.length?null:"CLOUDZY_APPS_EMPTY"};
}
function cyclePrice(plan,prices,cycle){const rows=prices.filter(x=>String(x.planId)===String(plan.id)&&String(x.billingCycle||"").toLowerCase()===cycle);return rows.find(x=>x.inStock!==false)||rows[0]||null;}
function getBaseMonthlyPrice(plan,prices){
 const monthly=cyclePrice(plan,prices,"monthly");
 const available=[...BILLING_CYCLES].map(cycle=>cyclePrice(plan,prices,cycle))
  .filter(row=>row&&row.inStock!==false&&Number.isSafeInteger(Number(row.monthlyEquivCents))&&Number(row.monthlyEquivCents)>0)
  .sort((a,b)=>Number(a.monthlyEquivCents)-Number(b.monthlyEquivCents));
 const row=monthly&&monthly.inStock!==false?monthly:available[0];
 const cents=Number(row?.monthlyEquivCents);
 return row&&Number.isSafeInteger(cents)&&cents>0?{cents,currency:String(row.currency||"USD").toUpperCase(),inStock:row.inStock!==false}:null;
}
function pricesForPlan(plan,prices){return[...BILLING_CYCLES].map(cycle=>{const row=cyclePrice(plan,prices,cycle),n=Number(row?.monthlyEquivCents);return{billingCycle:cycle,available:Boolean(row&&n>0&&row.inStock!==false),monthlyEquivCents:n>0?n:null,currency:String(row?.currency||"USD").toUpperCase()};});}
function compatibleOs(plan,oses){const ram=Number(plan.memoryMb??plan.ramMb??0),disk=Number(plan.diskGb??plan.storageGb??0),cpu=Number(plan.cpuCores??plan.vcpu??0);return oses.filter(os=>(!Number(os.minRamMb)||!ram||ram>=Number(os.minRamMb))&&(!Number(os.minDiskGb)||!disk||disk>=Number(os.minDiskGb))&&(!Number(os.minVcpu)||!cpu||cpu>=Number(os.minVcpu)));}
function mapOs(o){return{id:String(o.id),name:String(o.name||o.version||o.id),version:String(o.version||""),family:String(o.family||"").toLowerCase(),minRamMb:Number(o.minRamMb||0),minDiskGb:Number(o.minDiskGb||0),minVcpu:Number(o.minVcpu||0),available:o.available!==false};}
function mapApp(a){const name=String(a?.name||a?.slug||a?.id||a?.applicationId||"").trim();return{id:String(a?.id||a?.applicationId||name),name,displayName:String(a?.displayName||a?.title||a?.label||a?.name||a?.slug||name),category:String(a?.category||a?.categoryName||a?.group||"Other"),description:String(a?.description||a?.summary||""),minRamMb:Number(a?.minRamMb||a?.minimumRamMb||a?.requirements?.minRamMb||0),minVcpu:Number(a?.minVcpu||a?.minimumVcpu||a?.requirements?.minVcpu||0),supportedOsIds:Array.isArray(a?.supportedOsIds)?a.supportedOsIds.map(String):Array.isArray(a?.operatingSystems)?a.operatingSystems.map(x=>String(x?.id||x)):[],icon:String(a?.icon||a?.iconUrl||""),manifest:a?.manifest||a?.configuration||a?.installManifest||null,enabled:a?.enabled!==false&&a?.isActive!==false};}
async function getCloudzyCatalog(){
 const s=await getCatalogSources(),regions=s.regions.filter(x=>x&&x.id&&x.isHidden!==true&&x.isActive!==false&&x.isOutOfStock!==true).map(x=>({id:String(x.id),name:String(x.name||x.id),code:String(x.abbr||x.code||"")}));
 const oses=s.osTemplates.filter(x=>x&&x.id&&x.available!==false),osTemplates=oses.map(mapOs);
 const plans=s.plans.map(p=>{const price=getBaseMonthlyPrice(p,s.prices);if(!p?.id||!price||price.currency!=="USD")return null;const compatible=compatibleOs(p,oses).map(mapOs);if(!compatible.length)return null;return{id:String(p.id),slug:String(p.slug||""),name:String(p.name||p.slug||"Cloudzy cloud server"),instanceType:String(p.instanceType||"VPS"),cpuCores:Number(p.cpuCores??p.vcpu??0),memoryMb:Number(p.memoryMb??p.ramMb??0),diskGb:Number(p.diskGb??p.storageGb??0),bandwidthTb:Number(p.bandwidthTb||0),priceCents:price.cents,currency:price.currency,inStock:price.inStock,billingCycles:pricesForPlan(p,s.prices),osTemplates:compatible};}).filter(Boolean);
 const apps=s.apps.map(mapApp).filter(x=>x.name&&x.enabled).sort((a,b)=>a.category.localeCompare(b.category)||a.displayName.localeCompare(b.displayName));
 return{plans,regions,osTemplates,apps,appCatalogAvailable:s.appCatalogAvailable,appCatalogReturned:s.appCatalogReturned,appCatalogComplete:s.appCatalogComplete,appCatalogTotal:s.appCatalogTotal,appCatalogSource:"cloudzy_unified_api",appCatalogError:s.appCatalogError};
}
async function getRdpCatalog(){return getCloudzyCatalog();}
async function getCloudzyApp(name){return dataOf(await request("GET","/ocas/"+encodeURIComponent(safeId(name,"application"))))||{};}
function validateCloudzyAppParameters(app,params){
 const values=params&&typeof params==="object"&&!Array.isArray(params)?params:{},raw=app?.manifest?.params,defs=Array.isArray(raw)?raw:raw&&typeof raw==="object"?Object.entries(raw).map(([name,d])=>({name,...(d&&typeof d==="object"?d:{default:d})})):[];
 const allowed=new Set(defs.map(x=>String(x?.name||x?.key||x?.id||"").trim()).filter(Boolean));
 for(const k of Object.keys(values))if(!allowed.has(k))throw apiError("An application setting is not recognised by Cloudzy.","CLOUDZY_INVALID_APP_PARAMETER",400);
 for(const d of defs){const k=String(d?.name||d?.key||d?.id||"").trim();if(k&&d.required===true&&!String(values[k]??"").trim())throw apiError("Complete the required "+String(d.label||d.title||k).slice(0,80)+" application setting.","CLOUDZY_APP_PARAMETER_REQUIRED",400);}
 return Object.fromEntries(Object.entries(values).map(([k,v])=>[k,String(v)]));
}
async function quoteServerConfiguration({planId,region,billingCycle="monthly",includeIpv4=true}={}){
 const cycle=String(billingCycle||"monthly").toLowerCase();if(!BILLING_CYCLES.has(cycle))throw apiError("Choose a supported Cloudzy billing cycle.","CLOUDZY_INVALID_BILLING_CYCLE",400);
 const id=safeId(planId,"plan"),loc=safeId(region,"region"),[qp,cp]=await Promise.all([request("POST","/pricing/quote",{planId:id,region:loc,billingCycle:cycle,quantity:1,includeIpv4:includeIpv4!==false,extras:{}}),request("GET","/plan-capacity?planId="+encodeURIComponent(id)+"&region="+encodeURIComponent(loc))]);
 const q=dataOf(qp)||{},cap=dataOf(cp)||{},total=Number(q.grandTotalCents),currency=String(q.currency||"").toUpperCase();
 if(!Number.isSafeInteger(total)||total<=0||!currency)throw apiError("Cloudzy did not return a valid configuration total.","CLOUDZY_QUOTE_INVALID",503);
 if(cap.capacityKnown!==true||cap.available!==true)throw apiError(cap.capacityKnown!==true?"Cloudzy could not confirm live server capacity.":"This Cloudzy configuration is out of stock.",cap.capacityKnown!==true?"CLOUDZY_CAPACITY_UNKNOWN":"CLOUDZY_OUT_OF_STOCK",409);
 return{...q,grandTotalCents:total,currency,availability:cap};
}
async function quotePlan(input){return quoteServerConfiguration(input);}
async function createServer(input,idempotencyKey){
 const config={},app=String(input.applicationId||input.appId||input.applicationName||"").trim(),params=input.applicationParams&&typeof input.applicationParams==="object"&&!Array.isArray(input.applicationParams)?input.applicationParams:{};
 if(app){config.ocaName=app;if(Object.keys(params).length)config.ocaParams=Object.fromEntries(Object.entries(params).map(([k,v])=>[String(k),String(v)]));}else if(input.userData)config.userData=String(input.userData);
 const b={planId:safeId(input.planId,"plan"),region:safeId(input.region,"region"),hostname:safeId(input.hostname,"hostname"),...(input.billingCycle?{billingCycle:String(input.billingCycle)}:{}),...(input.osTemplateId?{osTemplateId:String(input.osTemplateId)}:{}),...(input.ipVersion?{ipVersion:String(input.ipVersion)}:{}),...(Array.isArray(input.sshAuthorizedKeys)&&input.sshAuthorizedKeys.length?{sshAuthorizedKeys:input.sshAuthorizedKeys.map(String)}:{}),...(Array.isArray(input.reservedIpIds)&&input.reservedIpIds.length?{reservedIpIds:input.reservedIpIds.map(String)}:{}),...(input.autoBackups===true?{autoBackups:true}:{})};
 if(Object.keys(config).length)b.config=config;
 return dataOf(await request("POST","/services",b,{idempotencyKey,timeoutMs:90000}))||{};
}
async function listServers(){return listOf(await request("GET","/services"),["services","servers","items"]);}
async function deleteServer(id){return dataOf(await request("DELETE","/services/"+encodeURIComponent(safeId(id,"server"))))||{};}
async function getServer(id){return dataOf(await request("GET","/services/"+encodeURIComponent(safeId(id,"server"))))||{};}
async function getServerStatus(id){return dataOf(await request("GET","/services/"+encodeURIComponent(safeId(id,"server"))+"/status"))||{};}
async function powerServer(id,action){if(!["start","stop","reboot","force-stop"].includes(String(action)))throw apiError("Choose a valid power action.","CLOUDZY_INVALID_POWER_ACTION",400);return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/power",{action:String(action)}))||{};}
async function rebuildServer(id,os,userData){const b={osTemplate:safeId(os,"OS template")};if(userData!=null)b.userData=String(userData);return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/rebuild",b,{timeoutMs:90000}))||{};}
async function resizeServer(id,resources={}){const b={};for(const k of ["cpu","ramMb","diskGb"])if(resources[k]!==undefined){const n=Number(resources[k]);if(!Number.isSafeInteger(n)||n<=0)throw apiError("Resize values must be positive integers.","CLOUDZY_INVALID_RESIZE",400);b[k]=n;}if(typeof resources.autoReboot==="boolean")b.autoReboot=resources.autoReboot;if(!Object.keys(b).length)throw apiError("Choose at least one resource to resize.","CLOUDZY_INVALID_RESIZE",400);return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/resize",b,{timeoutMs:90000}))||{};}
async function resetServerPassword(id){return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/reset-password",{}, {timeoutMs:90000}))||{};}
async function updateServer(id,patch){if(!patch||typeof patch!=="object"||Array.isArray(patch)||Object.keys(patch).some(k=>!["autoRenew","hostname"].includes(k)))throw apiError("Only supported server settings can be changed here.","CLOUDZY_INVALID_UPDATE",400);return dataOf(await request("PATCH","/services/"+encodeURIComponent(safeId(id,"server")),patch))||{};}
async function listSnapshots(id){return listOf(await request("GET","/services/"+encodeURIComponent(safeId(id,"server"))+"/snapshots"));}
async function createSnapshot(id,name){return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/snapshots",{name:safeId(name,"snapshot name")}))||{};}
async function deleteSnapshot(id,s){return dataOf(await request("DELETE","/services/"+encodeURIComponent(safeId(id,"server"))+"/snapshots/"+encodeURIComponent(safeId(s,"snapshot"))))||{};}
async function restoreSnapshot(id,s){return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/snapshots/"+encodeURIComponent(safeId(s,"snapshot"))+"/restore?confirm=true",{}))||{};}
async function listFirewallRules(id){return listOf(await request("GET","/services/"+encodeURIComponent(safeId(id,"server"))+"/firewall"));}
async function addFirewallRule(id,r){const b={direction:String(r?.direction||""),protocol:String(r?.protocol||""),port:String(r?.port||""),source:String(r?.source||""),action:String(r?.action||"allow")};if(b.direction==="in")b.direction="inbound";if(b.direction==="out")b.direction="outbound";if(!["inbound","outbound"].includes(b.direction)||!b.protocol||!b.port||!b.source)throw apiError("Complete firewall rule fields.","CLOUDZY_FIREWALL_RULE_INVALID",400);return dataOf(await request("POST","/services/"+encodeURIComponent(safeId(id,"server"))+"/firewall",b))||{};}
async function deleteFirewallRule(id,r){return dataOf(await request("DELETE","/services/"+encodeURIComponent(safeId(id,"server"))+"/firewall/"+encodeURIComponent(safeId(r,"firewall rule"))))||{};}
async function listReservedIps(){return listOf(await request("GET","/account/reserved-ips"));}
async function createReservedIps({region,family,count=1}={}){const n=Number(count);if(!Number.isSafeInteger(n)||n<1||n>20)throw apiError("Reserved IP count must be between 1 and 20.","CLOUDZY_INVALID_IP_COUNT",400);return dataOf(await request("POST","/account/reserved-ips",{region:safeId(region,"region"),...(family?{family:String(family)}:{}),count:n},{timeoutMs:90000}))||{};}
async function attachReservedIp(id,s){return dataOf(await request("POST","/account/reserved-ips/"+encodeURIComponent(safeId(id,"reserved IP"))+"/attach",{serviceId:safeId(s,"server")}))||{};}
async function detachReservedIp(id){return dataOf(await request("POST","/account/reserved-ips/"+encodeURIComponent(safeId(id,"reserved IP"))+"/detach",{}))||{};}
async function setReservedIpAutoRenew(id,autoRenew){if(typeof autoRenew!=="boolean")throw apiError("Auto-renew must be true or false.","CLOUDZY_INVALID_AUTO_RENEW",400);return dataOf(await request("PATCH","/account/reserved-ips/"+encodeURIComponent(safeId(id,"reserved IP"))+"/auto-renew",{autoRenew}))||{};}
async function releaseReservedIp(id){return dataOf(await request("DELETE","/account/reserved-ips/"+encodeURIComponent(safeId(id,"reserved IP"))))||{};}
function extractNextRenewalAt(v){const x=v?.nextRenewalAt||v?.next_renewal_at||v?.billing?.nextRenewalAt||null;if(!x)return null;const d=new Date(x);return Number.isNaN(d.getTime())?null:d.toISOString();}
function extractAutoRenew(v){if(typeof v?.autoRenew==="boolean")return v.autoRenew;if(typeof v?.auto_renew==="boolean")return v.auto_renew;if(typeof v?.billing?.autoRenew==="boolean")return v.billing.autoRenew;return null;}
function extractServerId(v){return String(v?.id||v?.serviceId||v?.serverId||"").trim();}
function extractServerState(v){return String(v?.state||v?.status||v?.powerState||v?.vmState||"").toLowerCase();}
function extractIpAddress(v){return String(v?.ipAddress||v?.ipv4||v?.publicIpv4||v?.publicIp||v?.primaryIpv4||v?.network?.ipv4||"").trim();}
function extractPassword(v){return String(v?.password||v?.rootPassword||v?.adminPassword||v?.credentials?.password||v?.data?.password||"").trim();}
module.exports={apiBase,request,dataOf,listOf,getCatalogSources,getRdpCatalog,getCloudzyCatalog,getCloudzyApp,validateCloudzyAppParameters,quotePlan,quoteServerConfiguration,createServer,listServers,deleteServer,getServer,getServerStatus,powerServer,rebuildServer,resizeServer,resetServerPassword,updateServer,listSnapshots,createSnapshot,deleteSnapshot,restoreSnapshot,listFirewallRules,addFirewallRule,deleteFirewallRule,listReservedIps,createReservedIps,attachReservedIp,detachReservedIp,setReservedIpAutoRenew,releaseReservedIp,extractNextRenewalAt,extractAutoRenew,extractServerId,extractServerState,extractIpAddress,extractPassword,BILLING_CYCLES};
