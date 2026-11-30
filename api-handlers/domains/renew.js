"use strict";

const { randomBytes, randomUUID } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { ensureWalletAccount, postWalletTransaction } = require("../../lib/wallet");
const { calculateVat } = require("../../lib/vat");
const namesilo = require("../../lib/namesilo");
const { queueOrderEmail } = require("../../lib/customer-emails");

function clean(value, max) { return String(value || "").trim().replace(/\s+/g, " ").slice(0, max); }
function validDomain(value) {
  const domain = clean(value, 253).toLowerCase();
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? domain : "";
}
function expiryDate(value) {
  const raw = clean(value, 40);
  if (!raw) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(raw + "T23:59:59.000Z")
    : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}
function findPrice(prices, domain) {
  return prices.filter(item => domain.endsWith(item.tld)).sort((a, b) => b.tld.length - a.tld.length)[0] || null;
}
function responseError(res, status, message) {
  return sendJson(res,status,{ok:false,error:message});
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return responseError(res,405,"Method not allowed."); }
  if (!sameOrigin(req)) return responseError(res,403,"Request could not be verified.");
  if (process.env.VERCEL_ENV === "preview") return responseError(res,503,"Domain renewal is available only on the live VerifyFlow website.");
  if (process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") {
    return responseError(res,503,"Domain renewals are temporarily paused while VerifyFlow completes live payment and registrar launch checks.");
  }
  let body;
  try { body = await readJson(req); } catch { return responseError(res,400,"Please submit valid domain renewal details."); }

  let orderId = null, orderNumber = null, paymentMinor = 0, domain = "", user = null;
  let renewalAccepted = false, renewalCompleted = false, confirmedExpiry = null;
  try {
    user = await getSessionUser(req);
    if (!user) return responseError(res,401,"Please sign in before renewing a domain.");
    if (!namesilo.configured()) return responseError(res,503,"NameSilo is not configured.");
    domain = validDomain(body.domain);
    const years = Number(body.years || 1);
    const checkoutKey = String(body.checkoutKey || "");
    // Start with one-year renewal only until multi-year renewal pricing is quoted by NameSilo.
    if (!domain || years !== 1 || !/^[A-Za-z0-9_-]{20,80}$/.test(checkoutKey)) {
      return responseError(res,400,"Enter a valid domain and choose a one-year renewal term.");
    }

    const pool = getPool();
    const ownership = await pool.query(
      "SELECT id,status,product_type FROM vf_orders " +
      "WHERE user_id=$1 AND provider='namesilo' AND status='completed' " +
      "AND product_type IN ('domain_registration','domain_transfer') " +
      "AND LOWER(metadata#>>'{checkout,productSnapshot,domain}')=$2 " +
      "ORDER BY created_at DESC LIMIT 1",
      [user.id,domain]
    );
    if (!ownership.rowCount) return responseError(res,403,"This domain is not recorded as a completed NameSilo registration or transfer in your VerifyFlow account.");

    const [info, prices] = await Promise.all([
      namesilo.getDomainInfo(domain),
      namesilo.getPrices()
    ]);
    const expiry = expiryDate(info?.expires);
    const registrarStatus = String(info?.status || "").trim().toLowerCase();
    if (!expiry || !registrarStatus) {
      return responseError(res,503,"NameSilo did not return a verifiable domain status and expiration date. Renewal is paused for safety.");
    }
    if (registrarStatus.includes("expired") || expiry.getTime() <= Date.now() + 48 * 60 * 60 * 1000) {
      return responseError(res,409,"This domain is expired or too close to expiration for automated renewal. Contact support so restoration fees and registry status can be checked first.");
    }
    const price = findPrice(prices,domain);
    if (!price || !(Number(price.renewalUsd) > 0)) {
      return responseError(res,503,"NameSilo has not returned a reliable renewal price for this domain extension.");
    }
    const supplierPriceCents = Math.ceil(Number(price.renewalUsd) * 100);
    const markup = Number(process.env.NAMESILO_RETAIL_MARKUP_PERCENT || 20);
    if (!Number.isFinite(markup) || markup < 0 || markup > 200) {
      return responseError(res,503,"Domain renewal pricing is temporarily unavailable.");
    }
    const salePriceCents = Math.ceil(supplierPriceCents * (1 + markup / 100));
    const tax = calculateVat(salePriceCents);
    paymentMinor = tax.totalUsdMinor;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT id,order_number,status FROM vf_orders WHERE user_id=$1 AND checkout_key=$2 LIMIT 1 FOR UPDATE",
        [user.id,checkoutKey]
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        await client.query("COMMIT");
        return sendJson(res,200,{ok:true,reused:true,orderId:row.id,orderNumber:row.order_number,status:row.status,
          message:"This renewal checkout already exists. Check your order status; VerifyFlow will not submit another renewal."});
      }
      await ensureWalletAccount(client,user.id);
      const wallet = await client.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE",[user.id]);
      if (Number(wallet.rows[0]?.balance_minor || 0) < paymentMinor) {
        await client.query("ROLLBACK");
        return responseError(res,402,"Your VerifyFlow USD wallet balance is insufficient for this domain renewal.");
      }
      orderId = randomUUID();
      orderNumber = "VF-" + randomBytes(6).toString("hex").toUpperCase();
      const paymentReference = "VFDRE_" + randomBytes(12).toString("hex").toUpperCase();
      const metadata = {
        platform:"Domain Renewals",
        checkout:{
          productSnapshot:{platform:"Domain Renewals",domain,years,previousExpiry:expiry.toISOString()},
          supplierInput:{domain,years},supplierPriceCents,supplierCurrency:"USD",
          retailPriceCents:salePriceCents,retailTotalCents:paymentMinor,
          paymentMethod:"wallet",walletPaid:true,currency:"USD",
          vatRate:tax.rate,vatAmountMinor:tax.vatMinor
        }
      };
      await client.query(
        "INSERT INTO vf_orders (id,user_id,order_number,provider,product_type,product_name,status,currency,subtotal_minor,total_minor,idempotency_key,checkout_key,metadata) VALUES ($1,$2,$3,'namesilo','domain_renewal',$4,'paid','USD',$5,$6,$7,$8,$9::jsonb)",
        [orderId,user.id,orderNumber,domain,salePriceCents,paymentMinor,"vf-order-"+orderId.replace(/-/g,""),checkoutKey,JSON.stringify(metadata)]
      );
      await client.query(
        "INSERT INTO vf_payments (order_id,payment_reference,currency,amount_minor,status,provider,verified_at) VALUES ($1,$2,'USD',$3,'paid','wallet',NOW())",
        [orderId,paymentReference,paymentMinor]
      );
      await postWalletTransaction(client,{
        userId:user.id,amountMinor:-paymentMinor,type:"purchase",referenceType:"wallet_order",referenceId:orderId,
        description:"Domain renewal: "+domain,metadata:{orderId,orderNumber,subtotalMinor:salePriceCents,vatMinor:tax.vatMinor}
      });
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_payment_confirmed','Domain renewal paid from VerifyFlow wallet balance.',$2::jsonb)",
        [orderId,JSON.stringify({domain,years,amountMinor:paymentMinor,currency:"USD"})]
      );
      await client.query("COMMIT");
    } catch(error) {
      await client.query("ROLLBACK").catch(()=>{});
      throw error;
    } finally { client.release(); }
    queueOrderEmail(orderId,"confirmed");

    try {
      const renewal = await namesilo.renewDomain({domain,years});
      renewalAccepted = true;
      const after = await namesilo.getDomainInfo(domain);
      const newExpiry = expiryDate(after?.expires);
      confirmedExpiry = newExpiry;
      const amount = Number(renewal?.order_amount);
      const amountMismatch = Number.isFinite(amount) && amount > 0 && Math.ceil(amount * 100) !== supplierPriceCents;
      if (!newExpiry || newExpiry.getTime() <= expiry.getTime()) {
        await pool.query(
          "UPDATE vf_orders SET status='processing',supplier_order_id=$2,metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,domain,JSON.stringify({status:"unknown",supplierStatus:"renewal_submitted",serviceData:{domain,status:"awaiting_confirmation",previousExpiry:expiry.toISOString(),supplierOrderAmount:amountMismatch?amount:null}})]
        );
        await pool.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'domain_renewal_reconciliation_required','NameSilo accepted the renewal request, but the new expiration date could not be confirmed.',$2::jsonb)",
          [orderId,JSON.stringify({domain,previousExpiry:expiry.toISOString(),newExpiry:newExpiry?.toISOString()||null,amountMismatch})]
        );
        return sendJson(res,202,{ok:true,orderId,orderNumber,domain,status:"processing",
          message:"NameSilo accepted the renewal request, but the new expiration date needs confirmation. Check your orders; do not submit another renewal."});
      }
      await pool.query(
        "UPDATE vf_orders SET status='completed',supplier_order_id=$2,metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1",
        [orderId,domain,JSON.stringify({status:"completed",supplierStatus:"renewed",serviceData:{domain,years,status:"completed",previousExpiry:expiry.toISOString(),expiresAt:newExpiry.toISOString(),renewedAt:new Date().toISOString(),supplierAmountMismatch:amountMismatch}})]
      );
      renewalCompleted = true;
      queueOrderEmail(orderId,"completed");
      await pool.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'domain_renewal_completed','NameSilo confirmed the domain expiration date was extended.',$2::jsonb)",
        [orderId,JSON.stringify({domain,previousExpiry:expiry.toISOString(),expiresAt:newExpiry.toISOString(),amountMismatch})]
      );
      return sendJson(res,200,{ok:true,orderId,orderNumber,domain,status:"completed",expiresAt:newExpiry.toISOString(),
        message:amountMismatch?"The domain renewal is confirmed. NameSilo's supplier amount differed from the catalogue estimate and is flagged for support reconciliation.":"Your domain renewal is confirmed by NameSilo."});
    } catch(error) {
      if (renewalCompleted) {
        return sendJson(res,200,{ok:true,orderId,orderNumber,domain,status:"completed",
          expiresAt:confirmedExpiry?.toISOString()||null,
          message:"NameSilo confirmed the domain renewal. The account order is marked complete; the final event log update may need support review."});
      }
      if (renewalAccepted || namesilo.isOutcomeUnknown(error)) {
        await pool.query(
          "UPDATE vf_orders SET status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,JSON.stringify({status:"unknown",supplierStatus:"outcome_unknown",serviceData:{domain,status:"awaiting_confirmation",previousExpiry:expiry.toISOString()}})]
        );
        await pool.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'fulfilment_unknown','NameSilo renewal outcome is being reconciled. Do not submit another renewal.',$2::jsonb)",
          [orderId,JSON.stringify({domain,code:error.code||"NAMESILO_UNKNOWN"})]
        );
        return sendJson(res,202,{ok:true,orderId,orderNumber,domain,status:"processing",
          message:"Payment received. NameSilo's renewal outcome is being reconciled. Do not submit another renewal."});
      }
      const refundClient=await pool.connect();
      try {
        await refundClient.query("BEGIN");
        const refund=await postWalletTransaction(refundClient,{
          userId:user.id,amountMinor:paymentMinor,type:"refund",referenceType:"order_refund",referenceId:orderId,
          description:"Refund: domain renewal failed",metadata:{orderId,reason:error.code||"NAMESILO_RENEWAL_FAILED"}
        });
        await refundClient.query(
          "UPDATE vf_orders SET status='failed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,JSON.stringify({status:"failed",supplierStatus:"renewal_rejected",serviceData:{domain,status:"failed"}})]
        );
        await refundClient.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_refund_credited','NameSilo rejected the renewal. The payment has been returned to your wallet.',$2::jsonb)",
          [orderId,JSON.stringify({domain,refunded:refund.applied,amountMinor:paymentMinor,currency:"USD"})]
        );
        await refundClient.query("COMMIT");
        if (refund.applied) queueOrderEmail(orderId,"refunded",{refundMinor:paymentMinor});
      } catch(refundError) { await refundClient.query("ROLLBACK").catch(()=>{}); throw refundError; }
      finally { refundClient.release(); }
      return sendJson(res,502,{ok:false,error:"NameSilo rejected the renewal. Your wallet refund was processed.",orderNumber});
    }
  } catch(error) {
    console.error("[domains/renew]",error.code||error.message);
    return responseError(res,503,"Domain renewal could not be completed. Check your orders before retrying.");
  }
};
