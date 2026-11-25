"use strict";
const { randomBytes } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { getCheckoutAmount } = require("../../lib/checkout-currency");
const { initiateSquadPayment } = require("../../lib/squad");
const { createInvoice } = require("../../lib/nowpayments");
const { enforceAuthRateLimit, pruneExpiredRateLimits } = require("../../lib/rate-limit");

async function getCustomerBillingProfile(userId) {
  const result = await getPool().query(
    "SELECT country_code FROM vf_customer_profiles WHERE user_id=$1 LIMIT 1",
    [userId]
  );
  return result.rows[0] || null;
}

module.exports = async function handler(req,res) {
  if(req.method!=="POST"){res.setHeader("Allow","POST");return sendJson(res,405,{ok:false,error:"Method not allowed."});}
  if(!sameOrigin(req)) return sendJson(res,403,{ok:false,error:"Request could not be verified."});
  // Preview deployments share production database credentials; never initiate real wallet payments there.
  if(process.env.VERCEL_ENV==="preview") return sendJson(res,503,{ok:false,error:"Wallet funding is available only on the live VerifyFlow website."});
  if (process.env.VERCEL_ENV === "production" && process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") {
    return sendJson(res, 503, { ok: false, error: "Wallet funding is temporarily paused until VerifyFlow finishes live payment and supplier verification." });
  }
  let body; try{body=await readJson(req);}catch{return sendJson(res,400,{ok:false,error:"Enter a valid wallet amount."});}
  try{
    const user=await getSessionUser(req);
    if(!user) return sendJson(res,401,{ok:false,error:"Please sign in to fund your wallet."});
    if (await enforceAuthRateLimit(req, res, {
      scope: "wallet-deposit", identifier: user.id, ipLimit: 30, identityLimit: 10, windowSeconds: 3600
    })) return;
    await pruneExpiredRateLimits();
    const paymentMethod=String(body.paymentMethod||"squad").toLowerCase();
    if(!["squad","nowpayments"].includes(paymentMethod)) return sendJson(res,400,{ok:false,error:"Choose Squad or Crypto as your payment method."});
    if (process.env.VERCEL_ENV === "production" && paymentMethod === "squad" &&
        String(process.env.SQUAD_ENVIRONMENT || "").trim().toLowerCase() !== "live") {
      return sendJson(res, 503, { ok: false, error: "Wallet funding is temporarily unavailable while the production payment gateway is not in LIVE mode." });
    }
    const walletAmountMinor=Number(body.amountUsdCents);
    if(!Number.isSafeInteger(walletAmountMinor)||walletAmountMinor<500||walletAmountMinor>100000)
      return sendJson(res,400,{ok:false,error:"Wallet funding must be between $5 and $1,000 per deposit."});
    let checkout={currency:"USD",amountMinor:walletAmountMinor};
    if(paymentMethod==="squad"){
      const selectedCountryCode=String(body.countryCode||"").trim().toUpperCase();
      const profile=selectedCountryCode ? null : await getCustomerBillingProfile(user.id);
      const countryCode=selectedCountryCode || String(profile?.country_code||"").trim().toUpperCase();
      if(!/^[A-Z]{2}$/.test(countryCode)){
        const error=new Error("Choose the country you are paying from.");
        error.code="CHECKOUT_BILLING_COUNTRY_REQUIRED";
        throw error;
      }
      const billingCountry=countryCode==="NG"?"Nigeria":countryCode;
      checkout=getCheckoutAmount(walletAmountMinor,billingCountry);
    }
    if(paymentMethod==="squad" && checkout.currency!=="NGN") return sendJson(res,503,{ok:false,error:"Squad wallet deposits currently require NGN checkout conversion."});
    const paymentReference="VFWALLET_"+randomBytes(12).toString("hex").toUpperCase();
    const base=(process.env.PUBLIC_APP_URL||"https://verifyflow.us.ci").replace(/\/+$/,"");
    const callbackUrl=base+"/payment-return.html?paymentReference="+encodeURIComponent(paymentReference);
    const pool=getPool();
    await pool.query(
      "INSERT INTO vf_wallet_topups (user_id,payment_reference,payment_currency,payment_amount_minor,wallet_amount_minor,status,provider) VALUES ($1,$2,$3,$4,$5,'initiated',$6)",
      [user.id,paymentReference,checkout.currency,checkout.amountMinor,walletAmountMinor,paymentMethod]
    );
    try{
      let initialized;
      if(paymentMethod==="nowpayments"){
        initialized=await createInvoice({amountMinor:walletAmountMinor,orderId:paymentReference,description:"VerifyFlow wallet deposit",successUrl:callbackUrl});
      }else{
        initialized=await initiateSquadPayment({
          email:user.email, customerName:user.full_name, amountMinor:checkout.amountMinor,
          currency:checkout.currency, reference:paymentReference, callbackUrl,
          metadata:{type:"wallet_deposit",userId:user.id,walletAmountMinor}
        });
      }
      const checkoutUrl=initialized.invoiceUrl||initialized.checkoutUrl;
      await pool.query("UPDATE vf_wallet_topups SET checkout_url=$2,status='pending',transaction_reference=$3,provider_response=$4::jsonb,updated_at=NOW() WHERE payment_reference=$1",
        [paymentReference,checkoutUrl,paymentMethod==="nowpayments"?initialized.invoiceId:null,JSON.stringify({provider:paymentMethod,environment:process.env.SQUAD_ENVIRONMENT||"sandbox"})]);
      return sendJson(res,200,{ok:true,checkoutUrl,paymentReference,walletAmountMinor,paymentAmountMinor:checkout.amountMinor,currency:checkout.currency,usdNgnRate:checkout.usdNgnRate,provider:paymentMethod,note:"Wallet funds are credited only after the provider payment is verified."});
    }catch(error){
      await pool.query("UPDATE vf_wallet_topups SET status='failed',provider_status='INITIALIZATION_FAILED',updated_at=NOW() WHERE payment_reference=$1",[paymentReference]).catch(()=>{});
      console.error("[wallet/deposit/"+paymentMethod+"]", { code:error.code||"PAYMENT_INITIATION_FAILED", status:error.status||null, providerCode:error.providerCode||null, providerMessage:error.providerMessage||"No provider response details" });
      return sendJson(res,502,{ok:false,error:"The selected payment provider could not start wallet funding. No wallet balance has been added."});
    }
  }catch(error){
    console.error("[wallet/deposit]",error.code||error.message);
    const messages={
      CHECKOUT_BILLING_COUNTRY_REQUIRED:"Choose the country you are paying from in the wallet funding form.",
      CHECKOUT_INTERNATIONAL_CURRENCY_DISABLED:"Squad international USD checkout is not enabled for this merchant account yet. Choose Crypto or contact support.",
      CHECKOUT_EXCHANGE_RATE_MISSING:"Local NGN wallet funding is not configured yet. Please contact support.",
      CHECKOUT_EXCHANGE_RATE_INVALID:"The local checkout exchange rate is invalid. Please contact support.",
      SQUAD_CONFIG_MISSING:"Squad sandbox credentials are not configured in Vercel yet."
    };
    return sendJson(res,503,{ok:false,error:messages[error.code]||"Wallet funding is temporarily unavailable."});
  }
};
