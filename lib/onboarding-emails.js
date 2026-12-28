"use strict";
// Onboarding emails, sent by the daily cron. Each step goes to a customer at most once:
//   verify      – signed up but never confirmed their email (24h to 7 days): a fresh confirmation link
//   fund        – confirmed, but no paid top-up after a day: how to top up from $1
//   first_order – topped up but never ordered: what they can do with the balance
//   help        – a week in with no completed order: an offer of help on WhatsApp
//   reseller    – 3+ completed social media orders and no API key: the reseller API (15% off)
// Every step except "verify" is optional mail and carries a one-click unsubscribe link.
const crypto = require("node:crypto");
const { getPool, hashToken } = require("./auth");
const mail = require("./email");
const { activityEmailsEnabled } = require("./customer-emails");

const WHATSAPP = "https://wa.me/2347010984750?text=" + encodeURIComponent("Hi VerifyFlow, I need help with ");

function linkSecret() {
  return String(process.env.VERIFYFLOW_EMAIL_LINK_SECRET || process.env.CRON_SECRET || process.env.RESEND_API_KEY || "").trim();
}
function unsubscribeToken(userId) {
  return crypto.createHmac("sha256", linkSecret()).update("unsubscribe:" + userId).digest("hex").slice(0, 32);
}
function validUnsubscribe(userId, token) {
  if (!linkSecret() || !userId || typeof token !== "string" || token.length !== 32) return false;
  const want = Buffer.from(unsubscribeToken(userId)), got = Buffer.from(token);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
function unsubscribeUrl(userId) {
  return require("./public-url").publicAppUrl() + "/api/email/unsubscribe?u=" + encodeURIComponent(userId) + "&t=" + unsubscribeToken(userId);
}

async function ensureTables(pool) {
  await pool.query("CREATE TABLE IF NOT EXISTS vf_email_drips (user_id TEXT NOT NULL, step TEXT NOT NULL, sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, step))");
  await pool.query("CREATE TABLE IF NOT EXISTS vf_email_prefs (user_id TEXT PRIMARY KEY, unsubscribed_at TIMESTAMPTZ)");
}

// Who is due for each step. User ids are compared as text so this works whatever the id type is.
const QUERIES = {
  verify:
    "SELECT u.id::text AS id,u.email,u.full_name FROM vf_users u WHERE u.status='pending_verification' " +
    "AND u.created_at < NOW()-INTERVAL '24 hours' AND u.created_at > NOW()-INTERVAL '7 days' " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_drips d WHERE d.user_id=u.id::text AND d.step='verify') ORDER BY u.created_at LIMIT $1",
  fund:
    "SELECT u.id::text AS id,u.email,u.full_name FROM vf_users u WHERE u.status='active' " +
    "AND u.created_at < NOW()-INTERVAL '24 hours' AND u.created_at > NOW()-INTERVAL '14 days' " +
    "AND NOT EXISTS (SELECT 1 FROM vf_wallet_topups t WHERE t.user_id=u.id AND t.status='paid') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_orders o WHERE o.user_id=u.id) " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_drips d WHERE d.user_id=u.id::text AND d.step='fund') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_prefs p WHERE p.user_id=u.id::text AND p.unsubscribed_at IS NOT NULL) ORDER BY u.created_at LIMIT $1",
  first_order:
    "SELECT u.id::text AS id,u.email,u.full_name FROM vf_users u WHERE u.status='active' " +
    "AND EXISTS (SELECT 1 FROM vf_wallet_topups t WHERE t.user_id=u.id AND t.status='paid' AND t.created_at < NOW()-INTERVAL '24 hours' AND t.created_at > NOW()-INTERVAL '30 days') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_orders o WHERE o.user_id=u.id) " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_drips d WHERE d.user_id=u.id::text AND d.step='first_order') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_prefs p WHERE p.user_id=u.id::text AND p.unsubscribed_at IS NOT NULL) ORDER BY u.created_at LIMIT $1",
  help:
    "SELECT u.id::text AS id,u.email,u.full_name FROM vf_users u WHERE u.status='active' " +
    "AND u.created_at < NOW()-INTERVAL '7 days' AND u.created_at > NOW()-INTERVAL '21 days' " +
    "AND NOT EXISTS (SELECT 1 FROM vf_orders o WHERE o.user_id=u.id AND o.status='completed') " +
    "AND EXISTS (SELECT 1 FROM vf_email_drips d WHERE d.user_id=u.id::text AND d.step IN ('fund','first_order') AND d.sent_at < NOW()-INTERVAL '3 days') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_drips d WHERE d.user_id=u.id::text AND d.step='help') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_prefs p WHERE p.user_id=u.id::text AND p.unsubscribed_at IS NOT NULL) ORDER BY u.created_at LIMIT $1",
  reseller:
    "SELECT u.id::text AS id,u.email,u.full_name FROM vf_users u WHERE u.status='active' " +
    "AND (SELECT COUNT(*) FROM vf_orders o WHERE o.user_id=u.id AND o.status='completed' AND o.product_type='smm_service') >= 3 " +
    "AND NOT EXISTS (SELECT 1 FROM vf_api_keys k WHERE k.user_id=u.id AND k.revoked_at IS NULL) " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_drips d WHERE d.user_id=u.id::text AND d.step='reseller') " +
    "AND NOT EXISTS (SELECT 1 FROM vf_email_prefs p WHERE p.user_id=u.id::text AND p.unsubscribed_at IS NOT NULL) ORDER BY u.created_at LIMIT $1",
};

