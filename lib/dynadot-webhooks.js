"use strict";

const { refundFailedOrder } = require("./wallet");

const SUCCESS_ITEM_STATUS = {
  domain_registration: new Set(["registered", "created", "acquired"]),
  domain_transfer: new Set(["transferred", "transfered", "completed"]),
  domain_renewal: new Set(["renewed", "renewed by owner", "completed"])
};
const FAILURE_ITEM_STATUS = new Set([
  "failed", "not available", "not transfered", "cancelled", "canceled", "reversed", "problem"
]);
const TYPE_TO_PRODUCT = {
  "domain registration": "domain_registration",
  "domain transfer": "domain_transfer",
  "domain renewal": "domain_renewal"
};
function normalize(value) { return String(value || "").trim().toLowerCase(); }
function eventData(payload) { return payload?.data ?? payload?.Data ?? {}; }
function eventOrderId(payload) {
  const data = eventData(payload);
  const value = data?.order_id ?? data?.orderId ?? data?.OrderId ?? data?.OrderID;
  return /^\d{1,30}$/.test(String(value ?? "")) ? String(value) : "";
}
function itemsOf(data) {
  const value = data?.order_item_list ?? data?.orderItemList ?? data?.OrderItemList ??
    data?.order_item ?? data?.orderItem ?? data?.OrderItem;
  return Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
}
function classifyItem(item, order) {
  const domain = normalize(order.product_name);
  const itemName = normalize(item?.name ?? item?.domain ?? item?.Name ?? item?.Domain);
  const productType = TYPE_TO_PRODUCT[normalize(item?.type ?? item?.item_type ?? item?.itemType ?? item?.Type ?? item?.ItemType)];
  if (!productType || productType !== order.product_type || !itemName || itemName !== domain) return "mismatch";
  const status = normalize(item?.status ?? item?.Status);
  if (FAILURE_ITEM_STATUS.has(status)) return "failed";
  if (SUCCESS_ITEM_STATUS[productType]?.has(status)) return "completed";
  return "pending";
}

