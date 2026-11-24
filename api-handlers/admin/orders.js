const { getPool, getSessionUser, sendJson } = require("../../lib/auth");
const { calculateOrderEconomics } = require("../../lib/order-profit");

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });

    const allowed = adminEmails();
    if (!allowed.length) {
      return sendJson(res, 503, {
        ok: false,
        error: "Admin access has not been configured. Set VERIFYFLOW_ADMIN_EMAILS in the server environment."
      });
    }
    if (!allowed.includes(String(user.email || "").toLowerCase())) {
      return sendJson(res, 403, { ok: false, error: "You do not have admin access." });
    }

    const result = await getPool().query(
      `SELECT
         o.id, o.order_number, o.product_type, o.product_name, o.provider,
         COALESCE(NULLIF(o.metadata->>'platform', ''), CASE o.product_type
           WHEN 'sms_otp' THEN 'SMS'
           WHEN 'long_term_number' THEN 'Long-term numbers'
           WHEN 'dedicated_number' THEN 'Dedicated numbers'
           WHEN 'esim' THEN 'eSIM'
           WHEN 'hlr_lookup' THEN 'HLR lookups'
           WHEN 'mobile_proxy' THEN 'Mobile proxies'
           ELSE 'Other'
         END) AS platform,
         o.status, o.currency, o.subtotal_minor, o.total_minor, o.metadata,
         o.supplier_order_id, o.created_at, o.updated_at,
         j.status AS fulfilment_status, j.supplier_status,
         j.supplier_cost_minor, j.supplier_currency,
         j.last_error_code, j.last_error_message,
         u.email AS customer_email,
         p.status AS payment_status,
         p.amount_minor AS payment_amount_minor,
         p.currency AS payment_currency,
         p.payment_reference
       FROM vf_orders o
       JOIN vf_users u ON u.id = o.user_id
       LEFT JOIN vf_fulfilment_jobs j ON j.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT status, amount_minor, currency, payment_reference
         FROM vf_payments
         WHERE order_id = o.id
         ORDER BY created_at DESC
         LIMIT 1
       ) p ON TRUE
       ORDER BY o.created_at DESC
       LIMIT 200`
    );

    const orders = result.rows.map(row => ({
      id: row.id,
      orderNumber: row.order_number,
      productType: row.product_type,
      productName: row.product_name,
      supplier: row.provider,
      platform: row.platform,
      status: row.status,
      currency: row.currency,
      subtotalMinor: Number(row.subtotal_minor || 0),
      totalMinor: Number(row.total_minor || 0),
      supplierOrderId: row.supplier_order_id,
      fulfilmentStatus: row.fulfilment_status || "not_queued",
      supplierStatus: row.supplier_status,
      ...calculateOrderEconomics({
        metadata: row.metadata,
        supplierCostMinor: row.supplier_cost_minor,
        supplierCurrency: row.supplier_currency,
        subtotalMinor: row.subtotal_minor,
        orderCurrency: row.currency,
        eurUsdRate: process.env.VERIFYFLOW_EUR_USD_RATE
      }),
      lastErrorCode: row.last_error_code,
      lastErrorMessage: row.last_error_message,
      customerEmail: row.customer_email,
      paymentStatus: row.payment_status || "not_started",
      paymentAmountMinor: row.payment_amount_minor == null ? null : Number(row.payment_amount_minor),
      paymentCurrency: String(row.payment_currency || row.currency || "USD").toUpperCase(),
      paymentReference: row.payment_reference,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));

    const fundingMap = new Map();
    for (const order of orders) {
      if (!order.supplier ||
          !["paid", "processing", "completed"].includes(order.status) || order.paymentStatus !== "paid") continue;
      // Include every supplier in the owner report, not only the original OTP/SMM/RDP providers.
      // Keep currencies separate so unlike supplier amounts are never added together.
      const key = order.supplier + "::" + order.platform + "::" + order.supplierCurrency + "::" + order.paymentCurrency;
      const current = fundingMap.get(key) || {
        supplier: order.supplier,
        platform: order.platform,
        currency: order.paymentCurrency,
        orders: 0,
        amountMinor: 0,
        supplierCostMinor: 0,
        grossMarginMinor: 0,
        supplierCurrency: order.supplierCurrency,
        salesUsdMinor: 0,
        ordersWithQuotedCost: 0,
        ordersWithActualCost: 0,
        awaitingSupplierSubmission: 0,
        needsAttention: 0
      };
      current.orders += 1;
      if (current.currency === order.paymentCurrency) current.amountMinor += order.paymentAmountMinor ?? order.totalMinor;
      if (order.salePriceMinor != null) current.salesUsdMinor += order.salePriceMinor;
      if (order.supplierCostMinor != null && current.supplierCurrency === order.supplierCurrency) {
        current.supplierCostMinor += order.supplierCostMinor;
        if (order.grossProfitMinor != null) current.grossMarginMinor += order.grossProfitMinor;
        current.ordersWithQuotedCost += 1;
        if (order.supplierCostSource === "actual") current.ordersWithActualCost += 1;
      }
      if (!order.supplierOrderId) current.awaitingSupplierSubmission += 1;
      if (["failed", "unknown"].includes(order.fulfilmentStatus)) current.needsAttention += 1;
      fundingMap.set(key, current);
    }

    return sendJson(res, 200, {
      ok: true,
      updatedAt: new Date().toISOString(),
      orders,
      fundingSummary: Array.from(fundingMap.values()).sort((a, b) =>
        b.awaitingSupplierSubmission - a.awaitingSupplierSubmission ||
        b.amountMinor - a.amountMinor
      ),
      note: "Supplier cost is the saved actual charge when available, otherwise the original supplier quote. Gross profit is retail price before VAT minus supplier cost, shown in USD and before payment fees, refunds, operating costs or admin pay. NGN customer payments are displayed separately and are not mixed with USD supplier costs."
    });
  } catch (error) {
    console.error("[admin/orders]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "The admin order report is temporarily unavailable." });
  }
};
