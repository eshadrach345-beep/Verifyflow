"use strict";

const { getPool, getSessionUser, sendJson } = require("../../lib/auth");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to view this invoice." });
    const orderId = String(req.query?.orderId || "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
      return sendJson(res, 400, { ok: false, error: "The order reference is invalid." });
    }
    const result = await getPool().query(
      "SELECT i.invoice_number,i.supplier_name,i.supplier_address,i.supplier_tax_id,i.supplier_registration_number," +
      "i.customer_name,i.customer_email,i.billing_country,i.tax_country,i.tax_treatment,i.currency," +
      "i.subtotal_minor,i.vat_rate,i.vat_minor,i.total_minor,i.export_service_confirmed,i.issued_at," +
      "o.order_number,o.product_name " +
      "FROM vf_tax_invoices i JOIN vf_orders o ON o.id=i.order_id " +
      "WHERE i.order_id=$1 AND i.user_id=$2 LIMIT 1",
      [orderId,user.id]
    );
    if (!result.rowCount) return sendJson(res, 404, { ok: false, error: "No tax invoice was found for this order." });
    return sendJson(res, 200, { ok: true, invoice: result.rows[0] });
  } catch (error) {
    console.error("[account/invoice]", error.code || "INVOICE_LOAD_FAILED");
    return sendJson(res, 503, { ok: false, error: "The tax invoice could not be loaded right now." });
  }
};
