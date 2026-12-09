"use strict";
// Telegram bot webhook: admin replies to forwarded support messages go back to the customer.
const { getPool, sendJson, readJson } = require("../lib/auth");
const { verifyWebhookSecret, handleTelegramUpdate } = require("../lib/support-telegram");
const { ensureSupportSchema } = require("../lib/support-schema");

module.exports = async function handler(req, res, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!verifyWebhookSecret(req.headers?.["x-telegram-bot-api-secret-token"])) {
    return sendJson(res, 401, { ok: false, error: "Unauthorized." });
  }
  let update;
  try { update = await readJson(req); }
  catch { return sendJson(res, 200, { ok: true, status: "unreadable" }); }
  try {
    const db = deps.pool || getPool();
    await ensureSupportSchema(db);
    const status = await (deps.handle || handleTelegramUpdate)(update, db);
    return sendJson(res, 200, { ok: true, status });
  } catch (error) {
    console.error("[telegram-webhook]", error.code || error.message);
    // Telegram retries non-2xx answers; a failed reply is reported in the chat instead.
    return sendJson(res, 200, { ok: true, status: "error" });
  }
};
