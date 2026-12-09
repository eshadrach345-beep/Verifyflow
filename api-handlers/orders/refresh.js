"use strict";

const { getSessionUser, sendJson, readJson, sameOrigin, getPool } = require("../../lib/auth");
const { refreshOrderFromSupplier, cancelOtpOrderForCustomer } = require("../../lib/fulfilment");
const { refundFailedOrder } = require("../../lib/wallet");
const namesilo = require("../../lib/namesilo");
const { classifyTransferStatus } = require("../../lib/namesilo-commerce");
const { queueOrderEmail } = require("../../lib/customer-emails");
function expiryDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(raw + "T23:59:59.000Z") : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function refreshNameSiloRenewal(orderId,userId) {
  const pool=getPool();
  const result=await pool.query(
    "SELECT id,provider,product_type,status,metadata FROM vf_orders WHERE id=$1 AND user_id=$2 LIMIT 1",
    [orderId,userId]
  );
  if(!result.rowCount)throw Object.assign(new Error("Order not found."),{code:"ORDER_NOT_FOUND"});
  const order=result.rows[0];
  if(order.provider!=="namesilo"||order.product_type!=="domain_renewal")return null;
  const snapshot=order.metadata?.checkout?.productSnapshot||{};
  const domain=String(snapshot.domain||"").toLowerCase();
  const previousExpiry=expiryDate(snapshot.previousExpiry);
  if(!domain||!previousExpiry)throw Object.assign(new Error("Renewal order is missing its domain or previous expiry."),{code:"NAMESILO_RENEWAL_METADATA_MISSING"});
  if(["completed","failed"].includes(String(order.status).toLowerCase()))return {id:order.id,status:order.status,domain};
  const info=await namesilo.getDomainInfo(domain);
  const currentExpiry=expiryDate(info?.expires);
  const checkedAt=new Date().toISOString();
  if(!currentExpiry)return {id:order.id,status:"processing",domain,expiresAt:null,message:"NameSilo has not returned a verifiable expiration date yet."};
  const completed=currentExpiry.getTime()>previousExpiry.getTime();
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const locked=await client.query("SELECT status,metadata FROM vf_orders WHERE id=$1 AND user_id=$2 FOR UPDATE",[orderId,userId]);
    if(!locked.rowCount)throw Object.assign(new Error("Order not found."),{code:"ORDER_NOT_FOUND"});
    const existingStatus=String(locked.rows[0].status||"").toLowerCase();
    if(["completed","failed"].includes(existingStatus)){
      await client.query("COMMIT");
      return {id:orderId,status:existingStatus,domain};
    }
    const previousService=locked.rows[0].metadata?.fulfilment?.serviceData&&typeof locked.rows[0].metadata.fulfilment.serviceData==="object"
      ?locked.rows[0].metadata.fulfilment.serviceData:{};
    const serviceData={...previousService,domain,status:completed?"completed":"awaiting_confirmation",
      previousExpiry:previousExpiry.toISOString(),expiresAt:currentExpiry.toISOString(),lastCheckedAt:checkedAt,
      ...(completed?{renewedAt:previousService.renewedAt||checkedAt}:{})};
    await client.query(
      "UPDATE vf_orders SET status=$2,metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1",
      [orderId,completed?"completed":"processing",JSON.stringify({status:completed?"completed":"unknown",supplierStatus:completed?"renewed":"awaiting_confirmation",serviceData})]
    );
    if(completed&&existingStatus!=="completed"){
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'domain_renewal_completed','NameSilo confirmed that the domain expiration date was extended.',$2::jsonb)",
        [orderId,JSON.stringify({domain,previousExpiry:previousExpiry.toISOString(),expiresAt:currentExpiry.toISOString()})]
      );
    }
    await client.query("COMMIT");
    return {id:orderId,status:completed?"completed":"processing",domain,expiresAt:currentExpiry.toISOString()};
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}


