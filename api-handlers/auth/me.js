const { getPool, getSessionUser, sendJson, publicUser } = require("../../lib/auth");
const { ensureGrowthSchema } = require("../../lib/growth-schema");
const {
  readCookieValue, appendSetCookie, requestRefCode, referralForCustomer, bindReferral,
  setReferralCookies, clearReferralCookies
} = require("../../lib/referrals");

// Keeps the referral price list in this browser in step with the signed-in account:
// a referred account sees referral prices on every device; other accounts see normal prices.
async function reconcileReferralPricing(req, res, user) {
  if (readCookieValue(req, "vf_rc") === "1" || process.env.VERCEL_ENV === "preview") return;
  try {
    const db = getPool();
    await ensureGrowthSchema(db);
    const cookieCode = requestRefCode(req);
    let referral = await referralForCustomer(db, user.id);
    if (!referral && cookieCode) {
      const bound = await bindReferral(db, user.id, cookieCode);
      if (bound) referral = { code: bound };
    }
    if (referral && referral.code) {
      if (referral.code !== cookieCode) setReferralCookies(res, referral.code);
    } else if (cookieCode || readCookieValue(req, "vf_rp")) {
      clearReferralCookies(res);
    }
    const secure = process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
    appendSetCookie(res, "vf_rc=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=21600" + secure);
  } catch (error) {
    if (error && error.code !== "42P01") console.error("[auth/me-referral]", error.code || error.message);
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (user) await reconcileReferralPricing(req, res, user);
    return sendJson(res, 200, { ok: true, user: user ? publicUser(user) : null });
  } catch (error) {
    console.error("[auth/me]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Your account is temporarily unavailable." });
  }
};
