"use strict";

const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { processFulfilmentForOrder } = require("../../lib/fulfilment");

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
}

async function requireAdmin(req, res) {
  const user = await getSessionUser(req);
  if (!user) {
    sendJson(res, 401, { ok: false, error: "Please sign in." });
    return false;
  }
  const allowed = adminEmails();
  if (!allowed.length) {
    sendJson(res, 503, { ok: false, error: "Admin access has not been configured." });
    return false;
  }
  if (!allowed.includes(String(user.email || "").toLowerCase())) {
    sendJson(res, 403, { ok: false, error: "You do not have admin access." });
    return false;
  }
  return true;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (req.method === "POST" && !sameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  }
  try {
    if (!await requireAdmin(req, res)) return;
    if (req.method === "GET") {
      const result = await getPool().query(
        "SELECT o.id AS order_id, o.order_number, o.product_name, o.product_type, o.provider AS supplier, o.status AS order_status, " +
        "o.metadata#>>'{checkout,supplierInput,serviceDetails}' AS service_details, " +
        "NULLIF(o.metadata#>>'{checkout,supplierPriceCents}', '')::bigint AS quoted_supplier_cost_minor, " +
        "NULLIF(o.metadata#>>'{checkout,retailPriceCents}', '')::bigint AS retail_price_minor, " +
        "j.status AS fulfilment_status, j.supplier_order_id, j.supplier_cost_minor, j.supplier_currency, " +
        "j.supplier_status, j.attempts, j.last_error_code, j.last_error_message, j.updated_at " +
        "FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id = j.order_id " +
        "ORDER BY CASE j.status WHEN 'unknown' THEN 0 WHEN 'failed' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, j.created_at DESC LIMIT 200"
      );
      return sendJson(res, 200, { ok: true, jobs: result.rows });
    }

    let body;
    try { body = await readJson(req); }
    catch { return sendJson(res, 400, { ok: false, error: "Please submit a valid order." }); }
    const orderId = String(body.orderId || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
      return sendJson(res, 400, { ok: false, error: "The order reference is invalid." });
    }
    const job = await getPool().query(
      "SELECT j.status, o.status AS order_status, o.provider, o.product_type, p.status AS payment_status " +
      "FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id = j.order_id " +
      "LEFT JOIN LATERAL (SELECT status FROM vf_payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
      "WHERE j.order_id = $1 LIMIT 1",
      [orderId]
    );
    if (!job.rowCount) return sendJson(res, 404, { ok: false, error: "No fulfilment job exists for this order." });
    const current = job.rows[0];
    if (String(body.action || "") === "complete_manual") {
      if (current.provider !== "manual" || current.product_type !== "manual_service") {
        return sendJson(res, 400, { ok: false, error: "This is not a manual VerifyFlow service order." });
      }
      const deliveryNote = String(body.deliveryNote || "").trim().slice(0, 2000);
      if (deliveryNote.length < 4) {
        return sendJson(res, 400, { ok: false, error: "Enter the delivery details that should appear in the customer's order." });
      }
      const hasActualCost = Object.prototype.hasOwnProperty.call(body, "actualCostMinor");
      const actualCostMinor = hasActualCost ? Number(body.actualCostMinor) : null;
      if (hasActualCost && (!Number.isSafeInteger(actualCostMinor) || actualCostMinor < 0)) {
        return sendJson(res, 400, { ok: false, error: "Enter a valid actual fulfilment cost in USD cents, or leave it blank." });
      }
      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query(
          "SELECT j.id AS job_id,j.status,o.status AS order_status,o.provider,o.product_type,p.status AS payment_status " +
          "FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id=j.order_id " +
          "LEFT JOIN LATERAL (SELECT status FROM vf_payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
          "WHERE j.order_id=$1 FOR UPDATE OF j,o",
          [orderId]
        );
        if (!locked.rowCount) {
          await client.query("ROLLBACK");
          return sendJson(res, 404, { ok: false, error: "No fulfilment job exists for this order." });
        }
        const row = locked.rows[0];
        if (row.provider !== "manual" || row.product_type !== "manual_service" ||
            row.status !== "pending" || !["paid", "processing"].includes(row.order_status) ||
            row.payment_status !== "paid") {
          await client.query("ROLLBACK");
          return sendJson(res, 409, { ok: false, error: "Only a paid, pending VerifyFlow manual order can be marked delivered." });
        }
        const now = new Date().toISOString();
        const fulfillment = {
          status: "completed",
          supplierStatus: "delivered_manually",
          serviceData: { deliveryNote, deliveredAt: now },
          customerDelivery: { message: deliveryNote }
        };
        await client.query(
          "UPDATE vf_fulfilment_jobs SET status='completed',supplier_status='delivered_manually',supplier_response=$2::jsonb,supplier_cost_minor=COALESCE($3::bigint,supplier_cost_minor),supplier_currency=CASE WHEN $3::bigint IS NOT NULL THEN 'USD' ELSE supplier_currency END,locked_at=NULL,completed_at=NOW(),updated_at=NOW() WHERE id=$1",
          [row.job_id, JSON.stringify({ method: "manual", deliveryNote, deliveredAt: now, ...(hasActualCost ? { actualCostMinor } : {}) }), actualCostMinor]
        );
        await client.query(
          "UPDATE vf_orders SET status='completed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId, JSON.stringify(fulfillment)]
        );
        await client.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'manual_fulfilment_completed','VerifyFlow has completed this manually fulfilled service order.',$2::jsonb)",
          [orderId, JSON.stringify({ deliveryNote, deliveredAt: now, ...(hasActualCost ? { actualCostMinor } : {}) })]
        );
        await client.query("COMMIT");
        return sendJson(res, 200, { ok: true, result: { status: "completed" } });
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }
    if (current.provider === "manual") {
      return sendJson(res, 409, { ok: false, error: "VerifyFlow manual service orders must be completed with the Complete manually action." });
    }
    const retryUnknown = current.status === "unknown" && String(body.action || "") === "retry_unknown" && current.provider === "voidmob";
    if (current.status === "unknown" && ["bitcall", "justanotherpanel", "cloudzy"].includes(current.provider)) {
      return sendJson(res, 409, { ok: false, error: "This supplier has not confirmed the original request. Reconcile the order in the supplier dashboard before attempting any new purchase; automatic retry is disabled to prevent duplicate charges." });
    }
    if ((current.status !== "pending" && !retryUnknown) || !["paid", "processing"].includes(current.order_status)) {
      return sendJson(res, 409, { ok: false, error: "Only pending jobs or explicitly reconciled unknown jobs can be submitted." });
    }
    const result = await processFulfilmentForOrder(orderId, { retryUnknown });
    return sendJson(res, 200, { ok: true, result });
  } catch (error) {
    console.error("[admin/fulfilment]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "The fulfilment queue is temporarily unavailable." });
  }
};
