"use strict";
const RESELLER_MIN_DEPOSIT_MINOR=1500;
async function hasActiveApiKey(userId){
  try{
    const r=await require("../../lib/auth").getPool().query("SELECT 1 FROM vf_api_keys WHERE user_id=$1 AND revoked_at IS NULL LIMIT 1",[userId]);
    return r.rowCount>0;
  }catch{return false;}
}
// Card and bank transfer first (most Nigerian customers pay this way); Flutterwave shows only the
// methods switched on for the merchant account, in this order.
const FLUTTERWAVE_METHOD_ORDER="card,banktransfer,ussd,opay,account,nqr,paga,googlepay,enaira,paypal";
const { getUsdNgnRate, usdCentsToNgnKobo } = require("../../lib/fx");
const { visitorCountry, paymentOptionsFor, zenithpayOffered } = require("../../lib/payment-options");
const { queueInvoiceEmail } = require("../../lib/customer-emails");
const { randomBytes } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { getCheckoutAmount } = require("../../lib/checkout-currency");
const { initiateSquadPayment } = require("../../lib/squad");
const { createInvoice } = require("../../lib/nowpayments");
const { flutterwaveConfigured, flutterwaveOptionsFor, initiateFlutterwavePayment } = require("../../lib/flutterwave");
const { ensureFlutterwaveSchema } = require("../../lib/flutterwave-schema");
const { initiateZenithpayPayment } = require("../../lib/zenithpay");
const { ensureZenithpaySchema } = require("../../lib/zenithpay-schema");
const { bankTransferAccount, transferCode } = require("../../lib/bank-transfer");
const { ensureBankTransferSchema } = require("../../lib/bank-transfer-schema");
const { enforceAuthRateLimit, pruneExpiredRateLimits } = require("../../lib/rate-limit");
const { validateWalletFundingAmount, validateNairaFunding, isNgnMethod } = require("../../lib/wallet-funding-rules");
const { paidCheckoutGateReason } = require("../../lib/paid-checkout-gate");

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
  if (process.env.VERCEL_ENV === "production") {
    const fundingGateReason = paidCheckoutGateReason(process.env);
    if (fundingGateReason) return sendJson(res, 503, { ok: false, error: fundingGateReason });
  }
  let body; try{body=await readJson(req);}catch{return sendJson(res,400,{ok:false,error:"Enter a valid wallet amount."});}
  try{
    const user=await getSessionUser(req);
    if(!user) return sendJson(res,401,{ok:false,error:"Please sign in to fund your wallet."});
    if (await enforceAuthRateLimit(req, res, {
      scope: "wallet-deposit", identifier: user.id, ipLimit: 30, identityLimit: 10, windowSeconds: 3600
    })) return;
    await pruneExpiredRateLimits();
    // "card" is the Squad card-only option shown to visitors outside Nigeria.
    // Only Flutterwave, direct bank transfer and crypto take new deposits. Squad and ZenithPay
    // payments already started are still confirmed by their webhooks.
    const requestedMethod=String(body.paymentMethod||"banktransfer").toLowerCase();
    const paymentMethod=requestedMethod==="card"?"flutterwave":requestedMethod;
    if(!["nowpayments","flutterwave","banktransfer"].includes(paymentMethod)) return sendJson(res,400,{ok:false,code:"PAYMENT_METHOD_RETIRED",error:"Choose a payment method: bank transfer, Flutterwave or Crypto. No wallet balance has been added."});
    if(paymentMethod==="zenithpay"&&!zenithpayOffered()){
      return sendJson(res,503,{ok:false,code:"ZENITHPAY_NOT_CONFIGURED",error:"ZenithPay bank transfer is not available. Please pay by bank transfer, Flutterwave or Crypto. No wallet balance has been added."});
    }
    const bankAccount=paymentMethod==="banktransfer"?bankTransferAccount():null;
    if(paymentMethod==="banktransfer"&&!bankAccount){
      return sendJson(res,503,{ok:false,code:"BANK_TRANSFER_OFF",error:"Bank transfer is not available right now. Please choose another payment method. No wallet balance has been added."});
    }
    if(paymentMethod==="flutterwave"&&!flutterwaveConfigured()){
      return sendJson(res,503,{ok:false,code:"FLUTTERWAVE_NOT_CONFIGURED",error:"Flutterwave payments are not available yet. Please choose another payment method. No wallet balance has been added."});
    }
    if (process.env.VERCEL_ENV === "production" && paymentMethod === "squad" &&
        String(process.env.SQUAD_ENVIRONMENT || "").trim().toLowerCase() !== "live") {
      return sendJson(res, 503, { ok: false, error: "Wallet funding is temporarily unavailable while the production payment gateway is not in LIVE mode." });
    }
    // Naira methods (Squad, Flutterwave) may send the amount in Naira (amountNgnKobo, worth at least $1);
    // the wallet is then credited with its dollar value at today's rate. Crypto sends dollars (minimum $5).
    const nairaKobo = isNgnMethod(paymentMethod) && body.amountNgnKobo != null ? Number(body.amountNgnKobo) : null;
    let walletAmountMinor = Number(body.amountUsdCents);
    if (nairaKobo == null) {
      const fundingValidation = validateWalletFundingAmount(walletAmountMinor, paymentMethod);
      if (!fundingValidation.ok) {
        return sendJson(res, 400, {
          ok: false,
          error: fundingValidation.message,
          minimumAmountMinor: fundingValidation.minimumAmountMinor
        });
      }
    }
    // Naira charge for this deposit: exactly the Naira entered, or the dollar amount converted at today's rate.
    // Either way the wallet credit must be at least $1 and the wallet credit at most $1,000.
    const nairaCheckout=rate=>{
      if(nairaKobo!=null){
        const v=validateNairaFunding(nairaKobo,rate);
        if(!v.ok) return {error:v.message};
        return {currency:"NGN",amountMinor:nairaKobo,usdAmountMinor:v.walletAmountMinor,usdNgnRate:rate};
      }
      const kobo=usdCentsToNgnKobo(walletAmountMinor,rate);
      if(walletAmountMinor<100) return {error:"The minimum deposit is $1."};
      return {currency:"NGN",amountMinor:kobo,usdAmountMinor:walletAmountMinor,usdNgnRate:rate};
    };
    const squadOptions=paymentOptionsFor(visitorCountry(req));
    if(paymentMethod==="squad"&&squadOptions.squadPaused){
      return sendJson(res,503,{ok:false,code:"SQUAD_PAUSED",error:"Card and bank payments are coming soon. Please fund your wallet with Crypto for now. No wallet balance has been added."});
    }
    let checkout={currency:"USD",amountMinor:walletAmountMinor};
    if(paymentMethod==="flutterwave"||paymentMethod==="zenithpay"||paymentMethod==="banktransfer"){
      // Flutterwave, ZenithPay and direct bank transfer are charged in Naira at today's rate (same rate as Squad); the wallet is credited in USD.
      let fx;
      try{fx=await getUsdNgnRate();}
      catch(error){
        console.error("[wallet/deposit/fx]",error.code||"FX_RATE_UNAVAILABLE");
        return sendJson(res,503,{ok:false,error:"Naira payments are temporarily unavailable. Please try again shortly or pay with crypto. No wallet balance has been added."});
      }
      checkout=nairaCheckout(fx.rate);
      if(checkout.error) return sendJson(res,400,{ok:false,error:checkout.error});
      walletAmountMinor=checkout.usdAmountMinor;
    }
    if(paymentMethod==="squad"){
      const selectedCountryCode=String(body.countryCode||"").trim().toUpperCase();
      const profile=selectedCountryCode ? null : await getCustomerBillingProfile(user.id);
      const countryCode=selectedCountryCode || String(profile?.country_code||"").trim().toUpperCase();
      if(!/^[A-Z]{2}$/.test(countryCode)){
        const error=new Error("Choose the country you are paying from.");
        error.code="CHECKOUT_BILLING_COUNTRY_REQUIRED";
        throw error;
      }
      // Squad payments are charged in Naira (the Squad account settles in NGN);
      // the wallet is still credited in USD. Visitors outside Nigeria (by IP)
      // can pay by card only; card payments from abroad are converted by the bank.
      {
        let fx;
        try{fx=await getUsdNgnRate();}
        catch(error){
          console.error("[wallet/deposit/fx]",error.code||"FX_RATE_UNAVAILABLE");
          return sendJson(res,503,{ok:false,error:"Naira payments are temporarily unavailable. Please try again shortly or pay with crypto. No wallet balance has been added."});
        }
        checkout=nairaCheckout(fx.rate);
        if(checkout.error) return sendJson(res,400,{ok:false,error:checkout.error});
        walletAmountMinor=checkout.usdAmountMinor;
      }
    }
    // Resellers (accounts with an active API key) top up at least $15 at a time.
    if(walletAmountMinor<RESELLER_MIN_DEPOSIT_MINOR&&await hasActiveApiKey(user.id)){
      return sendJson(res,400,{ok:false,code:"RESELLER_MINIMUM",minimumUsdCents:RESELLER_MIN_DEPOSIT_MINOR,error:"Reseller accounts top up at least $15 at a time. No wallet balance has been added."});
    }
    const paymentReference="VFWALLET_"+randomBytes(12).toString("hex").toUpperCase();
    const base=require("../../lib/public-url").publicAppUrl();
    const callbackUrl=base+"/payment-return.html?paymentReference="+encodeURIComponent(paymentReference);
    const pool=getPool();
    if(paymentMethod==="flutterwave") await ensureFlutterwaveSchema(pool);
    if(paymentMethod==="zenithpay") await ensureZenithpaySchema(pool);
    if(paymentMethod==="banktransfer") await ensureBankTransferSchema(pool);
    await pool.query(
      "INSERT INTO vf_wallet_topups (user_id,payment_reference,payment_currency,payment_amount_minor,wallet_amount_minor,status,provider) VALUES ($1,$2,$3,$4,$5,'initiated',$6)",
      [user.id,paymentReference,checkout.currency,checkout.amountMinor,walletAmountMinor,paymentMethod]
    );
    if(paymentMethod==="banktransfer"){
      // Our own account: nothing to start with a provider. The customer is shown the account, amount and code.
      const code=transferCode();
      const checkoutUrl=base+"/pay-transfer.html?ref="+encodeURIComponent(paymentReference);
      await pool.query("UPDATE vf_wallet_topups SET checkout_url=$2,status='pending',transaction_reference=$3,provider_response=$4::jsonb,updated_at=NOW() WHERE payment_reference=$1",
        [paymentReference,checkoutUrl,code,JSON.stringify({provider:"banktransfer",usdNgnRate:checkout.usdNgnRate||null,ipCountry:squadOptions.country,bankTransfer:{...bankAccount}})]);
      queueInvoiceEmail(user,{reference:paymentReference,walletAmountMinor,paymentAmountMinor:checkout.amountMinor,paymentCurrency:checkout.currency,method:paymentMethod,payUrl:checkoutUrl});
      return sendJson(res,200,{ok:true,checkoutUrl,paymentReference,walletAmountMinor,paymentAmountMinor:checkout.amountMinor,currency:checkout.currency,provider:paymentMethod,note:"Your wallet is credited once the transfer is confirmed."});
    }
    try{
      let initialized;
      if(paymentMethod==="nowpayments"){
        initialized=await createInvoice({amountMinor:walletAmountMinor,orderId:paymentReference,description:"VerifyFlow wallet deposit",successUrl:callbackUrl});
      }else if(paymentMethod==="zenithpay"){
        // The order is created with our reference as the idempotency key, so a retried request cannot open a second account.
        initialized=await initiateZenithpayPayment({
          email:user.email, amountKobo:checkout.amountMinor, reference:paymentReference,
          callbackUrl:base+"/api/payments/zenithpay-webhook", customerId:user.id
        });
      }else if(paymentMethod==="flutterwave"){
        initialized=await initiateFlutterwavePayment({
          email:user.email, customerName:user.full_name, amountMinor:checkout.amountMinor, currency:checkout.currency,
          reference:paymentReference, redirectUrl:callbackUrl, paymentOptions:FLUTTERWAVE_METHOD_ORDER,
          meta:{type:"wallet_deposit",userId:String(user.id),walletAmountMinor}
        });
      }else{
        initialized=await initiateSquadPayment({
          email:user.email, customerName:user.full_name, amountMinor:checkout.amountMinor,
          currency:checkout.currency, reference:paymentReference, callbackUrl, channels:squadOptions.squadChannels,
          metadata:{type:"wallet_deposit",userId:user.id,walletAmountMinor}
        });
      }
      const checkoutUrl=initialized.invoiceUrl||initialized.checkoutUrl;
      await pool.query("UPDATE vf_wallet_topups SET checkout_url=$2,status='pending',transaction_reference=$3,provider_response=$4::jsonb,updated_at=NOW() WHERE payment_reference=$1",
        [paymentReference,checkoutUrl,paymentMethod==="nowpayments"?initialized.invoiceId:paymentMethod==="zenithpay"?initialized.orderNo:null,JSON.stringify({provider:paymentMethod,environment:paymentMethod==="squad"?(process.env.SQUAD_ENVIRONMENT||"sandbox"):paymentMethod==="flutterwave"||paymentMethod==="zenithpay"?"live":null,usdNgnRate:checkout.usdNgnRate||null,ipCountry:squadOptions.country,channels:paymentMethod==="squad"?squadOptions.squadChannels:paymentMethod==="flutterwave"?flutterwaveOptionsFor(squadOptions.nigeria):null,...(paymentMethod==="zenithpay"?{zenithpay:{orderId:initialized.orderId,statusUrl:initialized.statusUrl,bankName:initialized.bankName}}:{})})]);
      queueInvoiceEmail(user,{reference:paymentReference,walletAmountMinor,paymentAmountMinor:checkout.amountMinor,paymentCurrency:checkout.currency,method:paymentMethod,payUrl:checkoutUrl});
      return sendJson(res,200,{ok:true,checkoutUrl,paymentReference,walletAmountMinor,paymentAmountMinor:checkout.amountMinor,currency:checkout.currency,provider:paymentMethod,note:"Wallet funds are credited only after the provider payment is verified."});
    }catch(error){
      await pool.query("UPDATE vf_wallet_topups SET status='failed',provider_status='INITIALIZATION_FAILED',updated_at=NOW() WHERE payment_reference=$1",[paymentReference]).catch(()=>{});
      console.error("[wallet/deposit/"+paymentMethod+"]", { code:error.code||"PAYMENT_INITIATION_FAILED", status:error.status||null, providerCode:error.providerCode||null, providerMessage:error.providerMessage||"No provider response details" });
      // Squad refuses all payments until the merchant account is approved for live payments.
      if(paymentMethod==="squad"&&/unauthori[sz]ed to initiate/i.test(String(error.providerMessage||""))){
        return sendJson(res,503,{ok:false,code:"SQUAD_MERCHANT_NOT_ENABLED",error:"Card and bank payments are temporarily unavailable. Please fund your wallet with Crypto for now. No wallet balance has been added."});
      }
      return sendJson(res,502,{ok:false,error:"The selected payment provider could not start wallet funding. No wallet balance has been added."});
    }
  }catch(error){
    console.error("[wallet/deposit]",error.code||error.message);
    const messages={
      CHECKOUT_BILLING_COUNTRY_REQUIRED:"Choose the country you are paying from in the wallet funding form.",
      SQUAD_CONFIG_MISSING:"Squad payment credentials are not configured in Vercel.",
      FLUTTERWAVE_CONFIG_MISSING:"Flutterwave payment credentials are not configured in Vercel.",
      ZENITHPAY_CONFIG_MISSING:"ZenithPay payment credentials are not configured in Vercel."
    };
    return sendJson(res,error.code==="CHECKOUT_BILLING_COUNTRY_REQUIRED"?400:503,{ok:false,error:messages[error.code]||"Wallet funding is temporarily unavailable."});
  }
};
