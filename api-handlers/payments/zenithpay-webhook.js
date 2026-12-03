"use strict";
// ZenithPay webhook: https://www.verifyflow.live/api/payments/zenithpay-webhook
// Signed with HMAC-SHA256(timestamp + "." + raw body, ZENITHPAY_API_TOKEN). Even a correctly signed
// callback is not trusted as proof of payment: the order is re-checked with ZenithPay before any credit.
// ZenithPay expects HTTP 200 once the callback is safely accepted; anything else makes it retry.
const { createHash } = require("node:crypto");
const { getPool, sendJson } = require("../../lib/auth");
const { verifyZenithpaySignature, callbackReferences, webhookPeerIp, expectedWebhookIps } = require("../../lib/zenithpay");
const { verifyAndApplyZenithpayPayment } = require("../../lib/zenithpay-payment-service");
const { ensureZenithpaySchema } = require("../../lib/zenithpay-schema");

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
    if (!verifyZenithpaySignature(raw, req.headers["x-zenithpay-timestamp"], req.headers["x-zenithpay-signature"])) {
      return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
    }
    const allowed = expectedWebhookIps();
    const peer = webhookPeerIp(req);
    if (allowed.length && peer && !allowed.includes(peer)) console.warn("[payments/zenithpay-webhook] signed callback from an unlisted IP", peer);
    let payload;
    try { payload = JSON.parse(raw.toString("utf8")); } catch { return sendJson(res, 400, { ok: false, error: "Invalid webhook payload." }); }
    const eventType = String(req.headers["x-zenithpay-event"] || payload.event || payload.type || "callback").slice(0, 60);
    const { references, orderNos } = callbackReferences(payload);
    if (!references.length && !orderNos.length) return sendJson(res, 200, { ok: true, ignored: true });
    const pool = deps.pool || getPool();
    await ensureZenithpaySchema(pool);
    const found = await pool.query(
      "SELECT payment_reference FROM vf_wallet_topups WHERE provider='zenithpay' AND (payment_reference = ANY($1::text[]) OR transaction_reference = ANY($2::text[])) LIMIT 1",
      [references, orderNos]
    );
    if (!found.rowCount) return sendJson(res, 200, { ok: true, ignored: true });
    const reference = found.rows[0].payment_reference;
    const eventId = String(req.headers["x-zenithpay-event-id"] || "").slice(0, 120);
    const eventKey = createHash("sha256").update(["zenithpay", eventType, reference, eventId || createHash("sha256").update(raw).digest("hex")].join(":")).digest("hex");
    await pool.query(
      "INSERT INTO vf_payment_webhook_events (provider,event_key,event_type,payment_reference,payload) VALUES ('zenithpay',$1,$2,$3,$4::jsonb) ON CONFLICT (provider,event_key) DO NOTHING",
      [eventKey, eventType, reference, JSON.stringify({ event: eventType, eventId: eventId || null, orderNos })]
    );
    await (deps.apply || verifyAndApplyZenithpayPayment)(reference);
    return sendJson(res, 200, { ok: true });
  } catch (error) {
    console.error("[payments/zenithpay-webhook]", error.code || error.message);
    return sendJson(res, 500, { ok: false, error: "Webhook processing failed; ZenithPay may retry." });
  }
};
