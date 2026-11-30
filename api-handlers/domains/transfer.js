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
function bucketDomains(value) {
  const rows = value == null ? [] : Array.isArray(value) ? value : [value];
  return rows.flatMap(item => {
    if (typeof item === "string") return [item.toLowerCase()];
    if (item && typeof item === "object") {
      const domain = item.domain || item.name || item.value;
      return domain ? [String(domain).toLowerCase()] : [];
    }
    return [];
  });
}
function findPrice(prices, domain) {
  return prices.filter(item => domain.endsWith(item.tld)).sort((a, b) => b.tld.length - a.tld.length)[0] || null;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Domain transfer is available only on the live VerifyFlow website." });
  if (process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") {
    return sendJson(res, 503, { ok: false, error: "Domain transfers are temporarily paused while VerifyFlow completes live payment and registrar launch checks." });
  }
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Please submit valid domain transfer details." }); }

  let orderId = null, orderNumber = null, paymentMinor = 0, domain = "";
  let user = null;
  try {
    user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in before transferring a domain." });
    if (!namesilo.configured()) return sendJson(res, 503, { ok: false, error: "NameSilo is not configured." });
    domain = validDomain(body.domain);
    const extension = domain.split(".").pop();
    if (["us", "ca", "eu"].includes(extension)) return sendJson(res, 400, { ok: false, error: "This domain extension is not yet supported for VerifyFlow transfers." });
    const authCode = String(body.authCode || "").trim();
    const checkoutKey = String(body.checkoutKey || "");
    if (!domain || !authCode || authCode.length > 256 || /[\r\n]/.test(authCode) ||
        !/^[A-Za-z0-9_-]{20,80}$/.test(checkoutKey)) {
      return sendJson(res, 400, { ok: false, error: "Enter a valid domain, transfer authorization code and checkout reference." });
    }

    const [availability, prices] = await Promise.all([
      namesilo.checkTransferAvailability(domain),
      namesilo.getPrices()
    ]);
    const available = bucketDomains(availability?.available).includes(domain);
    if (!available) return sendJson(res, 409, { ok: false, error: "NameSilo does not currently report this domain as eligible for transfer. Check that it is unlocked and the authorization code is current." });
    const price = findPrice(prices, domain);
    if (!price || !(Number(price.transferUsd) > 0)) {
      return sendJson(res, 503, { ok: false, error: "NameSilo has not returned a reliable transfer price for this domain extension." });
    }
    const supplierPriceCents = Math.ceil(Number(price.transferUsd) * 100);
    const markup = Number(process.env.NAMESILO_RETAIL_MARKUP_PERCENT || 20);
    if (!Number.isFinite(markup) || markup < 0 || markup > 200) return sendJson(res, 503, { ok: false, error: "Domain pricing is temporarily unavailable." });
    const salePriceCents = Math.ceil(supplierPriceCents * (1 + markup / 100));
    const tax = calculateVat(salePriceCents);
    paymentMinor = tax.totalUsdMinor;

    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT id,order_number,status FROM vf_orders WHERE user_id=$1 AND checkout_key=$2 LIMIT 1 FOR UPDATE",
        [user.id, checkoutKey]
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        await client.query("COMMIT");
        return sendJson(res, 200, {
          ok: true, reused: true, orderId: row.id, orderNumber: row.order_number, status: row.status,
          message: "This transfer checkout already exists. Check your order status; VerifyFlow will not submit a second transfer."
        });
      }
      await ensureWalletAccount(client, user.id);
      const wallet = await client.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE", [user.id]);
      if (Number(wallet.rows[0]?.balance_minor || 0) < paymentMinor) {
        await client.query("ROLLBACK");
        return sendJson(res, 402, { ok: false, error: "Your VerifyFlow USD wallet balance is insufficient for this transfer." });
      }
      orderId = randomUUID();
      orderNumber = "VF-" + randomBytes(6).toString("hex").toUpperCase();
      const walletReference = "VFDTR_" + randomBytes(12).toString("hex").toUpperCase();
      const metadata = {
        platform: "Domain Transfers",
        checkout: {
          productSnapshot: { platform: "Domain Transfers", domain, tld: price.tld },
          supplierInput: { domain, transferAuthorizationProvided: true },
          supplierPriceCents, supplierCurrency: "USD",
          retailPriceCents: salePriceCents, retailTotalCents: paymentMinor,
          paymentMethod: "wallet", walletPaid: true, currency: "USD",
          vatRate: tax.rate, vatAmountMinor: tax.vatMinor
        }
      };
      await client.query(
        "INSERT INTO vf_orders (id,user_id,order_number,provider,product_type,product_name,status,currency,subtotal_minor,total_minor,idempotency_key,checkout_key,metadata) VALUES ($1,$2,$3,'namesilo','domain_transfer',$4,'paid','USD',$5,$6,$7,$8,$9::jsonb)",
        [orderId,user.id,orderNumber,domain,salePriceCents,paymentMinor,"vf-order-"+orderId.replace(/-/g,""),checkoutKey,JSON.stringify(metadata)]
      );
      await client.query(
        "INSERT INTO vf_payments (order_id,payment_reference,currency,amount_minor,status,provider,verified_at) VALUES ($1,$2,'USD',$3,'paid','wallet',NOW())",
        [orderId,walletReference,paymentMinor]
      );
      await postWalletTransaction(client, {
        userId:user.id, amountMinor:-paymentMinor, type:"purchase",
        referenceType:"wallet_order", referenceId:orderId,
        description:"Domain transfer: "+domain,
        metadata:{orderId,orderNumber,subtotalMinor:salePriceCents,vatMinor:tax.vatMinor}
      });
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_payment_confirmed','Domain transfer paid from VerifyFlow wallet balance.',$2::jsonb)",
        [orderId,JSON.stringify({domain,amountMinor:paymentMinor,currency:"USD"})]
      );
      await client.query("COMMIT");
      queueOrderEmail(orderId,"confirmed");
    } catch (error) {
      await client.query("ROLLBACK").catch(()=>{});
      throw error;
    } finally { client.release(); }

    let transferAccepted = false;
    try {
      // The EPP code is passed directly to NameSilo and is never persisted or logged.
      const response = await namesilo.transferDomain({domain,authCode});
      transferAccepted = true;
      const transferMessage = String(response?.message || "NameSilo accepted the transfer request.");
      const transferAmount = Number(response?.order_amount);
      const amountMismatch = Number.isFinite(transferAmount) && transferAmount > 0 &&
        Math.ceil(transferAmount * 100) !== supplierPriceCents;
      const serviceData = {
        domain, status:"submitted", transferStatus:"Submitted to NameSilo",
        transferMessage, submittedAt:new Date().toISOString(),
        ...(amountMismatch ? { supplierAmountMismatch:true } : {})
      };
      await pool.query(
        "UPDATE vf_orders SET status='processing',supplier_order_id=$2,metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1",
        [orderId,domain,JSON.stringify({status:"submitted",supplierStatus:"transfer_submitted",serviceData})]
      );
      await pool.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'supplier_transfer_submitted',$2,$3::jsonb)",
        [orderId,amountMismatch
          ? "NameSilo accepted the transfer, but its returned supplier amount differs from the displayed price. Support reconciliation is required."
          : "NameSilo accepted the transfer request. Completion is pending registry and registrant approval.",
          JSON.stringify({domain,transferAmount: Number.isFinite(transferAmount) ? transferAmount : null,quotedSupplierPriceCents:supplierPriceCents,amountMismatch})]
      );
      return sendJson(res,202,{ok:true,orderId,orderNumber,domain,status:"processing",
        message:amountMismatch
          ? "NameSilo accepted the transfer. The supplier amount differs from the quote and is being reviewed; the transfer status will be updated in your orders."
          : "NameSilo accepted the transfer request. It is not complete yet; follow the transfer instructions and refresh the order status for updates."});
    } catch (error) {
      if (transferAccepted || namesilo.isOutcomeUnknown(error)) {
        await pool.query(
          "UPDATE vf_orders SET status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,JSON.stringify({status:"unknown",supplierStatus:"outcome_unknown",serviceData:{domain,status:"unknown",transferStatus:"Awaiting NameSilo reconciliation"}})]
        );
        await pool.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'fulfilment_unknown','NameSilo transfer outcome is being reconciled. Do not submit another transfer for this domain.',$2::jsonb)",
          [orderId,JSON.stringify({domain,code:error.code||"NAMESILO_UNKNOWN"})]
        );
        return sendJson(res,202,{ok:true,orderId,orderNumber,domain,status:"processing",message:"Payment received. NameSilo's transfer outcome is uncertain and is being reconciled. Do not submit another transfer."});
      }
      const refundClient=await pool.connect();
      try {
        await refundClient.query("BEGIN");
        const refund=await postWalletTransaction(refundClient,{
          userId:user.id,amountMinor:paymentMinor,type:"refund",referenceType:"order_refund",referenceId:orderId,
          description:"Refund: domain transfer could not be submitted",
          metadata:{orderId,reason:error.code||"NAMESILO_TRANSFER_REJECTED"}
        });
        await refundClient.query(
          "UPDATE vf_orders SET status='failed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,JSON.stringify({status:"failed",supplierStatus:"transfer_rejected",serviceData:{domain,status:"failed"}})]
        );
        await refundClient.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_refund_credited','NameSilo rejected the transfer request. The payment has been returned to your wallet.',$2::jsonb)",
          [orderId,JSON.stringify({refunded:refund.applied,amountMinor:paymentMinor,currency:"USD",code:error.code||null})]
        );
        await refundClient.query("COMMIT");
        if (refund.applied) queueOrderEmail(orderId,"refunded",{refundMinor:paymentMinor});
      } catch(refundError) { await refundClient.query("ROLLBACK").catch(()=>{}); throw refundError; }
      finally { refundClient.release(); }
      return sendJson(res,502,{ok:false,error:"NameSilo rejected the domain transfer. The wallet refund was processed.",orderNumber});
    }
  } catch(error) {
    console.error("[domains/transfer]",error.code||error.message);
    return sendJson(res,503,{ok:false,error:"Domain transfer could not be started. Check your orders before retrying."});
  }
};
