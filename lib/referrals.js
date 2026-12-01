"use strict";

// Cash referral program.
//
// Customers who arrive through a referral link see and pay store prices that include a
// 5% referral allowance. The allowance funds the referrer's commission, so referral
// payouts never come out of VerifyFlow's normal margin. Every price the customer sees
// already includes it, and checkout never charges more than the price shown.
//
// The referrer's dashboard reports each order's value without the allowance (the normal
// product price) and their commission (the allowance actually collected).

const { randomInt } = require("node:crypto");
const { normalizeRefCode } = require("./attribution");

const UPLIFT_PERCENT = 5;
const HOLD_DAYS = 7;
const MIN_PAYOUT_CENTS = 1000;
const COOKIE_DAYS = 365;
const REF_COOKIE = "vf_ref";
const PRICING_FLAG_COOKIE = "vf_rp";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Price fields in public catalogue and quote responses that customers see.
const PRICE_KEYS = new Set([
  "priceCents", "retailPriceCents", "salePriceCents", "pricePer1000Minor",
  "pricePerMailboxMinor", "pricePerGbCents", "monthlyEquivCents", "totalCents", "fromPriceCents"
]);

// Catalogue and quote routes whose prices follow the referral price list (requested with ?rp=1).
const PRICED_ROUTES = new Set([
  "catalog", "marketing-catalog", "proxies/catalog", "proxies/quote",
  "cloudzy/catalog", "cloudzy/quote", "business-email/overview"
]);

function upliftCents(baseCents) {
  const base = Number(baseCents);
  if (!Number.isSafeInteger(base) || base <= 0) return base;
  return Math.ceil(base * (100 + UPLIFT_PERCENT) / 100 - 1e-9);
}

/** Applies the referral price list to every customer-facing price field in a JSON value. */
function upliftPrices(value, depth = 0) {
  if (depth > 12 || value == null) return value;
  if (Array.isArray(value)) return value.map(item => upliftPrices(item, depth + 1));
  if (typeof value !== "object") return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (PRICE_KEYS.has(key) && Number.isSafeInteger(Number(item)) && Number(item) > 0 && (typeof item === "number" || /^\d+$/.test(String(item)))) {
      const raised = upliftCents(Number(item));
      out[key] = typeof item === "string" ? String(raised) : raised;
    } else {
      out[key] = upliftPrices(item, depth + 1);
    }
  }
  return out;
}

/**
 * Wraps a route handler so a request with ?rp=1 gets referral prices. The flag is part of the
 * URL, so shared CDN caches keep the two price lists apart.
 */
function withReferralPrices(handler) {
  return async function referralPricedRoute(req, res) {
    let flagged = String(req.query?.rp || "") === "1";
    try { flagged = flagged || new URL(String(req.url || "/"), "https://verifyflow.invalid").searchParams.get("rp") === "1"; } catch {}
    if (!flagged) return handler(req, res);
    const end = res.end.bind(res);
    res.end = function patchedEnd(chunk, ...rest) {
      try {
        const type = String(res.getHeader?.("Content-Type") || "");
        if (chunk != null && /json/i.test(type)) {
          const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
          const body = JSON.stringify(upliftPrices(JSON.parse(text)));
          if (res.getHeader?.("Content-Length") != null) res.setHeader("Content-Length", Buffer.byteLength(body));
          return end(body, ...rest);
        }
      } catch {}
      return end(chunk, ...rest);
    };
    return handler(req, res);
  };
}

