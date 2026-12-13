"use strict";
// Admin: download a backup of the business data (customers, wallets, orders, payments, referrals) as one JSON file.
// Passwords, key hashes and sign-in tokens are never included.
const zlib = require("zlib");
const { getPool, getSessionUser, sendJson } = require("../../lib/auth");

const TABLES = [
  "vf_users", "vf_customer_profiles", "vf_wallet_accounts", "vf_wallet_transactions", "vf_wallet_topups", "vf_wallet_ledger",
  "vf_orders", "vf_order_events", "vf_fulfilment_jobs", "vf_payments", "vf_tax_invoices",
  "vf_referrers", "vf_referral_commissions", "vf_referral_payouts", "vf_user_attribution",
  "vf_api_keys", "vf_support_conversations", "vf_support_messages",
  "vf_business_email_subscriptions", "vf_business_email_mailboxes", "vf_cloudzy_servers",
  "vf_website_builder_projects", "vf_website_builder_subscriptions", "vf_website_builder_credit_accounts",
  "vf_site_orders", "vf_site_entries", "vf_site_shipments",
  "vf_smm_products", "vf_supplier_funding_settings",
];
const SECRET = /(password|passwd|hash|secret|token|api_key_plain|private_key)/i;

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
}

async function buildBackup(pool) {
  const out = { app: "VerifyFlow", createdAt: new Date().toISOString(), tables: {} };
  const existing = new Set((await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((r) => r.table_name));
  for (const t of TABLES) {
    if (!existing.has(t)) continue;
    const { rows } = await pool.query(`SELECT * FROM ${t}`);
    out.tables[t] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET.test(k))));
  }
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    const allowed = adminEmails();
    if (!allowed.length || !allowed.includes(String(user.email || "").toLowerCase())) return sendJson(res, 403, { ok: false, error: "You do not have admin access." });
    const data = await buildBackup(getPool());
    const body = zlib.gzipSync(Buffer.from(JSON.stringify(data)));
    const day = new Date().toISOString().slice(0, 10);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", `attachment; filename="verifyflow-backup-${day}.json.gz"`);
    res.end(body);
  } catch (error) {
    console.error("[admin/backup]", error.code || error.message);
    return sendJson(res, 500, { ok: false, error: "The backup could not be made. Please try again." });
  }
};
module.exports.buildBackup = buildBackup;
module.exports.SECRET = SECRET;
