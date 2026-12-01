"use strict";
const { sendJson } = require("../../lib/auth");
const { verifyIpnSignature } = require("../../lib/nowpayments");
const { applyNowpaymentsUpdate } = require("../../lib/nowpayments-apply");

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

    const result = await applyNowpaymentsUpdate(payload, { source: "webhook" });
    return sendJson(res, result.httpStatus, result.body);
  } catch (error) {
    console.error("[payments/nowpayments-webhook]", error.code || error.message);
    return sendJson(res, 500, { ok: false, error: "Webhook processing failed; NOWPayments may retry." });
  }
};

module.exports.config = { api: { bodyParser: false } };