function readCookieValue(req, name) {
  const header = String(req?.headers?.cookie || "");
  const match = header.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  if (!match) return "";
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

function appendSetCookie(res, cookie) {
  const existing = res.getHeader?.("Set-Cookie");
  const list = existing == null ? [] : Array.isArray(existing) ? existing : [String(existing)];
  res.setHeader("Set-Cookie", [...list, cookie]);
}

function secureFlag() {
  return process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
}

function setReferralCookies(res, code) {
  const age = COOKIE_DAYS * 86400;
  appendSetCookie(res, REF_COOKIE + "=" + code + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + age + secureFlag());
  appendSetCookie(res, PRICING_FLAG_COOKIE + "=1; Path=/; SameSite=Lax; Max-Age=" + age + secureFlag());
}

function clearReferralCookies(res) {
  appendSetCookie(res, REF_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + secureFlag());
  appendSetCookie(res, PRICING_FLAG_COOKIE + "=; Path=/; SameSite=Lax; Max-Age=0" + secureFlag());
}

function requestRefCode(req) {
  return normalizeRefCode(readCookieValue(req, REF_COOKIE));
}

function newCode() {
  let code = "";
  for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

async function getOrCreateReferrer(db, userId) {
  const found = await db.query("SELECT code, created_at FROM vf_referrers WHERE user_id = $1", [userId]);
  if (found.rowCount) return found.rows[0];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const created = await db.query(
      "INSERT INTO vf_referrers (user_id, code) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING code, created_at",
      [userId, newCode()]
    );
    if (created.rowCount) return created.rows[0];
    const again = await db.query("SELECT code, created_at FROM vf_referrers WHERE user_id = $1", [userId]);
    if (again.rowCount) return again.rows[0];
  }
  throw Object.assign(new Error("A referral code could not be created."), { code: "REFERRAL_CODE_FAILED" });
}

async function referrerForCode(db, code) {
  const normalized = normalizeRefCode(code);
  if (!normalized) return null;
  const result = await db.query("SELECT user_id FROM vf_referrers WHERE code = $1", [normalized]);
  return result.rowCount ? { code: normalized, userId: result.rows[0].user_id } : null;
}

/**
 * Links an account to a referrer once: at sign-up, or on a later visit through a referral link
 * while the account has no referrer yet. Self-referral is ignored.
 */
async function bindReferral(db, userId, code, firstTouch = {}) {
  const referrer = await referrerForCode(db, code);
  const referrerId = referrer && referrer.userId !== userId ? referrer.userId : null;
  const result = await db.query(
    "INSERT INTO vf_user_attribution (user_id, visitor_id, ref_code, referrer_user_id, first_channel, first_source, first_campaign, first_landing, first_seen_at) " +
    "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) " +
    "ON CONFLICT (user_id) DO UPDATE SET ref_code = COALESCE(vf_user_attribution.ref_code, EXCLUDED.ref_code), " +
    "referrer_user_id = COALESCE(vf_user_attribution.referrer_user_id, EXCLUDED.referrer_user_id), " +
    "visitor_id = COALESCE(vf_user_attribution.visitor_id, EXCLUDED.visitor_id) RETURNING ref_code, referrer_user_id",
    [userId, firstTouch.visitorId || null, referrerId ? referrer.code : null, referrerId,
      firstTouch.channel || null, firstTouch.source || null, firstTouch.campaign || null, firstTouch.landing || null,
      firstTouch.at ? new Date(firstTouch.at) : null]
  );
  const row = result.rows?.[0];
  return row && row.referrer_user_id ? String(row.ref_code || "") : "";
}

/** The referral that applies to this customer's purchases, or null. */
async function referralForCustomer(db, userId) {
  try {
    const result = await db.query(
      "SELECT ref_code, referrer_user_id FROM vf_user_attribution WHERE user_id = $1 AND referrer_user_id IS NOT NULL AND referrer_user_id <> $1",
      [userId]
    );
    if (!result.rowCount) return null;
    return { code: result.rows[0].ref_code, referrerUserId: result.rows[0].referrer_user_id };
  } catch (error) {
    if (error && error.code !== "42P01") console.error("[referrals/customer]", error.code || error.message);
    return null;
  }
}

/**
 * Prices a referred checkout. The customer pays the referral price, but never more than the
 * price they were shown; if they were shown less than the normal price the caller asks them to
 * confirm the new price.
 * @returns {{ chargedCents: number, orderValueCents: number, commissionCents: number } | { priceChanged: true, priceCents: number }}
 */
function priceReferredCheckout(baseCents, shownCents) {
  const full = upliftCents(baseCents);
  const shown = Number(shownCents);
  let charged = full;
  if (shownCents != null && Number.isSafeInteger(shown) && shown > 0 && shown < full) {
    if (shown < baseCents) return { priceChanged: true, priceCents: full };
    charged = shown;
  }
  return { chargedCents: charged, orderValueCents: baseCents, commissionCents: Math.max(0, charged - baseCents) };
}

/** Creates commission rows from referred orders and moves them through pending → approved / void. */
async function syncCommissions(db, referrerUserId = null) {
  const scope = referrerUserId ? " AND (o.metadata#>>'{referral,referrerUserId}') = $1" : "";
  const params = referrerUserId ? [String(referrerUserId)] : [];
  await db.query(
    "INSERT INTO vf_referral_commissions (order_id, referrer_user_id, referred_user_id, order_value_cents, commission_cents, created_at) " +
    "SELECT o.id, (o.metadata#>>'{referral,referrerUserId}')::uuid, o.user_id, " +
    "GREATEST(0, COALESCE((o.metadata#>>'{referral,orderValueCents}')::int, 0)), GREATEST(0, COALESCE((o.metadata#>>'{referral,commissionCents}')::int, 0)), o.created_at " +
    "FROM vf_orders o WHERE o.metadata ? 'referral' AND (o.metadata#>>'{referral,referrerUserId}') ~ '^[0-9a-f-]{36}$'" + scope +
    " AND NOT EXISTS (SELECT 1 FROM vf_referral_commissions c WHERE c.order_id = o.id) ON CONFLICT (order_id) DO NOTHING",
    params
  );
  const cScope = referrerUserId ? " AND c.referrer_user_id = $1" : "";
  await db.query(
    "UPDATE vf_referral_commissions c SET status = 'void', updated_at = NOW() FROM vf_orders o " +
    "WHERE o.id = c.order_id AND c.status <> 'void' AND (o.status IN ('failed','refunded','cancelled') OR o.metadata ? 'walletRefund')" + cScope,
    params
  );
  await db.query(
    "UPDATE vf_referral_commissions c SET status = 'approved', updated_at = NOW() FROM vf_orders o " +
    "WHERE o.id = c.order_id AND c.status = 'pending' AND o.status = 'completed' AND NOT (o.metadata ? 'walletRefund') " +
    "AND o.created_at < NOW() - INTERVAL '" + HOLD_DAYS + " days'" + cScope,
    params
  );
}

async function referrerBalance(db, userId) {
  const result = await db.query(
    "SELECT " +
    "COALESCE((SELECT SUM(commission_cents) FROM vf_referral_commissions WHERE referrer_user_id = $1 AND status = 'approved'), 0)::bigint AS approved, " +
    "COALESCE((SELECT SUM(commission_cents) FROM vf_referral_commissions WHERE referrer_user_id = $1 AND status = 'pending'), 0)::bigint AS pending, " +
    "COALESCE((SELECT SUM(amount_cents) FROM vf_referral_payouts WHERE referrer_user_id = $1 AND status = 'paid'), 0)::bigint AS paid, " +
    "COALESCE((SELECT SUM(amount_cents) FROM vf_referral_payouts WHERE referrer_user_id = $1 AND status = 'requested'), 0)::bigint AS requested",
    [userId]
  );
  const row = result.rows[0] || {};
  const approved = Number(row.approved || 0), paid = Number(row.paid || 0), requested = Number(row.requested || 0);
  return {
    pendingCents: Number(row.pending || 0),
    earnedCents: approved,
    paidCents: paid,
    requestedCents: requested,
    availableCents: Math.max(0, approved - paid - requested)
  };
}

/** First-touch source recorded by the analytics endpoint (vf_ft cookie) plus the visitor ID. */
function firstTouchFromRequest(req) {
  let ft = null;
  try { ft = JSON.parse(Buffer.from(readCookieValue(req, "vf_ft"), "base64url").toString("utf8")); } catch {}
  const visitorId = readCookieValue(req, "vf_vid");
  return {
    visitorId: /^[a-f0-9]{32}$/.test(visitorId) ? visitorId : null,
    channel: ft && typeof ft.ch === "string" ? ft.ch.slice(0, 60) : null,
    source: ft && typeof ft.src === "string" ? ft.src.slice(0, 120) : null,
    campaign: ft && typeof ft.cmp === "string" && ft.cmp ? ft.cmp.slice(0, 120) : null,
    landing: ft && typeof ft.land === "string" ? ft.land.slice(0, 300) : null,
    at: ft && Number.isFinite(Number(ft.at)) ? Number(ft.at) : null
  };
}

function maskEmail(email) {
  const [name, domain] = String(email || "").split("@");
  if (!domain) return "Customer";
  return (name.slice(0, 1) || "*") + "•••" + (name.length > 1 ? name.slice(-1) : "") + "@" + domain;
}

module.exports = {
  UPLIFT_PERCENT, HOLD_DAYS, MIN_PAYOUT_CENTS, REF_COOKIE, PRICING_FLAG_COOKIE, PRICED_ROUTES, PRICE_KEYS,
  upliftCents, upliftPrices, withReferralPrices, readCookieValue, appendSetCookie,
  setReferralCookies, clearReferralCookies, requestRefCode, getOrCreateReferrer, referrerForCode,
  bindReferral, referralForCustomer, firstTouchFromRequest, priceReferredCheckout, syncCommissions, referrerBalance, maskEmail
};
