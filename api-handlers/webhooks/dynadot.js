"use strict";
const { createHmac, timingSafeEqual } = require("node:crypto");
const { getPool, sendJson } = require("../../lib/auth");
const MAX_BODY_BYTES = 256 * 1024;
const WEBHOOK_PATH = "/api/webhooks/dynadot";
const { processDynadotEvent } = require("../../lib/dynadot-webhooks");
async function readRawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body);
  if (req.body && typeof req.body === "object") { const e = new Error("Raw webhook body is required."); e.status = 400; throw e; }
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += part.length;
    if (size > MAX_BODY_BYTES) { const e = new Error("Webhook payload is too large."); e.status = 413; throw e; }
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}
function parseWebhookTimestamp(value) {
  if (typeof value === "number" || (typeof value === "string" && /^[0-9]+$/.test(value.trim()))) {
    const n = Number(value); if (!Number.isFinite(n) || n <= 0) return null;
    const d = new Date(n < 1e12 ? n * 1000 : n); return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d;
}
function verifySignature({ key, secret, pathAndQuery, requestId, rawBody, signature }) {
  // Dynadot explicitly allows X-Request-ID to be absent; sign an empty field in that case.
  if (!key || !secret || !signature) return false;
  const message = [key, pathAndQuery, requestId, rawBody.toString("utf8")].join("\n");
  const expected = Buffer.from(createHmac("sha256", secret).update(message, "utf8").digest("base64"));
  const received = Buffer.from(String(signature));
  return expected.length === received.length && timingSafeEqual(expected, received);
}
module.exports = async function dynadotWebhook(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  const key = String(process.env.DYNADOT_WEBHOOK_KEY || "").trim();
  const secret = String(process.env.DYNADOT_WEBHOOK_SECRET || "").trim();
  if (!key || !secret) return sendJson(res, 503, { ok: false, error: "Dynadot webhook is not configured." });
  try {
    const authorization = String(req.headers.authorization || "");
    if (authorization !== key && authorization !== "Bearer " + key) return sendJson(res, 401, { ok: false, error: "Invalid webhook authorization." });
    const rawBody = await readRawBody(req);
    if (!rawBody.length) return sendJson(res, 400, { ok: false, error: "Webhook body is empty." });
    const requestId = String(req.headers["x-request-id"] || "");
    const signature = String(req.headers["x-signature"] || "");
    // Vercel rewrites /api/webhooks/dynadot to /api?path=webhooks/dynadot internally.
    // Dynadot signs the public callback URL path, not Vercel's rewritten function URL.
    const pathAndQuery = WEBHOOK_PATH;
    if (!verifySignature({ key, secret, pathAndQuery, requestId, rawBody, signature })) return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
    let payload;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { return sendJson(res, 400, { ok: false, error: "Invalid JSON webhook payload." }); }
    const event = String(payload?.event ?? payload?.Event ?? "").trim().toLowerCase();
    const eventId = String(payload?.event_id ?? payload?.eventId ?? payload?.EventId ?? "").trim();
    const timestamp = parseWebhookTimestamp(payload?.timestamp ?? payload?.Timestamp);
    const data = payload?.data ?? payload?.Data;
    if (!/^[a-z][a-z0-9_]{1,100}$/.test(event) || !/^[A-Za-z0-9._:-]{1,160}$/.test(eventId) ||
        !timestamp || !data || typeof data !== "object" || Array.isArray(data)) {
      return sendJson(res, 400, { ok: false, error: "Webhook event is missing required fields." });
    }
    const pool = getPool();
    const inserted = await pool.query(
      "INSERT INTO vf_dynadot_webhook_events (event_id,event_type,event_timestamp,payload) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (event_id) DO NOTHING RETURNING event_id",
      [eventId, event, timestamp, JSON.stringify(payload)]
    );
    const processing = await processDynadotEvent(pool, eventId);
    return sendJson(res, 200, { ok: true, received: true, duplicate: inserted.rowCount === 0, processing });
  } catch (error) {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error("[webhooks/dynadot]", error.code || error.message);
    return sendJson(res, status, { ok: false, error: status === 413 ? "Webhook payload is too large." : status === 400 ? error.message || "Invalid webhook request." : "Webhook could not be stored." });
  }
};
module.exports.verifySignature = verifySignature;
module.exports.parseWebhookTimestamp = parseWebhookTimestamp;
module.exports.config = { api: { bodyParser: false } };
