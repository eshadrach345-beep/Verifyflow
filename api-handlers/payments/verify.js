"use strict";
const { getPool,getSessionUser,sendJson,readJson,sameOrigin }=require("../../lib/auth");
const { verifyAndApplySquadPayment }=require("../../lib/squad-payment-service");
const { verifyAndApplyFlutterwavePayment }=require("../../lib/flutterwave-payment-service");
const { verifyAndApplyZenithpayPayment }=require("../../lib/zenithpay-payment-service");

module.exports=async function handler(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return sendJson(res,405,{ok:false,error:"Method not allowed."});}
 if(!sameOrigin(req)) return sendJson(res,403,{ok:false,error:"Request could not be verified."});
 if(process.env.VERCEL_ENV==="preview") return sendJson(res,503,{ok:false,error:"Payment verification is available only on the live VerifyFlow website."});
 let body;try{body=await readJson(req);}catch{return sendJson(res,400,{ok:false,error:"Please submit a valid request."});}
 const ref=String(body.paymentReference||"").trim();
 if(!/^(?:VF_[A-F0-9]{24}|VFWALLET_[A-F0-9]{24})$/.test(ref))
  return sendJson(res,400,{ok:false,error:"The payment reference is invalid."});
 try{
  const user=await getSessionUser(req);
  if(!user)return sendJson(res,401,{ok:false,error:"Please sign in to verify this payment."});
  if(ref.startsWith("VFWALLET_")){
   const found=await getPool().query("SELECT payment_reference,provider,status AS payment_status,provider_status FROM vf_wallet_topups WHERE payment_reference=$1 AND user_id=$2 LIMIT 1",[ref,user.id]);
   if(!found.rowCount)return sendJson(res,404,{ok:false,error:"This wallet deposit could not be found in your account."});
   if(found.rows[0].provider==="nowpayments"){
    if(found.rows[0].payment_status==="pending"){
     // The final crypto notification may have been missed: ask NOWPayments directly.
     try{
      const hint=String(body.providerPaymentId||"").trim();
      const applied=await require("../../lib/nowpayments-recheck").recheckTopup(ref,/^\d{4,20}$/.test(hint)?hint:"");
      if(applied){const again=await getPool().query("SELECT status AS payment_status,provider_status FROM vf_wallet_topups WHERE payment_reference=$1",[ref]);Object.assign(found.rows[0],again.rows[0]);}
     }catch(error){console.error("[payments/verify/nowpayments-recheck]",error.code||error.message);}
    }
    const account=await getPool().query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1",[user.id]);
    return sendJson(res,200,{ok:true,payment:{paymentReference:ref,status:found.rows[0].payment_status,providerStatus:found.rows[0].provider_status},wallet:{balanceMinor:Number(account.rows[0]?.balance_minor||0),currency:"USD"}});
   }
   if(found.rows[0].provider==="zenithpay"){
    const result=await verifyAndApplyZenithpayPayment(ref);
    return sendJson(res,200,{ok:true,payment:result,wallet:{balanceMinor:result.walletBalanceMinor,currency:"USD"}});
   }
   if(found.rows[0].provider==="flutterwave"){
    const result=await verifyAndApplyFlutterwavePayment(ref);
    return sendJson(res,200,{ok:true,payment:result,wallet:{balanceMinor:result.walletBalanceMinor,currency:"USD"}});
   }
   if(found.rows[0].provider!=="squad")return sendJson(res,409,{ok:false,error:"This payment cannot be verified through the active checkout gateway."});
   const result=await verifyAndApplySquadPayment(ref);
   return sendJson(res,200,{ok:true,payment:result,wallet:result.walletBalanceMinor==null?undefined:{balanceMinor:result.walletBalanceMinor,currency:"USD"}});
  }
  const owned=await getPool().query(
   "SELECT p.payment_reference,p.provider,p.status AS payment_status,p.provider_status FROM vf_payments p JOIN vf_orders o ON o.id=p.order_id WHERE p.payment_reference=$1 AND o.user_id=$2 LIMIT 1",[ref,user.id]);
  if(!owned.rowCount)return sendJson(res,404,{ok:false,error:"This payment could not be found in your account."});
  if(owned.rows[0].provider==="nowpayments")return sendJson(res,200,{ok:true,payment:{paymentReference:ref,status:owned.rows[0].payment_status,providerStatus:owned.rows[0].provider_status}});
  if(owned.rows[0].provider!=="squad")return sendJson(res,409,{ok:false,error:"This payment cannot be verified through the active checkout gateway."});
  const result=await verifyAndApplySquadPayment(ref);
  return sendJson(res,200,{ok:true,payment:result});
 }catch(error){
  console.error("[payments/verify]",error.code||error.message);
  if(error.code==="PAYMENT_NOT_FOUND")return sendJson(res,404,{ok:false,error:"This payment could not be found."});
  return sendJson(res,502,{ok:false,error:"We could not confirm the payment with its provider yet. Please refresh in a moment."});
 }
};
