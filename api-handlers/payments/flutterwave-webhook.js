"use strict";
// Flutterwave webhook: https://www.verifyflow.live/api/payments/flutterwave-webhook
// The "verif-hash" header must equal FLUTTERWAVE_SECRET_HASH. The body is never trusted as proof of
// payment: the transaction is re-checked with Flutterwave before any wallet credit.
const { createHash } = require("node:crypto");
const { getPool, sendJson } = require("../../lib/auth");
const { verifyFlutterwaveWebhook } = require("../../lib/flutterwave");
const { verifyAndApplyFlutterwavePayment } = require("../../lib/flutterwave-payment-service");
const { ensureFlutterwaveSchema } = require("../../lib/flutterwave-schema");

async function readRawBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > 1024 * 1024) throw new Error("Webhook body too large.");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

module.exports = async function handler(req, res, deps = {}) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Payment webhooks are accepted only by the live VerifyFlow deployment." });
  try {
    const raw = await readRawBody(req);
    if (!verifyFlutterwaveWebhook(req.headers["verif-hash"])) return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
    let event;
    try { event = JSON.parse(raw.toString("utf8")); } catch { return sendJson(res, 400, { ok: false, error: "Invalid webhook payload." }); }
    const type = String(event.event || event["event.type"] || "").toLowerCase();
    if (type !== "charge.completed") return sendJson(res, 200, { ok: true, ignored: true });
    const data = event.data || {};
    const reference = String(data.tx_ref || "").trim();
    if (!/^VFWALLET_[A-F0-9]{24}$/.test(reference)) return sendJson(res, 200, { ok: true, ignored: true });
    const pool = deps.pool || getPool();
    await ensureFlutterwaveSchema(pool);
    const found = await pool.query("SELECT payment_reference FROM vf_wallet_topups WHERE payment_reference=$1 AND provider='flutterwave' LIMIT 1", [reference]);
    if (!found.rowCount) return sendJson(res, 200, { ok: true, ignored: true });
    const eventKey = createHash("sha256").update(["flutterwave", type, reference, data.id || ""].join(":")).digest("hex");
    const safePayload = { event: type, data: { id: data.id ?? null, tx_ref: reference, status: data.status || null, amount: data.amount ?? null, currency: data.currency || null } };
    await pool.query(
      "INSERT INTO vf_payment_webhook_events (provider,event_key,event_type,payment_reference,payload) VALUES ('flutterwave',$1,$2,$3,$4::jsonb) ON CONFLICT (provider,event_key) DO NOTHING",
      [eventKey, type, reference, JSON.stringify(safePayload)]
    );
    await (deps.apply || verifyAndApplyFlutterwavePayment)(reference);
    return sendJson(res, 200, { ok: true });
  } catch (error) {
    console.error("[payments/flutterwave-webhook]", error.code || error.message);
    return sendJson(res, 500, { ok: false, error: "Webhook processing failed; Flutterwave may retry." });
  }
};
