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
      "SELECT s.id AS subscription_id,s.order_id,s.domain,s.mailbox_quantity,s.status AS subscription_status,s.dkim_records," +
      "s.domain_status,s.seats_status,s.dns_status,s.last_error_code AS subscription_error_code,s.last_error_message AS subscription_error_message," +
      "o.order_number,o.status AS order_status,o.total_minor,o.currency,o.created_at,u.email AS customer_email," +
      "p.provider AS payment_provider,p.status AS payment_status,p.verified_at," +
      "j.status AS fulfilment_status,j.last_error_code AS fulfilment_error_code,j.last_error_message AS fulfilment_error_message " +
      "FROM vf_business_email_subscriptions s " +
      "JOIN vf_orders o ON o.id=s.order_id JOIN vf_users u ON u.id=o.user_id " +
      "JOIN LATERAL (SELECT provider,status,verified_at FROM vf_payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
      "LEFT JOIN vf_fulfilment_jobs j ON j.order_id=s.order_id " +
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
        orderStatus: row.order_status,
        fulfilmentStatus: row.fulfilment_status || null,
        domainStatus: row.domain_status,
        seatsStatus: row.seats_status,
        dnsStatus: row.dns_status,
        lastErrorCode: row.subscription_error_code || row.fulfilment_error_code || null,
        lastErrorMessage: String(row.subscription_error_message || row.fulfilment_error_message || "").slice(0, 500),
        dnsRecords: [
          { host: "@", type: "MX", value: "mail.op-email.eu", priority: 10 },
          { host: "autodiscover", type: "CNAME", value: "mail.op-email.eu" },
          { host: "autoconfig", type: "CNAME", value: "mail.op-email.eu" },
          { host: "@", type: "TXT", value: "v=spf1 mx a -all" },
          ...(Array.isArray(row.dkim_records) ? row.dkim_records : []).map(record => ({
            host: String(record.host || "@"),
            type: String(record.type || "TXT").toUpperCase(),
            value: String(record.value || "")
          })).filter(record => record.value && ["TXT", "CNAME"].includes(record.type))
        ],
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
      dnsAutomationConfigured: businessEmail.dnsAutomationConfigured(),
      note: businessEmail.dnsAutomationConfigured()
        ? "Paid Business Email orders that need owner attention after the automatic Openprovider attempt is unavailable or incomplete. Initial mailbox passwords are confidential."
        : "Openprovider mailbox provisioning is attempted automatically. NameSilo DNS automation is not configured; apply the DNS records shown on each fallback order manually. Initial mailbox passwords are confidential."
    });
  } catch (error) {
    console.error("[admin/business-email-queue]", error.code || "BUSINESS_EMAIL_QUEUE_FAILED");
    return sendJson(res, 503, { ok: false, error: "The manual Business Email queue is temporarily unavailable." });
  }
};
