"use strict";
// Reseller API in the standard SMM panel "API v2" format (the same as JustAnotherPanel, Peakerr and
// Perfect Panel), so any panel can add VerifyFlow as a provider: POST https://www.verifyflow.live/api/v2
// with key=...&action=services|add|status|balance. Orders are paid from the reseller's VerifyFlow wallet.
const crypto = require("node:crypto");

const KEY_PREFIX = "vfk_";

function newApiKey() {
  return KEY_PREFIX + crypto.randomBytes(24).toString("hex");
}
function hashApiKey(key) {
  return crypto.createHash("sha256").update(String(key)).digest("hex");
}
function validKeyShape(key) {
  return /^vfk_[a-f0-9]{48}$/.test(String(key || ""));
}

async function userForApiKey(db, key) {
  if (!validKeyShape(key)) return null;
  const found = await db.query(
    "SELECT k.id AS key_id, u.id, u.email, u.full_name, u.created_at FROM vf_api_keys k JOIN vf_users u ON u.id = k.user_id " +
    "WHERE k.key_hash = $1 AND k.revoked_at IS NULL LIMIT 1",
    [hashApiKey(key)]
  );
  if (!found.rowCount) return null;
  const row = found.rows[0];
  db.query("UPDATE vf_api_keys SET last_used_at = NOW() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 minute')", [row.key_id]).catch(() => {});
  return { id: row.id, email: row.email, full_name: row.full_name, created_at: row.created_at };
}

// VerifyFlow order status -> the statuses panels expect.
function panelStatus(order) {
  const supplier = String(order.metadata?.fulfilment?.serviceData?.status || "").toLowerCase();
  switch (String(order.status)) {
    case "completed": return supplier === "partial" ? "Partial" : "Completed";
    case "failed": case "cancelled": case "refunded": return "Canceled";
    case "processing":
      if (supplier === "in progress" || supplier === "processing") return "In progress";
      if (supplier === "partial") return "Partial";
      return "Pending";
    default: return "Pending";
  }
}

// Resellers using the API pay less than website customers: 15% off by default
// (VERIFYFLOW_RESELLER_DISCOUNT_PERCENT), and never less than the supplier's cost.
function resellerDiscountPercent(env = process.env) {
  const raw = env.VERIFYFLOW_RESELLER_DISCOUNT_PERCENT;
  const n = raw == null || String(raw).trim() === "" ? 15 : Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : 15;
}
function resellerPriceCents(retailCents, supplierCents, env = process.env) {
  const discounted = Math.ceil(Number(retailCents) * (100 - resellerDiscountPercent(env)) / 100);
  return Math.max(discounted, Math.ceil(Number(supplierCents) || 0));
}

function money(minor) {
  return (Number(minor || 0) / 100).toFixed(2);
}

function orderStatusPayload(order) {
  const data = order.metadata?.fulfilment?.serviceData || {};
  const remains = data.remains != null && data.remains !== "" ? String(data.remains)
    : String(order.status) === "completed" ? "0" : String(order.metadata?.checkout?.supplierInput?.quantity ?? "");
  return {
    charge: money(order.total_minor),
    start_count: data.startCount != null ? String(data.startCount) : "0",
    status: panelStatus(order),
    remains,
    currency: "USD"
  };
}

module.exports = { resellerDiscountPercent, resellerPriceCents, KEY_PREFIX, newApiKey, hashApiKey, validKeyShape, userForApiKey, panelStatus, orderStatusPayload, money };
