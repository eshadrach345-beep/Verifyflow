"use strict";
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { readProvider } = require("../../lib/smm-catalog");
const { getBalance: getGrizzlyBalance, getCatalog: getGrizzlyCatalog } = require("../../lib/grizzlysms");
const { getBalance: getFiveSimBalance, getCatalog: getFiveSimCatalog } = require("../../lib/fivesim");
const SUPPLIERS = new Set(["grizzlysms", "fivesim"]);
function adminEmails() { return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean); }
async function requireAdmin(req,res) {
  const user=await getSessionUser(req);
  if(!user){sendJson(res,401,{ok:false,error:"Please sign in."});return false;}
  const allowed=adminEmails();
  if(!allowed.length){sendJson(res,503,{ok:false,error:"Admin access is not configured."});return false;}
  if(!allowed.includes(String(user.email||"").toLowerCase())){sendJson(res,403,{ok:false,error:"You do not have admin access."});return false;}
  return true;
}
async function readOtpSupplier(provider, label, keyName, getBalance, getCatalog) {
  if (!process.env[keyName]) return {
    provider, label, connected:false, message:"API key is not configured.",
    balance:null, currency:"USD", eligibleServices:[], eligibleCount:0,
    totalServices:null, catalogueLabel:"OTP services"
  };
  try {
    const [account, catalogue] = await Promise.all([getBalance(), getCatalog("us")]);
    const count = Array.isArray(catalogue?.items) ? catalogue.items.length : 0;
    return {
      provider, label, connected:true,
      message:"API connected. US OTP catalogue checked; stock varies by country.",
      balance:account.balance, currency:account.currency || "USD",
      eligibleServices:[], eligibleCount:count, totalServices:count,
      catalogueLabel:"US OTP services"
    };
  } catch (error) {
    return {
      provider, label, connected:false,
      message:error.status===401 ? "Supplier rejected the API key." : "Supplier API or catalogue could not be verified.",
      balance:null, currency:"USD", eligibleServices:[], eligibleCount:0,
      totalServices:null, catalogueLabel:"OTP services"
    };
  }
}
async function balance(provider, key, read) {
  if(!process.env[key]) return {configured:false,connected:false,balance:null,currency:"USD",message:provider+" API key is not configured."};
  try { const account=await read(); return {configured:true,connected:true,balance:account.balance,currency:account.currency||"USD",message:provider+" API connected."}; }
  catch(error) { return {configured:true,connected:false,balance:null,currency:"USD",message:error.status===401||error.code==="BAD_KEY" ? provider+" API key was rejected." : provider+" balance could not be verified. Check the supplier dashboard."}; }
}
module.exports=async function handler(req,res) {
  if(req.method!=="GET"&&req.method!=="POST"){res.setHeader("Allow","GET, POST");return sendJson(res,405,{ok:false,error:"Method not allowed."});}
  if(req.method==="POST"&&!sameOrigin(req)) return sendJson(res,403,{ok:false,error:"Request could not be verified."});
  try {
    if(!await requireAdmin(req,res)) return;
    const pool=getPool();
    if(req.method==="POST") {
      let body; try{body=await readJson(req);}catch{return sendJson(res,400,{ok:false,error:"Submit valid supplier funding settings."});}
      const provider=String(body.provider||"").toLowerCase(), amount=Number(body.minimumDeposit);
      if(!SUPPLIERS.has(provider)||!Number.isFinite(amount)||amount<0||amount>1000000||(amount!==0&&!Number.isSafeInteger(Math.round(amount*100))))
        return sendJson(res,400,{ok:false,error:"Enter a valid minimum deposit in USD. Use 0 if the supplier has no minimum."});
      const minor=amount===0?null:Math.round(amount*100);
      await pool.query("INSERT INTO vf_supplier_funding_settings (provider, minimum_deposit_minor, currency, updated_at) VALUES ($1,$2,'USD',NOW()) ON CONFLICT (provider) DO UPDATE SET minimum_deposit_minor=EXCLUDED.minimum_deposit_minor,updated_at=NOW()",[provider,minor]);
      return sendJson(res,200,{ok:true,provider,minimumDepositMinor:minor});
    }
    const [providers,settings]=await Promise.all([
      Promise.all([
        readOtpSupplier("grizzlysms","GrizzlySMS","GRIZZLYSMS_API_KEY",getGrizzlyBalance,getGrizzlyCatalog),
        readOtpSupplier("fivesim","5SIM","FIVESIM_API_KEY",getFiveSimBalance,getFiveSimCatalog)
      ]),
      pool.query("SELECT provider, minimum_deposit_minor FROM vf_supplier_funding_settings WHERE provider = ANY($1::text[])",[["grizzlysms","fivesim"]])
    ]);
    const minimumDeposits=Object.fromEntries(settings.rows.map(row=>[row.provider,row.minimum_deposit_minor==null?null:Number(row.minimum_deposit_minor)]));
    const cloudzy = {
      configured: Boolean(String(process.env.CLOUDZY_API_TOKEN || "").trim()),
      balance: null,
      currency: null,
      message: "Cloudzy balance is not shown because the scoped-token balance endpoint has not been verified."
    };
    return sendJson(res,200,{ok:true,updatedAt:new Date().toISOString(),providers,minimumDeposits,cloudzy});
  } catch(error) {
    console.error("[admin/suppliers]",error.code||error.message);
    return sendJson(res,503,{ok:false,error:"Supplier report is temporarily unavailable."});
  }
};