function content(step, user) {
  const base = require("./public-url").publicAppUrl();
  const hi = "Hi " + (String(user.full_name || "").trim().split(/\s+/)[0] || "there").slice(0, 40) + ",";
  const unsub = 'Don\'t want tips like this? <a href="' + unsubscribeUrl(user.id) + '" style="color:inherit">Unsubscribe</a>.';
  switch (step) {
    case "fund": return {
      subject: "Top up from $1 and get your first code in minutes",
      body: { preheader: "Your VerifyFlow account is ready. Add as little as $1 to start.", title: "You're one step away", greeting: hi,
        paragraphs: [
          "Your account is ready. The only thing left is to add funds to your wallet: you can start with as little as <strong>$1</strong>.",
          "Pay by card, bank transfer and other methods your bank supports. Once the balance shows, any order is paid from the wallet in one tap, and if an order cannot be delivered the money goes back to your wallet.",
          "<strong>Popular first orders:</strong> a WhatsApp or Telegram verification number, Instagram or TikTok followers, and a mobile proxy.",
        ],
        cta: { label: "Top up my wallet", url: base + "/account.html?panel=wallet#panel-wallet" },
        secondary: { label: "See all services", url: base + "/dashboard.html" }, note: unsub },
    };
    case "first_order": return {
      subject: "Your VerifyFlow balance is ready to use",
      body: { preheader: "Here is what you can do with your balance.", title: "Your balance is ready", greeting: hi,
        paragraphs: [
          "Your wallet has funds and you haven't placed an order yet. Here's what customers use VerifyFlow for most:",
          "• <strong>OTP verification:</strong> receive WhatsApp, Telegram, Google and other codes on a temporary number.<br>• <strong>Number rentals:</strong> keep the same number for days or weeks.<br>• <strong>Social media boosters:</strong> followers, likes and views for Instagram, TikTok, YouTube and more.<br>• <strong>Domains, business email and hosting</strong> for your brand.",
          "Every order starts automatically after payment, and you can follow it in your account.",
        ],
        cta: { label: "Browse services", url: base + "/dashboard.html" },
        secondary: { label: "Read the quick guides", url: base + "/guides" }, note: unsub },
    };
    case "help": return {
      subject: "Need a hand with VerifyFlow?",
      body: { preheader: "Message us on WhatsApp and we'll help you get started.", title: "We're here to help", greeting: hi,
        paragraphs: [
          "You joined VerifyFlow a week ago. If something was unclear, or you couldn't find the service you need, just message us: a real person answers.",
          "Tell us what you want to do (for example \"verify a WhatsApp account\" or \"grow my TikTok\") and we'll point you to the right service.",
        ],
        cta: { label: "Chat on WhatsApp", url: WHATSAPP },
        secondary: { label: "Help & FAQ", url: base + "/faq" }, note: unsub },
    };
    case "reseller": return {
      subject: "Reselling followers? Get 15% off with the VerifyFlow API",
      body: { preheader: "Connect your panel or bot and pay 15% less on every order.", title: "Sell under your own brand", greeting: hi,
        paragraphs: [
          "You've completed several social media orders. If you sell these services to your own customers, the VerifyFlow reseller API can save you time and money.",
          "It uses the standard SMM API v2 that most panel scripts support, orders start automatically, and every order placed through the API costs <strong>15% less</strong> than on the website.",
        ],
        cta: { label: "See how reselling works", url: base + "/resellers" },
        secondary: { label: "API docs", url: base + "/api-docs" }, note: unsub },
    };
    default: return null;
  }
}

