"use strict";
const { createHash } = require("node:crypto");
const { getPool, sendJson } = require("../../lib/auth");
const { verifyIpnSignature } = require("../../lib/nowpayments");
const { postWalletTransaction } = require("../../lib/wallet");
const { enqueuePaidOrder, processFulfilmentForOrder } = require("../../lib/fulfilment");
const { notifyWalletDeposit } = require("../../lib/telegram");
const { queueDepositEmail } = require("../../lib/customer-emails");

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

module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Payment webhooks are accepted only by the live VerifyFlow deployment." });
  try {
    const raw = await readRawBody(req);
    let payload;
    try { payload = JSON.parse(raw.toString("utf8")); } catch { return sendJson(res, 400, { ok: false, error: "Invalid webhook payload." }); }
    if (!verifyIpnSignature(payload, req.headers["x-nowpayments-sig"])) {
      return sendJson(res, 401, { ok: false, error: "Invalid webhook signature." });
    }

    const reference = String(payload.order_id || "").trim();
    const paymentId = String(payload.payment_id || "").trim();
    const status = String(payload.payment_status || "").toLowerCase();
    if (!reference || !paymentId) return sendJson(res, 400, { ok: false, error: "Missing payment reference." });

    const pool = getPool();
    const safePayload = {
      payment_id: paymentId, payment_status: status, order_id: reference,
      price_amount: payload.price_amount ?? null, price_currency: payload.price_currency || null,
      pay_currency: payload.pay_currency || null, actually_paid: payload.actually_paid ?? null,
      parent_payment_id: payload.parent_payment_id ?? null
    };
    const eventKey = createHash("sha256").update(JSON.stringify(safePayload)).digest("hex");
    await pool.query(
      "INSERT INTO vf_payment_webhook_events (provider,event_key,event_type,payment_reference,payload) VALUES ('nowpayments',$1,$2,$3,$4::jsonb) ON CONFLICT (provider,event_key) DO NOTHING",
      [eventKey, "payment." + status, reference, JSON.stringify(safePayload)]
    );

    const client = await pool.connect();
    let fulfilOrderId = null;
    let fulfilmentAllowed = false;
    try {
      await client.query("BEGIN");
      const topupResult = await client.query(
        "SELECT t.*,u.email,u.full_name FROM vf_wallet_topups t JOIN vf_users u ON u.id=t.user_id WHERE t.payment_reference=$1 AND t.provider='nowpayments' FOR UPDATE OF t", [reference]
      );
      if (topupResult.rowCount) {
        const topup = topupResult.rows[0];
        const amountMatches = String(payload.price_currency || "").toLowerCase() === "usd" &&
          Math.round(Number(payload.price_amount) * 100) === Number(topup.payment_amount_minor) &&
          !payload.parent_payment_id;
        const refunded = status === "refunded";
        const paid = status === "finished" && amountMatches && topup.status !== "reversed";
        const next = refunded ? "reversed" : paid ? "paid" : status === "failed" || status === "expired" ? status : "pending";
        await client.query(
          "UPDATE vf_wallet_topups SET status=CASE WHEN status='reversed' THEN 'reversed' WHEN $7 THEN 'reversed' WHEN status='paid' THEN 'paid' ELSE $2 END, provider_status=$3, transaction_reference=$4, provider_response=COALESCE(provider_response,'{}'::jsonb) || $5::jsonb, verified_at=CASE WHEN $6 THEN NOW() ELSE verified_at END, updated_at=NOW() WHERE id=$1",
          [topup.id, amountMatches ? next : "amount_mismatch", status, paymentId, JSON.stringify(safePayload), paid, refunded]
        );
        const depositCredited = paid && topup.status !== "paid";
        if (depositCredited) {
          await postWalletTransaction(client, {
            userId: topup.user_id, amountMinor: Number(topup.wallet_amount_minor),
            type: "deposit", referenceType: "wallet_topup", referenceId: topup.id,
            description: "NOWPayments crypto wallet deposit",
            metadata: { paymentReference: reference, providerPaymentId: paymentId, payCurrency: payload.pay_currency || null }
          });
        }
        if (refunded && topup.status === "paid") {
          await postWalletTransaction(client, {
            userId: topup.user_id, amountMinor: -Number(topup.wallet_amount_minor),
            type: "reversal", referenceType: "wallet_topup_reversal", referenceId: topup.id,
            description: "Reversal of refunded NOWPayments wallet deposit",
            metadata: { paymentReference: reference, providerPaymentId: paymentId, reason: "Provider reported a refund" }
          });
        }
        await client.query("COMMIT");
        if (depositCredited) {
          queueDepositEmail(topup, "Crypto");
          await notifyWalletDeposit(topup, "Crypto (NOWPayments)");
        }
        return sendJson(res, 200, { ok: true, processed: paid, status: next });
      }

      const paymentResult = await client.query(
        "SELECT p.id AS payment_id,p.order_id,p.payment_reference,p.currency,p.amount_minor,p.status AS payment_status,o.status AS order_status,o.provider AS order_provider,o.user_id,o.metadata AS order_metadata " +
        "FROM vf_payments p JOIN vf_orders o ON o.id=p.order_id WHERE p.payment_reference=$1 AND p.provider='nowpayments' FOR UPDATE OF p,o",
        [reference]
      );
      if (!paymentResult.rowCount) {
        await client.query("COMMIT");
        return sendJson(res, 200, { ok: true, ignored: true });
      }
      const p = paymentResult.rows[0];
      const amountMatches = String(payload.price_currency || "").toLowerCase() === "usd" &&
        String(p.currency).trim().toUpperCase() === "USD" &&
        Math.round(Number(payload.price_amount) * 100) === Number(p.amount_minor) &&
        !payload.parent_payment_id;
      const refunded = status === "refunded";
      const paid = status === "finished" && amountMatches && p.payment_status !== "reversed";
      const next = refunded ? "reversed" : paid ? "paid" : status === "failed" || status === "expired" ? status : "pending";
      await client.query(
        "UPDATE vf_payments SET status=CASE WHEN status='reversed' THEN 'reversed' WHEN $7 THEN 'reversed' WHEN status='paid' THEN 'paid' ELSE $2 END,provider_status=$3,transaction_reference=$4,provider_response=$5::jsonb,verified_at=CASE WHEN $6 THEN NOW() ELSE verified_at END,updated_at=NOW() WHERE id=$1",
        [p.payment_id, amountMatches ? next : "amount_mismatch", status, paymentId, JSON.stringify(safePayload), paid, refunded]
      );
      if (refunded) {
        await client.query(
          "UPDATE vf_orders SET status='refunded',updated_at=NOW() WHERE id=$1 AND status IN ('awaiting_payment','paid','processing','completed')",
          [p.order_id]
        );
        await client.query(
          "INSERT INTO vf_order_events(order_id,event_type,message,details) VALUES($1,'payment_reversed','NOWPayments reported that this payment was refunded. Review supplier cost and fulfilment status.',$2::jsonb)",
          [p.order_id, JSON.stringify({ paymentReference: reference, providerPaymentId: paymentId, providerStatus: status })]
        );
      }
      if (paid && p.payment_status !== "paid" && p.order_status === "awaiting_payment") {
        await client.query("UPDATE vf_orders SET status='paid',updated_at=NOW() WHERE id=$1 AND status='awaiting_payment'", [p.order_id]);
        await client.query(
          "INSERT INTO vf_order_events(order_id,event_type,message,details) VALUES($1,'payment_confirmed','Payment verified with NOWPayments.',$2::jsonb)",
          [p.order_id, JSON.stringify({ paymentReference: reference, providerPaymentId: paymentId, payCurrency: payload.pay_currency || null })]
        );
        await enqueuePaidOrder(client, p.order_id);
        fulfilOrderId = p.order_id;
        fulfilmentAllowed = !p.order_metadata?.sandboxTest;
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    if (fulfilOrderId && fulfilmentAllowed && process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true") {
      try { await processFulfilmentForOrder(fulfilOrderId); }
      catch (error) { console.error("[nowpayments fulfilment]", error.code || error.message); }
    }
    return sendJson(res, 200, { ok: true, processed: status === "finished" });
  } catch (error) {
    console.error("[payments/nowpayments-webhook]", error.code || error.message);
    return sendJson(res, 500, { ok: false, error: "Webhook processing failed; NOWPayments may retry." });
  }
};

module.exports.config = { api: { bodyParser: false } };
