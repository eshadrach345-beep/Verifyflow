"use strict";

// Admin view of the referral program: referrers, their earnings and cash payout requests.
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { ensureGrowthSchema } = require("../../lib/growth-schema");
const { syncCommissions, UPLIFT_PERCENT, HOLD_DAYS, MIN_PAYOUT_CENTS } = require("../../lib/referrals");

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
}

const num = value => Number(value || 0);

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    const allowed = adminEmails();
    if (!allowed.length) return sendJson(res, 503, { ok: false, error: "Admin access has not been configured." });
    if (!allowed.includes(String(user.email || "").toLowerCase())) return sendJson(res, 403, { ok: false, error: "You do not have admin access." });
    const db = getPool();
    await ensureGrowthSchema(db);
    const preview = process.env.VERCEL_ENV === "preview";

    if (req.method === "POST") {
      if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
      if (preview) return sendJson(res, 503, { ok: false, error: "Payouts can be updated only on the live admin." });
      let body;
      try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Invalid request." }); }
      const id = Number(body.payoutId);
      const note = String(body.note || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300);
      if (!Number.isSafeInteger(id) || id <= 0) return sendJson(res, 400, { ok: false, error: "Choose a payout request." });
      if (body.action === "mark_paid") {
        const updated = await db.query(
          "UPDATE vf_referral_payouts SET status='paid', paid_at=NOW(), updated_at=NOW(), admin_note=NULLIF($2,'') WHERE id=$1 AND status='requested' RETURNING id",
          [id, note]
        );
        if (!updated.rowCount) return sendJson(res, 409, { ok: false, error: "This payout is no longer awaiting payment." });
        return sendJson(res, 200, { ok: true });
      }
      if (body.action === "reject") {
        if (!note) return sendJson(res, 400, { ok: false, error: "Add a short reason the referrer will see." });
        const updated = await db.query(
          "UPDATE vf_referral_payouts SET status='rejected', updated_at=NOW(), admin_note=$2 WHERE id=$1 AND status='requested' RETURNING id",
          [id, note]
        );
        if (!updated.rowCount) return sendJson(res, 409, { ok: false, error: "This payout is no longer awaiting payment." });
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 400, { ok: false, error: "Unknown action." });
    }

    if (!preview) await syncCommissions(db);
    const [summary, referrers, payouts, recent] = await Promise.all([
      db.query(
        "SELECT (SELECT COUNT(*) FROM vf_referrers) AS referrers, " +
        "(SELECT COUNT(*) FROM vf_user_attribution WHERE referrer_user_id IS NOT NULL) AS referred_customers, " +
        "(SELECT COUNT(*) FROM vf_referral_commissions WHERE status <> 'void') AS orders, " +
        "(SELECT COALESCE(SUM(order_value_cents),0) FROM vf_referral_commissions WHERE status <> 'void') AS sales, " +
        "(SELECT COALESCE(SUM(commission_cents),0) FROM vf_referral_commissions WHERE status = 'pending') AS pending, " +
        "(SELECT COALESCE(SUM(commission_cents),0) FROM vf_referral_commissions WHERE status = 'approved') AS approved, " +
        "(SELECT COALESCE(SUM(amount_cents),0) FROM vf_referral_payouts WHERE status = 'paid') AS paid, " +
        "(SELECT COALESCE(SUM(amount_cents),0) FROM vf_referral_payouts WHERE status = 'requested') AS requested"
      ),
      db.query(
        "SELECT r.code, u.email, u.full_name, r.created_at, " +
        "(SELECT COUNT(*) FROM vf_user_attribution a WHERE a.referrer_user_id = r.user_id) AS signups, " +
        "(SELECT COUNT(DISTINCT e.visitor_id) FROM vf_analytics_events e WHERE e.ref_code = r.code AND e.is_landing) AS visitors, " +
        "COALESCE(c.orders,0) AS orders, COALESCE(c.sales,0) AS sales, COALESCE(c.pending,0) AS pending, COALESCE(c.approved,0) AS approved, " +
        "COALESCE(p.paid,0) AS paid, COALESCE(p.requested,0) AS requested " +
        "FROM vf_referrers r JOIN vf_users u ON u.id = r.user_id " +
        "LEFT JOIN (SELECT referrer_user_id, COUNT(*) FILTER (WHERE status<>'void') AS orders, SUM(order_value_cents) FILTER (WHERE status<>'void') AS sales, " +
        "SUM(commission_cents) FILTER (WHERE status='pending') AS pending, SUM(commission_cents) FILTER (WHERE status='approved') AS approved " +
        "FROM vf_referral_commissions GROUP BY referrer_user_id) c ON c.referrer_user_id = r.user_id " +
        "LEFT JOIN (SELECT referrer_user_id, SUM(amount_cents) FILTER (WHERE status='paid') AS paid, SUM(amount_cents) FILTER (WHERE status='requested') AS requested " +
        "FROM vf_referral_payouts GROUP BY referrer_user_id) p ON p.referrer_user_id = r.user_id " +
        "ORDER BY COALESCE(c.sales,0) DESC, signups DESC, r.created_at DESC LIMIT 200"
      ),
      db.query(
        "SELECT p.id, p.amount_cents, p.method, p.details, p.status, p.admin_note, p.created_at, p.paid_at, u.email, u.full_name, r.code " +
        "FROM vf_referral_payouts p JOIN vf_users u ON u.id = p.referrer_user_id LEFT JOIN vf_referrers r ON r.user_id = p.referrer_user_id " +
        "ORDER BY (p.status = 'requested') DESC, p.created_at DESC LIMIT 100"
      ),
      db.query(
        "SELECT c.order_value_cents, c.commission_cents, c.status, c.created_at, o.order_number, o.product_name, o.total_minor, " +
        "ru.email AS referrer_email, cu.email AS customer_email FROM vf_referral_commissions c " +
        "JOIN vf_orders o ON o.id = c.order_id JOIN vf_users ru ON ru.id = c.referrer_user_id JOIN vf_users cu ON cu.id = c.referred_user_id " +
        "ORDER BY c.created_at DESC LIMIT 100"
      )
    ]);
    const s = summary.rows[0] || {};
    return sendJson(res, 200, {
      ok: true,
      rules: { upliftPercent: UPLIFT_PERCENT, holdDays: HOLD_DAYS, minPayoutCents: MIN_PAYOUT_CENTS },
      summary: {
        referrers: num(s.referrers), referredCustomers: num(s.referred_customers), orders: num(s.orders), salesCents: num(s.sales),
        pendingCents: num(s.pending), approvedCents: num(s.approved), paidCents: num(s.paid), requestedCents: num(s.requested),
        owedCents: Math.max(0, num(s.approved) - num(s.paid) - num(s.requested))
      },
      referrers: referrers.rows.map(r => ({
        code: r.code, email: r.email, name: r.full_name, createdAt: r.created_at, visitors: num(r.visitors), signups: num(r.signups),
        orders: num(r.orders), salesCents: num(r.sales), pendingCents: num(r.pending), approvedCents: num(r.approved),
        paidCents: num(r.paid), requestedCents: num(r.requested), availableCents: Math.max(0, num(r.approved) - num(r.paid) - num(r.requested))
      })),
      payouts: payouts.rows.map(r => ({
        id: Number(r.id), amountCents: num(r.amount_cents), method: r.method, details: r.details || {}, status: r.status, note: r.admin_note || "",
        createdAt: r.created_at, paidAt: r.paid_at, email: r.email, name: r.full_name, code: r.code
      })),
      commissions: recent.rows.map(r => ({
        orderNumber: r.order_number, product: r.product_name, customerPaidCents: num(r.total_minor), orderValueCents: num(r.order_value_cents),
        commissionCents: num(r.commission_cents), status: r.status, createdAt: r.created_at, referrer: r.referrer_email, customer: r.customer_email
      }))
    });
  } catch (error) {
    if (error && error.code === "42P01") {
      return sendJson(res, 503, { ok: false, error: "Referral tables are not installed yet. They are created automatically by the next Production deployment." });
    }
    console.error("[admin/referrals]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Referral data is temporarily unavailable." });
  }
};
