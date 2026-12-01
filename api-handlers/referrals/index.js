"use strict";

// Customer "Refer & earn" API: the customer's referral link, earnings and cash payout requests.
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { sendAdminTelegram } = require("../../lib/telegram");
const { ensureGrowthSchema } = require("../../lib/growth-schema");
const {
  UPLIFT_PERCENT, HOLD_DAYS, MIN_PAYOUT_CENTS, getOrCreateReferrer, syncCommissions, referrerBalance, maskEmail
} = require("../../lib/referrals");

const clean = (value, max) => String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function siteOrigin(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "verifyflow.us.ci").split(",")[0].trim();
  return (/^localhost(:\d+)?$/.test(host) ? "http://" : "https://") + host;
}

function payoutDetails(method, input) {
  const d = input && typeof input === "object" ? input : {};
  if (method === "bank") {
    const details = {
      bankName: clean(d.bankName, 80),
      accountNumber: clean(d.accountNumber, 34).replace(/\s+/g, ""),
      accountName: clean(d.accountName, 120),
      country: clean(d.country, 60) || "Nigeria"
    };
    if (details.bankName.length < 2 || !/^[A-Za-z0-9]{6,34}$/.test(details.accountNumber) || details.accountName.length < 3) {
      throw Object.assign(new Error("Enter your bank name, account number and account name."), { status: 400 });
    }
    return details;
  }
  if (method === "usdt") {
    const details = { network: clean(d.network, 20).toUpperCase() || "TRC20", address: clean(d.address, 120) };
    if (!["TRC20", "BEP20", "ERC20"].includes(details.network) || !/^[A-Za-z0-9]{26,100}$/.test(details.address)) {
      throw Object.assign(new Error("Enter a valid USDT wallet address and network (TRC20, BEP20 or ERC20)."), { status: 400 });
    }
    return details;
  }
  throw Object.assign(new Error("Choose bank transfer or USDT for your payout."), { status: 400 });
}

async function overview(db, req, user) {
  // Preview deployments share the live database, so they only read.
  const preview = process.env.VERCEL_ENV === "preview";
  const existing = preview ? await db.query("SELECT code, created_at FROM vf_referrers WHERE user_id = $1", [user.id]) : null;
  const referrer = preview ? (existing.rows[0] || { code: "PREVIEW0" }) : await getOrCreateReferrer(db, user.id);
  if (!preview) await syncCommissions(db, user.id);
  const [balance, stats, commissions, payouts] = await Promise.all([
    referrerBalance(db, user.id),
    db.query(
      "SELECT " +
      "(SELECT COUNT(DISTINCT visitor_id) FROM vf_analytics_events WHERE ref_code = $2 AND event_type = 'pageview' AND is_landing) AS visitors, " +
      "(SELECT COUNT(*) FROM vf_analytics_events WHERE ref_code = $2 AND event_type = 'pageview' AND is_landing) AS visits, " +
      "(SELECT COUNT(*) FROM vf_user_attribution WHERE referrer_user_id = $1) AS signups, " +
      "(SELECT COUNT(*) FROM vf_referral_commissions WHERE referrer_user_id = $1 AND status <> 'void') AS orders, " +
      "(SELECT COALESCE(SUM(order_value_cents),0) FROM vf_referral_commissions WHERE referrer_user_id = $1 AND status <> 'void') AS sales",
      [user.id, referrer.code]
    ),
    db.query(
      "SELECT c.id, c.order_value_cents, c.commission_cents, c.status, c.created_at, o.product_name, u.email " +
      "FROM vf_referral_commissions c JOIN vf_orders o ON o.id = c.order_id JOIN vf_users u ON u.id = c.referred_user_id " +
      "WHERE c.referrer_user_id = $1 ORDER BY c.created_at DESC LIMIT 100",
      [user.id]
    ),
    db.query(
      "SELECT id, amount_cents, method, status, admin_note, created_at, paid_at FROM vf_referral_payouts WHERE referrer_user_id = $1 ORDER BY created_at DESC LIMIT 50",
      [user.id]
    )
  ]);
  const s = stats.rows[0] || {};
  return {
    ok: true,
    code: referrer.code,
    link: siteOrigin(req) + "/?ref=" + referrer.code,
    commissionPercent: UPLIFT_PERCENT,
    holdDays: HOLD_DAYS,
    minPayoutCents: MIN_PAYOUT_CENTS,
    balance,
    stats: {
      visits: Number(s.visits || 0), visitors: Number(s.visitors || 0), signups: Number(s.signups || 0),
      orders: Number(s.orders || 0), salesCents: Number(s.sales || 0)
    },
    commissions: commissions.rows.map(row => ({
      id: Number(row.id),
      product: row.product_name,
      customer: maskEmail(row.email),
      orderValueCents: Number(row.order_value_cents),
      commissionCents: Number(row.commission_cents),
      status: row.status,
      createdAt: row.created_at
    })),
    payouts: payouts.rows.map(row => ({
      id: Number(row.id), amountCents: Number(row.amount_cents), method: row.method, status: row.status,
      note: row.admin_note || "", createdAt: row.created_at, paidAt: row.paid_at
    }))
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Sign in to see your referral link and earnings." });
    const db = getPool();
    await ensureGrowthSchema(db);

    if (req.method === "GET") return sendJson(res, 200, await overview(db, req, user));

    if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
    if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Payout requests are available only on the live VerifyFlow website." });
    let body;
    try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Please submit a valid request." }); }
    if (body.action !== "payout") return sendJson(res, 400, { ok: false, error: "Unknown request." });

    const method = String(body.method || "").toLowerCase();
    let details;
    try { details = payoutDetails(method, body.details); }
    catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }

    await getOrCreateReferrer(db, user.id);
    await syncCommissions(db, user.id);
    const balance = await referrerBalance(db, user.id);
    if (balance.requestedCents > 0) return sendJson(res, 409, { ok: false, error: "You already have a payout request being processed." });
    if (balance.availableCents < MIN_PAYOUT_CENTS) {
      return sendJson(res, 400, { ok: false, error: "You can request a payout once you have at least $" + (MIN_PAYOUT_CENTS / 100).toFixed(2) + " available." });
    }
    const amount = balance.availableCents;
    let created;
    try {
      created = await db.query(
        "INSERT INTO vf_referral_payouts (referrer_user_id, amount_cents, method, details) VALUES ($1, $2, $3, $4::jsonb) RETURNING id",
        [user.id, amount, method, JSON.stringify(details)]
      );
    } catch (error) {
      if (error.code === "23505") return sendJson(res, 409, { ok: false, error: "You already have a payout request being processed." });
      throw error;
    }
    sendAdminTelegram(
      "💸 REFERRAL PAYOUT REQUEST\n" +
      "Referrer: " + user.email + "\n" +
      "Amount: $" + (amount / 100).toFixed(2) + "\n" +
      "Method: " + (method === "bank" ? "Bank transfer" : "USDT " + details.network) + "\n" +
      "Open Admin → Referrals to pay and mark it paid."
    ).catch(() => {});
    return sendJson(res, 200, { ok: true, payoutId: Number(created.rows[0].id), amountCents: amount });
  } catch (error) {
    if (error && error.code === "42P01") return sendJson(res, 503, { ok: false, error: "The referral program is being set up. Please try again shortly." });
    console.error("[referrals]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Your referral details are temporarily unavailable." });
  }
};
