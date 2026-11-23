"use strict";

const { createHmac, timingSafeEqual } = require("node:crypto");
const { getPool, sendJson } = require("../../lib/auth");

const EVENTS = new Set([
  "proxy.maintenance_window.created",
  "proxy.maintenance_window.cancelled",
  "proxy.status.changed",
  "proxy.bandwidth.added"
]);
const MAX_BODY_BYTES = 256 * 1024;

async function readRawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body);
  if (req.body && typeof req.body === "object") {
    // Vercel's body parser is disabled for this API function; object bodies are not
    // accepted because re-serializing JSON would invalidate the provider signature.
    throw Object.assign(new Error("Raw request body is required."), { status: 400 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Webhook payload is too large."), { status: 413 });
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

function validSignature(eventName, eventId, rawBody, signature, secret) {
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature || "")) return false;
  const expected = Buffer.from("sha256=" + createHmac("sha256", secret)
    .update(eventName + eventId)
    .update(rawBody)
    .digest("hex"), "utf8");
  const received = Buffer.from(signature, "utf8");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

function applyEventToProxy(proxy, eventName, payload) {
  proxy.proxyCheapWebhook = proxy.proxyCheapWebhook && typeof proxy.proxyCheapWebhook === "object"
    ? proxy.proxyCheapWebhook : {};
  if (eventName === "proxy.status.changed") {
    proxy.status = String(payload.status || "").toLowerCase();
    proxy.proxyCheapWebhook.lastStatusChange = {
      oldStatus: String(payload.oldStatus || ""),
      status: String(payload.status || ""),
      receivedAt: new Date().toISOString()
    };
  } else if (eventName === "proxy.maintenance_window.created") {
    proxy.maintenanceWindow = {
      id: String(payload.maintenanceWindowId || ""),
      startsAt: payload.startsAt || null,
      endsAt: payload.endsAt || null
    };
  } else if (eventName === "proxy.maintenance_window.cancelled") {
    if (!proxy.maintenanceWindow ||
        String(proxy.maintenanceWindow.id || "") === String(payload.maintenanceWindowId || "")) {
      proxy.maintenanceWindow = null;
    }
  } else if (eventName === "proxy.bandwidth.added") {
    proxy.proxyCheapWebhook.lastBandwidthAddedGb = Number(payload.trafficInGb);
    proxy.proxyCheapWebhook.lastBandwidthEventAt = new Date().toISOString();
  }
}

function updateSnapshot(snapshot, eventName, payload, proxyId) {
  if (!snapshot || typeof snapshot !== "object" || !Array.isArray(snapshot.proxies)) return false;
  let changed = false;
  for (const proxy of snapshot.proxies) {
    if (String(proxy?.id ?? proxy?.proxyId ?? "") !== proxyId) continue;
    applyEventToProxy(proxy, eventName, payload);
    changed = true;
  }
  if (changed && eventName === "proxy.status.changed") {
    const statuses = snapshot.proxies.map(proxy => String(proxy?.status || "").toLowerCase());
    if (statuses.length && statuses.every(status => status === "active")) snapshot.status = "active";
    else if (statuses.length && statuses.every(status => status === "expired")) snapshot.status = "expired";
    else if (statuses.some(status => ["canceled", "cancelled", "failed", "rejected", "error"].includes(status))) snapshot.status = "failed";
    else snapshot.status = "pending";
  }
  return changed;
}

module.exports = async function proxyCheapWebhook(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }

  const secret = String(process.env.PROXYCHEAP_WEBHOOK_SECRET || "").trim();
  if (!secret) return sendJson(res, 503, { ok: false, error: "Webhook endpoint is not configured." });

  try {
    const eventName = String(req.headers["webhook-event"] || "");
    const eventId = String(req.headers["webhook-id"] || "").trim();
    const signature = String(req.headers["webhook-signature"] || "");
    if (!EVENTS.has(eventName) || !/^[A-Za-z0-9._:-]{1,200}$/.test(eventId)) {
      return sendJson(res, 400, { ok: false, error: "Invalid webhook headers." });
    }

    const rawBody = await readRawBody(req);
    if (!rawBody.length || rawBody.length > MAX_BODY_BYTES) {
      return sendJson(res, 400, { ok: false, error: "Invalid webhook body." });
    }
    if (!validSignature(eventName, eventId, rawBody, signature, secret)) {
      return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
    }

    let payload;
    try { payload = JSON.parse(rawBody.toString("utf8")); }
    catch { return sendJson(res, 400, { ok: false, error: "Invalid JSON payload." }); }
    const proxyId = String(payload?.proxyId ?? "").trim();
    if (!/^[A-Za-z0-9._-]{1,120}$/.test(proxyId)) {
      return sendJson(res, 400, { ok: false, error: "Invalid proxy identifier." });
    }
    if (eventName === "proxy.status.changed" &&
        !["PENDING", "INITIATING", "ACTIVE", "EXPIRED", "CANCELED"].includes(String(payload.status || ""))) {
      return sendJson(res, 400, { ok: false, error: "Unsupported proxy status." });
    }
    if (eventName === "proxy.maintenance_window.created" &&
        (!payload.maintenanceWindowId || !payload.startsAt || !payload.endsAt)) {
      return sendJson(res, 400, { ok: false, error: "Maintenance window details are incomplete." });
    }
    if (eventName === "proxy.maintenance_window.cancelled" && !payload.maintenanceWindowId) {
      return sendJson(res, 400, { ok: false, error: "Maintenance window identifier is required." });
    }
    if (eventName === "proxy.bandwidth.added" &&
        (!Number.isFinite(Number(payload.trafficInGb)) || Number(payload.trafficInGb) < 0)) {
      return sendJson(res, 400, { ok: false, error: "Invalid bandwidth amount." });
    }

    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        "INSERT INTO vf_proxycheap_webhook_events (event_id,event_name,proxy_id,payload) " +
        "VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (event_id) DO NOTHING RETURNING event_id",
        [eventId, eventName, proxyId, JSON.stringify(payload)]
      );
      if (!inserted.rowCount) {
        await client.query("COMMIT");
        return sendJson(res, 200, { ok: true, duplicate: true });
      }

      const found = await client.query(
        "SELECT j.id AS job_id,j.supplier_response,o.id AS order_id,o.metadata " +
        "FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id=j.order_id " +
        "WHERE o.provider='proxycheap' AND o.product_type='mobile_proxy' " +
        "AND jsonb_typeof(j.supplier_response->'proxies')='array' " +
        "AND EXISTS (SELECT 1 FROM jsonb_array_elements(j.supplier_response->'proxies') AS proxy(value) " +
        "WHERE COALESCE(proxy.value->>'id',proxy.value->>'proxyId')=$1) FOR UPDATE OF j,o",
        [proxyId]
      );

      for (const row of found.rows) {
        const supplierResponse = row.supplier_response && typeof row.supplier_response === "object"
          ? row.supplier_response : {};
        const changed = updateSnapshot(supplierResponse, eventName, payload, proxyId);
        if (!changed) continue;
        const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
        const fulfilment = metadata.fulfilment && typeof metadata.fulfilment === "object" ? metadata.fulfilment : {};
        const serviceData = fulfilment.serviceData && typeof fulfilment.serviceData === "object"
          ? JSON.parse(JSON.stringify(fulfilment.serviceData)) : {};
        updateSnapshot(serviceData, eventName, payload, proxyId);
        const nextMetadata = {
          ...metadata,
          fulfilment: {
            ...fulfilment,
            serviceData,
            lastWebhookEvent: { id: eventId, name: eventName, receivedAt: new Date().toISOString() }
          }
        };
        await client.query(
          "UPDATE vf_fulfilment_jobs SET supplier_response=$2::jsonb,supplier_status=COALESCE($3,supplier_status),updated_at=NOW() WHERE id=$1",
          [row.job_id, JSON.stringify(supplierResponse),
            eventName === "proxy.status.changed" ? String(payload.status) : null]
        );
        await client.query(
          "UPDATE vf_orders SET metadata=$2::jsonb,updated_at=NOW() WHERE id=$1",
          [row.order_id, JSON.stringify(nextMetadata)]
        );
      }
      await client.query("COMMIT");
      return sendJson(res, 200, { ok: true, updated: found.rowCount });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error("[webhooks/proxycheap]", error.code || error.message);
    return sendJson(res, status, {
      ok: false,
      error: status === 413 ? "Webhook payload is too large." :
        status === 400 ? error.message || "Invalid webhook request." :
        "Webhook could not be processed."
    });
  }
};
