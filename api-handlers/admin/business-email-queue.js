"use strict";

const { getPool, getSessionUser, sendJson } = require("../../lib/auth");
const businessEmail = require("../../lib/business-email");

function isAdmin(user) {
  const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.email && allowed.includes(String(user.email).toLowerCase()));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    if (!isAdmin(user)) return sendJson(res, 403, { ok: false, error: "Not authorized." });

    const result = await getPool().query(
      "SELECT s.id AS subscription_id,s.order_id,s.domain,s.mailbox_quantity,s.status AS subscription_status," +
      "o.order_number,o.status AS order_status,o.total_minor,o.currency,o.created_at,u.email AS customer_email," +
      "p.provider AS payment_provider,p.status AS payment_status,p.verified_at " +
      "FROM vf_business_email_subscriptions s " +
      "JOIN vf_orders o ON o.id=s.order_id JOIN vf_users u ON u.id=o.user_id " +
      "JOIN LATERAL (SELECT provider,status,verified_at FROM vf_payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
      "WHERE o.product_type='business_email' AND p.status='paid' AND p.verified_at IS NOT NULL " +
      "AND o.status NOT IN ('completed','failed','refunded') " +
      "ORDER BY o.created_at ASC LIMIT 100"
    );

    const orders = [];
    for (const row of result.rows) {
      const mailboxRows = await getPool().query(
        "SELECT id,email_address,display_name,password_ciphertext,password_iv,password_auth_tag,status " +
        "FROM vf_business_email_mailboxes WHERE subscription_id=$1 ORDER BY created_at,id",
        [row.subscription_id]
      );
      orders.push({
        orderId: row.order_id,
        orderNumber: row.order_number,
        customerEmail: row.customer_email,
        domain: row.domain,
        quantity: Number(row.mailbox_quantity),
        amountMinor: Number(row.total_minor || 0),
        currency: String(row.currency || "USD").toUpperCase(),
        createdAt: row.created_at,
        status: row.subscription_status,
        mailboxes: mailboxRows.rows.map(mailbox => ({
          emailAddress: mailbox.email_address,
          displayName: mailbox.display_name,
          initialPassword: businessEmail.decryptPassword(mailbox),
          status: mailbox.status
        }))
      });
    }
    return sendJson(res, 200, {
      ok: true,
      orders,
      note: "Paid Business Email orders awaiting manual setup. Treat initial mailbox passwords as confidential and do not share this response."
    });
  } catch (error) {
    console.error("[admin/business-email-queue]", error.code || "BUSINESS_EMAIL_QUEUE_FAILED");
    return sendJson(res, 503, { ok: false, error: "The manual Business Email queue is temporarily unavailable." });
  }
};