async function sendStep(pool, step, user) {
  // Claim first, so two cron runs can never send the same step twice.
  const claimed = await pool.query("INSERT INTO vf_email_drips(user_id,step) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING user_id", [user.id, step]);
  if (!claimed.rowCount) return false;
  try {
    if (step === "verify") {
      const token = crypto.randomBytes(32).toString("hex");
      await pool.query("UPDATE vf_email_verification_tokens SET consumed_at=NOW() WHERE user_id::text=$1 AND consumed_at IS NULL", [user.id]);
      await pool.query("INSERT INTO vf_email_verification_tokens(user_id,token_hash,expires_at) SELECT id,$2,NOW()+INTERVAL '72 hours' FROM vf_users WHERE id::text=$1", [user.id, hashToken(token)]);
      await mail.sendVerificationEmail({ email: user.email, name: user.full_name, token });
      return true;
    }
    const c = content(step, user);
    const { html, text } = mail.renderBrandedEmail(c.body);
    await mail.sendTransactionalEmail({ to: user.email, subject: c.subject, html, text, idempotencyKey: "verifyflow-drip-" + step + "-" + crypto.createHash("sha256").update(user.id).digest("hex").slice(0, 40) });
    return true;
  } catch (error) {
    // An address the provider can never accept (e.g. non-ASCII lookalike letters) would fail
    // every day, so keep the claim and stop retrying. Anything else: let tomorrow's run try again.
    if (error && (error.code === "EMAIL_REQUEST_INVALID" || error.code === "EMAIL_RECIPIENT_REJECTED")) throw error;
    await pool.query("DELETE FROM vf_email_drips WHERE user_id=$1 AND step=$2", [user.id, step]).catch(() => {});
    throw error;
  }
}

async function sendOnboardingEmails({ pool = getPool(), perStep = 15, budgetMs = 40000 } = {}) {
  const summary = { sent: 0, errors: 0, byStep: {} };
  if (!activityEmailsEnabled() || !linkSecret()) return { ...summary, skipped: "email not configured" };
  await ensureTables(pool);
  const started = Date.now();
  for (const step of Object.keys(QUERIES)) {
    const { rows } = await pool.query(QUERIES[step], [perStep]);
    for (const user of rows) {
      if (Date.now() - started > budgetMs) return summary;
      try { if (await sendStep(pool, step, user)) { summary.sent += 1; summary.byStep[step] = (summary.byStep[step] || 0) + 1; } }
      catch (error) { summary.errors += 1; console.error("[onboarding-email/" + step + "]", error.code || error.message); }
    }
  }
  return summary;
}

async function unsubscribe(pool, userId) {
  await ensureTables(pool);
  await pool.query("INSERT INTO vf_email_prefs(user_id,unsubscribed_at) VALUES($1,NOW()) ON CONFLICT (user_id) DO UPDATE SET unsubscribed_at=NOW()", [String(userId)]);
}

module.exports = { sendOnboardingEmails, unsubscribe, validUnsubscribe, unsubscribeToken, unsubscribeUrl, content, QUERIES };
