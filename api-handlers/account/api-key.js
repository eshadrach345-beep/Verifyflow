"use strict";
// The signed-in customer's reseller API key.
// GET: whether a key exists (only its last 4 characters). POST: create a new key (replaces the old one;
// the full key is shown once). DELETE: revoke it.
const { getPool, getSessionUser, sendJson, sameOrigin } = require("../../lib/auth");
const { ensureResellerSchema } = require("../../lib/reseller-schema");
const { newApiKey, hashApiKey } = require("../../lib/reseller-api");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, DELETE");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (req.method !== "GET" && !sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  const user = await getSessionUser(req);
  if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
  const db = getPool();
  await ensureResellerSchema(db);

  if (req.method === "GET") {
    const key = await db.query("SELECT key_hint, created_at, last_used_at FROM vf_api_keys WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1", [user.id]);
    const row = key.rows[0];
    return sendJson(res, 200, { ok: true, hasKey: Boolean(row), hint: row ? row.key_hint : null, createdAt: row?.created_at || null, lastUsedAt: row?.last_used_at || null });
  }
  await db.query("UPDATE vf_api_keys SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [user.id]);
  if (req.method === "DELETE") return sendJson(res, 200, { ok: true, hasKey: false });
  const key = newApiKey();
  await db.query("INSERT INTO vf_api_keys (user_id, key_hash, key_hint) VALUES ($1, $2, $3)", [user.id, hashApiKey(key), key.slice(-4)]);
  return sendJson(res, 200, { ok: true, hasKey: true, key, hint: key.slice(-4) });
};
