"use strict";

const { createHash } = require("node:crypto");
const { getSessionUser, sendJson, readJson, sameOrigin, getPool } = require("../../lib/auth");
const { refreshOrderFromSupplier } = require("../../lib/fulfilment");
const dynadot = require("../../lib/dynadot");
const { processDynadotEvent } = require("../../lib/dynadot-webhooks");

function statusText(value) {
  return String(value || "").trim().toLowerCase();
}

function domainExpiryFromReply(reply, expectedDomain) {
  const data = reply?.data || {};
  const returnedName = String(data.domain_name ?? data.domainName ?? data.name ?? expectedDomain).toLowerCase();
  if (returnedName !== String(expectedDomain).toLowerCase() || statusText(data.status ?? data.domain_status) !== "active") return null;
  const raw = data.expiration_date ?? data.expirationDate ?? data.expires_at ?? data.expiresAt;
  if (raw === null || raw === undefined || raw === "") return null;
  let date;
  if (typeof raw === "number" || /^\\d{10,13}$/.test(String(raw))) {
    const numeric = Number(raw);
    date = new Date(numeric > 100000000000 ? numeric : numeric * 1000);
  } else {
    date = new Date(String(raw));
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

async function refreshDynadotOrder(order, pool) {
  const finalStatus = ["completed", "failed", "refunded", "cancelled"].includes(statusText(order.status));
  // Completed renewals still need a fresh expiry lookup so the customer can
  // see the date that the registrar actually extended to.
  if (finalStatus && !(order.product_type === "domain_renewal" && statusText(order.status) === "completed")) {
    return { id: order.id, status: order.status, domain: order.product_name };
  }
  const supplierOrderId = String(order.supplier_order_id || "").trim();
  if (!/^\\d{1,30}$/.test(supplierOrderId)) {
    return {
      id: order.id,
      status: order.status || "processing",
      domain: order.product_name,
      message: "Dynadot order reference is still being linked. Check again shortly; do not submit another order."
    };
  }

  const reply = await dynadot.getOrder(supplierOrderId);
  const data = reply?.data || {};
  const returnedOrderId = String(
    data.order_id ?? data.orderId ?? reply?.order_id ?? reply?.orderId ?? ""
  ).trim();
  if (returnedOrderId !== supplierOrderId) {
    const error = new Error("Dynadot returned a different order reference.");
    error.code = "DYNADOT_ORDER_ID_MISMATCH";
    throw error;
  }

  const supplierStatus = String(data.status || "").trim();
  if (statusText(supplierStatus) !== "completed") {
    return {
      id: order.id,
      status: order.status || "processing",
      domain: order.product_name,
      supplierStatus: supplierStatus || "unknown",
      message: "Dynadot is still processing this domain order. Check again later; no second order has been submitted."
    };
  }

  // Reuse the same strict webhook worker for polling and webhooks. A stable
  // synthetic event ID makes repeated customer refreshes idempotent while a
  // changed supplier payload can be processed as a new reconciliation event.
  const digest = createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 24);
  const eventId = "poll-" + supplierOrderId + "-" + digest;
  const payload = {
    event: "order_completed",
    event_id: eventId,
    timestamp: Date.now(),
    data
  };
  await pool.query(
    "INSERT INTO vf_dynadot_webhook_events " +
    "(event_id,event_type,event_timestamp,payload) VALUES ($1,'order_completed',$2,$3::jsonb) " +
    "ON CONFLICT (event_id) DO NOTHING",
    [eventId, new Date(payload.timestamp), JSON.stringify(payload)]
  );
  const outcome = await processDynadotEvent(pool, eventId);
  const refreshed = await pool.query(
    "SELECT status,metadata#>>'{fulfilment,status}' AS fulfilment_status " +
    "FROM vf_orders WHERE id=$1 AND user_id=$2 LIMIT 1",
    [order.id, order.user_id]
  );
  const current = refreshed.rows[0] || {};
  let expiresAt = null;
  if (current.status === "completed" && order.product_type === "domain_renewal") {
    const previousExpiry = new Date(order.metadata?.checkout?.productSnapshot?.previousExpiry || "");
    if (!Number.isNaN(previousExpiry.getTime())) {
      try {
        const domainReply = await dynadot.getDomain(order.product_name);
        const currentExpiry = domainExpiryFromReply(domainReply, order.product_name);
        if (currentExpiry && currentExpiry.getTime() > previousExpiry.getTime()) {
          expiresAt = currentExpiry.toISOString();
          await pool.query(
            "UPDATE vf_orders SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment,serviceData,expiresAt}',to_jsonb($2::text),true),updated_at=NOW() WHERE id=$1 AND user_id=$3",
            [order.id, expiresAt, order.user_id]
          );
        }
      } catch (error) {
        // The order completion remains authoritative; expiration detail can be refreshed later.
        console.error("[orders/refresh/dynadot-expiry]", error.code || "DYNADOT_DOMAIN_STATUS_UNAVAILABLE");
      }
    }
  }
  return {
    id: order.id,
    status: current.status || order.status || "processing",
    domain: order.product_name,
    supplierStatus,
    ...(expiresAt ? { expiresAt } : {}),
    reconciliation: outcome.reason || outcome.outcome || null,
    message: current.status === "completed"
      ? expiresAt ? "Dynadot confirmed this domain renewal and the new expiration date." : "Dynadot confirmed this domain order."
      : current.status === "failed"
        ? "Dynadot reported that this domain order failed. Check your wallet refund in the order details."
        : "Dynadot has not yet provided a matching final item status. Your order remains under reconciliation."
  };
}

async function refreshLegacyRegistrarOrder(order) {
  return {
    id: order.id,
    status: order.status,
    domain: order.product_name,
    legacySupplierRetired: true,
    manualReviewRequired: !["completed", "failed", "refunded", "cancelled"].includes(statusText(order.status)),
    message: "This historical order belongs to a retired registrar integration. Its record is preserved, but VerifyFlow no longer sends status requests to that supplier. Contact support for manual review."
  };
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
    const pool = getPool();
    const result = await pool.query(
      "SELECT id,user_id,provider,product_type,product_name,status,supplier_order_id,metadata " +
      "FROM vf_orders WHERE id=$1 AND user_id=$2 LIMIT 1",
      [orderId, user.id]
    );
    if (!result.rowCount) return sendJson(res, 404, { ok: false, error: "That order could not be found in your account." });
    const order = result.rows[0];

    if (order.provider === "dynadot" &&
        ["domain_registration", "domain_transfer", "domain_renewal"].includes(order.product_type)) {
      const refreshed = await refreshDynadotOrder(order, pool);
      return sendJson(res, 200, { ok: true, order: refreshed });
    }

    // Keep legacy NameSilo history visible, but don't send any new status
    // traffic to a registrar that has been removed from VerifyFlow's scope.
    if (order.provider === "namesilo" &&
        ["domain_registration", "domain_transfer", "domain_renewal"].includes(order.product_type)) {
      const legacy = await refreshLegacyRegistrarOrder(order);
      return sendJson(res, 200, { ok: true, order: legacy });
    }

    const refreshed = await refreshOrderFromSupplier(orderId, user.id);
    return sendJson(res, 200, { ok: true, order: refreshed });
  } catch (error) {
    if (error.code === "ORDER_NOT_FOUND") return sendJson(res, 404, { ok: false, error: "That order could not be found in your account." });
    console.error("[orders/refresh]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Your supplier status could not be refreshed right now." });
  }
};

module.exports.refreshDynadotOrder = refreshDynadotOrder;
module.exports.refreshLegacyRegistrarOrder = refreshLegacyRegistrarOrder;
