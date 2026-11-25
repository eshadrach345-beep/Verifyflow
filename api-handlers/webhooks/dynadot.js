"use strict";

const { createHmac, timingSafeEqual } = require("node:crypto");
const { getPool, sendJson } = require("../../lib/auth");

const MAX_BODY_BYTES = 256 * 1024;
const WEBHOOK_PATH = "/api/webhooks/dynadot";

async function readRawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body);
  if (req.body && typeof req.body === "object") {
    const error = new Error("Raw webhook body is required.");
    error.status = 400;
    throw error;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("Webhook payload is too large.");
      error.status = 413;
      throw error;
    }
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}
function parseWebhookTimestamp(value) {
  if (typeof value === "number" || (typeof value === "string" && /^[0-9]+$/.test(value.trim()))) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    const milliseconds = numeric < 1e12 ? numeric * 1000 : numeric;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function verifySignature({ key, secret, pathAndQuery, requestId, rawBody, signature }) {
  if (!key || !secret || !signature) return false;
  const message = [key, pathAndQuery, requestId || "", rawBody.toString("utf8")].join("\n");
  const expected = Buffer.from(createHmac("sha256", secret).update(message, "utf8").digest("base64"));
  const received = Buffer.from(String(signature));
  return expected.length === received.length && timingSafeEqual(expected, received);
}
module.exports = async function dynadotWebhook(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  const key = String(process.env.DYNADOT_WEBHOOK_KEY || "").trim();
  const secret = String(process.env.DYNADOT_WEBHOOK_SECRET || "").trim();
  if (!key || !secret) return sendJson(res, 503, { ok: false, error: "Dynadot webhook is not configured." });
  try {
    const authorization = String(req.headers.authorization || "");
    // Dynadot documentation shows both a raw key and Bearer form in its examples.
    if (authorization !== key && authorization !== "Bearer " + key) {
      return sendJson(res, 401, { ok: false, error: "Invalid webhook authorization." });
    }
    const rawBody = await readRawBody(req);
    if (!rawBody.length) return sendJson(res, 400, { ok: false, error: "Webhook body is empty." });
    const requestId = String(req.headers["x-request-id"] || "");
    // Dynadot signs the configured public endpoint path and query, not Vercel's internal rewrite URL.
    const signature = String(req.headers["x-signature"] || "");
    if (!verifySignature({ key, secret, pathAndQuery: WEBHOOK_PATH, requestId, rawBody, signature })) {
      return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
    }
    let payload;
    try { payload = JSON.parse(rawBody.toString("utf8")); }
    catch { return sendJson(res, 400, { ok: false, error: "Invalid JSON webhook payload." }); }
    const event = String(payload?.event ?? payload?.Event ?? "").trim().toLowerCase();
    const eventId = String(payload?.event_id ?? payload?.eventId ?? payload?.EventId ?? "").trim();
    const timestampDate = parseWebhookTimestamp(payload?.timestamp ?? payload?.Timestamp);
    const data = payload?.data ?? payload?.Data;
    if (!/^[a-z][a-z0-9_]{1,100}$/.test(event) || !/^[A-Za-z0-9._:-]{1,160}$/.test(eventId) ||
        !timestampDate || !data || typeof data !== "object" || Array.isArray(data)) {
      return sendJson(res, 400, { ok: false, error: "Webhook event is missing required fields." });
    }
    const pool = getPool();
    const result = await pool.query(
      "INSERT INTO vf_dynadot_webhook_events (event_id,event_type,event_timestamp,payload) " +
      "VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (event_id) DO NOTHING RETURNING event_id",
      [eventId, event, timestampDate, JSON.stringify(payload)]
    );
    // Process both new and duplicate deliveries: a previous attempt may have
    // been retained as pending while the local order was still being submitted.
    const { processDynadotEvent } = require("../../lib/dynadot-webhooks");
    const outcome = await processDynadotEvent(pool, eventId);
    if (!outcome.processed && !outcome.pending) {
      return sendJson(res, 500, { ok: false, duplicate: result.rowCount === 0, retryable: true });
    }
    return sendJson(res, 200, {
      ok: true,
      duplicate: result.rowCount === 0,
      processed: Boolean(outcome.processed),
      pending: Boolean(outcome.pending),
      reason: outcome.reason || null
    });
  } catch (error) {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error("[webhooks/dynadot]", error.code || error.message);
    return sendJson(res, status, {
      ok: false,
      error: status === 413 ? "Webhook payload is too large." :
        status === 400 ? error.message || "Invalid webhook request." :
        "Webhook could not be processed."
    });
  }
};
module.exports.verifySignature = verifySignature;
module.exports.parseWebhookTimestamp = parseWebhookTimestamp;
module.exports.config = { api: { bodyParser: false } };
