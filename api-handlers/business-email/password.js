"use strict";

const { getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const businessEmail = require("../../lib/business-email");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Submit a valid mailbox request." }); }
  const mailboxId = String(body.mailboxId || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mailboxId)) {
    return sendJson(res, 400, { ok: false, error: "Choose a valid mailbox." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to view this mailbox password." });
    const result = await businessEmail.getMailboxPasswordForUser(user.id, mailboxId);
    return sendJson(res, 200, { ok: true, ...result });
  } catch (error) {
    if (error.status === 404) return sendJson(res, 404, { ok: false, error: error.message });
    console.error("[business-email/password]", error.code || "BUSINESS_EMAIL_PASSWORD_FAILED");
    return sendJson(res, 503, { ok: false, error: "The mailbox password could not be retrieved." });
  }
};