async function refreshNameSiloTransfer(orderId, userId) {
  const pool = getPool();
  const result = await pool.query(
    "SELECT id,provider,product_type,status,metadata FROM vf_orders WHERE id=$1 AND user_id=$2 LIMIT 1",
    [orderId,userId]
  );
  if (!result.rowCount) {
    const error = new Error("Order not found.");
    error.code = "ORDER_NOT_FOUND";
    throw error;
  }
  const order = result.rows[0];
  if (order.provider !== "namesilo" || order.product_type !== "domain_transfer") return null;
  const domain = String(order.metadata?.checkout?.productSnapshot?.domain || "").toLowerCase();
  if (!domain) {
    const error = new Error("Transfer order is missing its domain reference.");
    error.code = "NAMESILO_TRANSFER_DOMAIN_MISSING";
    throw error;
  }
  if (["completed","failed"].includes(String(order.status).toLowerCase())) {
    return { id: order.id, status: order.status, domain };
  }

  const supplier = await namesilo.checkTransferStatus(domain);
  const rawStatus = String(supplier?.status || "");
  const classification = classifyTransferStatus(rawStatus);
  const message = String(supplier?.message || "NameSilo transfer status updated.");
  const checkedAt = new Date().toISOString();
  const client = await pool.connect();
  let transferEmail = null;
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      "SELECT status FROM vf_orders WHERE id=$1 AND user_id=$2 FOR UPDATE",
      [orderId,userId]
    );
    if (!locked.rowCount) throw Object.assign(new Error("Order not found."),{code:"ORDER_NOT_FOUND"});
    const currentStatus = String(locked.rows[0].status || "").toLowerCase();
    if (["completed","failed"].includes(currentStatus)) {
      await client.query("COMMIT");
      return { id: orderId, status: currentStatus, domain };
    }
    if (classification === "unknown") {
      await client.query("COMMIT");
      return { id: orderId, status: currentStatus || "processing", domain, transferStatus: rawStatus || "Unknown" };
    }
    const finalOrderStatus = classification === "completed" ? "completed" :
      classification === "failed" ? "failed" : "processing";
    const previousServiceData = order.metadata?.fulfilment?.serviceData &&
      typeof order.metadata.fulfilment.serviceData === "object" ? order.metadata.fulfilment.serviceData : {};
    const transferStatusChanged = String(previousServiceData.transferStatus || "") !== rawStatus ||
      String(order.metadata?.fulfilment?.status || "") !== classification;
    const serviceData = {
      ...previousServiceData,
      domain, status: classification, transferStatus: rawStatus,
      transferMessage: message, lastCheckedAt: checkedAt,
      ...(classification === "completed" ? { transferredAt: previousServiceData.transferredAt || checkedAt } : {})
    };
    await client.query(
      "UPDATE vf_orders SET status=$2,metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1",
      [orderId,finalOrderStatus,JSON.stringify({status:classification,supplierStatus:rawStatus,serviceData})]
    );
    if (classification === "failed") {
      const refund = await refundFailedOrder(client,orderId,"NameSilo transfer reached a terminal failure status: "+rawStatus);
      if (refund.applied) transferEmail = { kind: "refunded", refundMinor: refund.amountMinor };
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_refund_credited',$2,$3::jsonb)",
        [orderId,refund.applied
          ? "The domain transfer failed. The payment has been returned to your VerifyFlow wallet."
          : "The domain transfer failed. Support must review the wallet refund.",
          JSON.stringify({domain,transferStatus:rawStatus,refunded:refund.applied,amountMinor:refund.amountMinor||null})]
      );
    } else if (transferStatusChanged) {
      if (classification === "completed") transferEmail = { kind: "completed" };
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,$2,$3,$4::jsonb)",
        [orderId,classification === "completed" ? "domain_transfer_completed" : "domain_transfer_status_updated",
          classification === "completed" ? "NameSilo confirmed that the domain transfer is complete." : "NameSilo transfer status: "+rawStatus,
          JSON.stringify({domain,transferStatus:rawStatus,message})]
      );
    }
    await client.query("COMMIT");
    if (transferEmail) queueOrderEmail(orderId, transferEmail.kind, { refundMinor: transferEmail.refundMinor });
    return { id:orderId,status:finalOrderStatus,domain,transferStatus:rawStatus,transferMessage:message };
  } catch(error) {
    await client.query("ROLLBACK").catch(()=>{});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Please submit a valid order reference." }); }

  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to refresh this order." });
    const orderId = String(body.orderId || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
      return sendJson(res, 400, { ok: false, error: "The order reference is invalid." });
    }
    if (body.action === "cancel") {
      try {
        const cancelled = await cancelOtpOrderForCustomer(orderId, user.id);
        return sendJson(res, 200, { ok: true, order: cancelled });
      } catch (error) {
        if (["CANCEL_NOT_SUPPORTED", "CODE_ALREADY_RECEIVED", "CANCEL_NOT_READY", "CANCEL_REFUSED"].includes(error.code)) {
          return sendJson(res, 409, { ok: false, code: error.code, error: error.message });
        }
        throw error;
      }
    }
    const transfer = await refreshNameSiloTransfer(orderId,user.id);
    if (transfer) return sendJson(res, 200, { ok:true, order:transfer });
    const renewal = await refreshNameSiloRenewal(orderId,user.id);
    if (renewal) return sendJson(res,200,{ok:true,order:renewal});
    const result = await refreshOrderFromSupplier(orderId, user.id);
    return sendJson(res, 200, { ok: true, order: result });
  } catch (error) {
    if (error.code === "ORDER_NOT_FOUND") return sendJson(res, 404, { ok: false, error: "That order could not be found in your account." });
    console.error("[orders/refresh]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Your supplier status could not be refreshed right now." });
  }
};