async function processDynadotEvent(pool, eventId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const eventResult = await client.query(
      "SELECT event_id,event_type,payload,processing_status FROM vf_dynadot_webhook_events WHERE event_id=$1 FOR UPDATE",
      [String(eventId)]
    );
    if (!eventResult.rowCount) {
      await client.query("ROLLBACK");
      return { processed: false, reason: "event_not_found" };
    }
    const event = eventResult.rows[0];
    if (event.processing_status === "processed" || event.processing_status === "ignored") {
      await client.query("COMMIT");
      return { processed: true, duplicate: true };
    }
    const payload = event.payload || {};
    const eventType = normalize(event.event_type);
    if (eventType !== "order_completed") {
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='ignored',processed_at=NOW(),processing_attempts=processing_attempts+1,processing_error=NULL WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: true, ignored: true, reason: "event_not_order_completed" };
    }
    const supplierOrderId = eventOrderId(payload);
    if (!supplierOrderId) {
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='failed',processing_attempts=processing_attempts+1,processing_error='Missing or invalid Dynadot order ID' WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: false, reason: "invalid_supplier_order_id" };
    }
    const orderResult = await client.query(
      "SELECT id,user_id,provider,product_type,product_name,status,metadata FROM vf_orders WHERE provider='dynadot' AND supplier_order_id=$1 FOR UPDATE",
      [supplierOrderId]
    );
    if (!orderResult.rowCount) {
      // The webhook can beat the API response that persists supplier_order_id.
      // Keep it pending so the order submission path or a later retry can replay it.
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='pending',processing_attempts=processing_attempts+1,processing_error='Awaiting matching Dynadot order record' WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: false, pending: true, reason: "order_not_linked_yet" };
    }
    const order = orderResult.rows[0];
    const data = eventData(payload);
    const overall = normalize(data.status ?? data.Status);
    if (overall !== "completed") {
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='pending',processing_attempts=processing_attempts+1,processing_error='Dynadot order is not complete yet' WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: false, pending: true, reason: "supplier_order_pending" };
    }
    const matching = itemsOf(data).filter(item =>
      normalize(item?.name ?? item?.domain ?? item?.Name ?? item?.Domain) === normalize(order.product_name) &&
      TYPE_TO_PRODUCT[normalize(item?.type ?? item?.item_type ?? item?.itemType ?? item?.Type ?? item?.ItemType)] === order.product_type
    );
    if (matching.length !== 1) {
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='ignored',processed_at=NOW(),processing_attempts=processing_attempts+1,processing_error='No unique matching domain order item' WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: true, ignored: true, reason: "item_mismatch" };
    }
    const outcome = classifyItem(matching[0], order);
    if (outcome === "pending" || outcome === "mismatch") {
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='pending',processing_attempts=processing_attempts+1,processing_error='Matching item status is not final' WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: false, pending: true, reason: "item_status_pending" };
    }
    if (order.status === "failed" || order.status === "refunded" || order.status === "completed") {
      await client.query(
        "UPDATE vf_dynadot_webhook_events SET processing_status='processed',processed_at=NOW(),processing_attempts=processing_attempts+1,processing_error=NULL WHERE event_id=$1",
        [event.event_id]
      );
      await client.query("COMMIT");
      return { processed: true, duplicate: true, reason: "order_already_final" };
    }
    const snapshot = order.metadata?.checkout?.productSnapshot || {};
    const itemStatus = String(matching[0]?.status ?? matching[0]?.Status ?? "");
    const serviceData = {
      domain: order.product_name,
      status: outcome === "failed" ? "failed" : "completed",
      supplierOrderId,
      lastCheckedAt: new Date().toISOString(),
      years: Number(snapshot.years || 1),
      ...(order.product_type === "domain_registration" ? { registered: outcome === "completed" } : {}),
      ...(order.product_type === "domain_transfer" ? {
        transferStatus: itemStatus,
        transferMessage: outcome === "completed"
          ? "Dynadot confirmed the domain transfer."
          : "Dynadot reported that the domain transfer failed."
      } : {}),
      ...(order.product_type === "domain_renewal" ? {
        previousExpiry: snapshot.previousExpiry || null,
        renewedAt: outcome === "completed" ? new Date().toISOString() : null
      } : {}),
      ...(outcome === "completed" ? { completedAt: new Date().toISOString() } : {})
    };
    if (outcome === "failed") {
      await refundFailedOrder(client, order.id, "Dynadot confirmed the domain order failed");
      await client.query(
        "UPDATE vf_orders SET status='failed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
        [order.id, JSON.stringify({ status: "failed", supplierStatus: itemStatus || "failed", serviceData })]
      );
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'dynadot_order_failed','Dynadot confirmed the domain order failed. Any wallet refund is recorded in the wallet ledger.',$2::jsonb)",
        [order.id, JSON.stringify({ supplierOrderId, domain: order.product_name, productType: order.product_type, itemStatus, eventId: event.event_id })]
      );
    } else {
      await client.query(
        "UPDATE vf_orders SET status='completed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
        [order.id, JSON.stringify({ status: "completed", supplierStatus: itemStatus || "completed", serviceData })]
      );
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'dynadot_order_completed','Dynadot confirmed the domain order completed.',$2::jsonb)",
        [order.id, JSON.stringify({ supplierOrderId, domain: order.product_name, productType: order.product_type, itemStatus, eventId: event.event_id })]
      );
    }
    await client.query(
      "UPDATE vf_dynadot_webhook_events SET processing_status='processed',processed_at=NOW(),processing_attempts=processing_attempts+1,processing_error=NULL WHERE event_id=$1",
      [event.event_id]
    );
    await client.query("COMMIT");
    return { processed: true, outcome };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function replayDynadotEvents(pool, supplierOrderId) {
  const id = String(supplierOrderId || "");
  if (!/^\d{1,30}$/.test(id)) return [];
  const result = await pool.query(
    "SELECT event_id FROM vf_dynadot_webhook_events WHERE processing_status IN ('pending','failed') AND COALESCE(payload->'data'->>'order_id',payload->'data'->>'orderId',payload->'data'->>'OrderId',payload->'data'->>'OrderID',payload->'Data'->>'order_id',payload->'Data'->>'orderId',payload->'Data'->>'OrderId',payload->'Data'->>'OrderID')=$1 ORDER BY received_at ASC",
    [id]
  );
  const outcomes = [];
  for (const row of result.rows) outcomes.push(await processDynadotEvent(pool, row.event_id));
  return outcomes;
}

module.exports = { processDynadotEvent, replayDynadotEvents, eventOrderId, itemsOf, classifyItem, eventData };
