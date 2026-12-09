"use strict";
// POST /api/v2 — VerifyFlow as a provider for other SMM panels (standard "API v2").
//   action=services                     -> list of services with rate per 1000 (USD)
//   action=add&service=&link=&quantity=  -> {"order": 123}
//   action=status&order=123             -> {"charge","start_count","status","remains","currency"}
//   action=status&orders=1,2,3          -> {"1": {...}, "2": {...}}
//   action=balance                      -> {"balance","currency"}
// Orders go through the normal checkout (live supplier price, wallet payment, automatic refund on failure).
const crypto = require("node:crypto");
const { getPool } = require("../lib/auth");
const { enforceAuthRateLimit, getClientAddress } = require("../lib/rate-limit");
const { ensureResellerSchema } = require("../lib/reseller-schema");
const { userForApiKey, orderStatusPayload, money, resellerDiscountPercent } = require("../lib/reseller-api");

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

// Panels send application/x-www-form-urlencoded; JSON and query strings are accepted too.
async function readParams(req) {
  const params = {};
  try {
    const url = new URL(req.url || "/", "https://x");
    for (const [k, v] of url.searchParams) params[k] = v;
  } catch {}
  if (req.body && typeof req.body === "object") return { ...params, ...req.body };
  if (req.method !== "POST") return params;
  let raw = "";
  for await (const chunk of req) {
    raw += chunk.toString();
    if (raw.length > 16384) throw new Error("too large");
  }
  const type = String(req.headers["content-type"] || "").toLowerCase();
  if (type.includes("application/json")) {
    try { return { ...params, ...JSON.parse(raw || "{}") }; } catch { return params; }
  }
  for (const [k, v] of new URLSearchParams(raw)) params[k] = v;
  return params;
}

async function billingCountryFor(db, userId) {
  const last = await db.query("SELECT billing_country FROM vf_tax_invoices WHERE user_id = $1 ORDER BY issued_at DESC LIMIT 1", [userId]).catch(() => ({ rows: [] }));
  return String(last.rows[0]?.billing_country || "Nigeria");
}

// Runs the normal checkout handler for the API user and returns its JSON answer.
async function runCheckout(createHandler, user, body) {
  let status = 200, text = "";
  const fakeRes = {
    statusCode: 200, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    end(chunk) { text = String(chunk || ""); status = this.statusCode; }
  };
  await createHandler({ method: "POST", headers: {}, body }, fakeRes, { apiUser: user });
  let json = {};
  try { json = JSON.parse(text || "{}"); } catch {}
  return { status, json };
}

module.exports = async function handler(req, res, deps = {}) {
  if (!["POST", "GET"].includes(req.method)) {
    res.setHeader("Allow", "POST, GET");
    return reply(res, 405, { error: "Method not allowed" });
  }
  let params;
  try { params = await readParams(req); }
  catch { return reply(res, 400, { error: "Invalid request" }); }

  const db = deps.pool || getPool();
  if (!deps.pool) await ensureResellerSchema(db);
  const ip = getClientAddress(req) || "unknown";
  if (!deps.skipRateLimit && await enforceAuthRateLimit(req, res, { scope: "reseller-api", identifier: ip, ipLimit: 120, identityLimit: 120, windowSeconds: 60 })) return;

  const user = await (deps.userForKey || userForApiKey)(db, String(params.key || "").trim());
  if (!user) return reply(res, 200, { error: "Invalid API key" });
  const action = String(params.action || "").toLowerCase();

  if (action === "balance") {
    const w = await db.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id = $1", [user.id]);
    return reply(res, 200, { balance: money(w.rows[0]?.balance_minor || 0), currency: "USD" });
  }

  if (action === "services") {
    const rows = await db.query(
      "SELECT public_id, platform, product_name, min_quantity, max_quantity, retail_rate_minor_per_1000 FROM vf_smm_products " +
      "WHERE is_active = TRUE AND provider = 'justanotherpanel' ORDER BY platform, product_name LIMIT 5000"
    );
    return reply(res, 200, rows.rows.map(r => ({
      service: Number(r.public_id),
      name: String(r.product_name),
      type: "Default",
      category: String(r.platform),
      rate: (Number(r.retail_rate_minor_per_1000) * (100 - resellerDiscountPercent()) / 100 / 100).toFixed(4),
      min: String(r.min_quantity),
      max: String(r.max_quantity),
      refill: false,
      cancel: false
    })));
  }

  if (action === "add") {
    const serviceId = Number(params.service);
    const quantity = Number(params.quantity);
    const link = String(params.link || "").trim();
    if (!Number.isSafeInteger(serviceId) || serviceId <= 0) return reply(res, 200, { error: "Incorrect service ID" });
    if (!Number.isSafeInteger(quantity) || quantity <= 0) return reply(res, 200, { error: "Incorrect quantity" });
    if (!link) return reply(res, 200, { error: "Incorrect link" });
    const product = await db.query("SELECT id FROM vf_smm_products WHERE public_id = $1 AND is_active = TRUE AND provider = 'justanotherpanel' LIMIT 1", [serviceId]);
    if (!product.rowCount) return reply(res, 200, { error: "Incorrect service ID" });
    const createHandler = deps.createHandler || require("./orders/create");
    const { json } = await runCheckout(createHandler, user, {
      productType: "smm_service",
      productId: String(product.rows[0].id),
      quantity,
      targetUrl: link,
      paymentMethod: "wallet",
      checkoutKey: "api-" + crypto.randomBytes(16).toString("hex"),
      billingCountry: await billingCountryFor(db, user.id)
    });
    if (!json.ok || !json.orderId) {
      const message = String(json.error || "Order could not be placed");
      return reply(res, 200, { error: /wallet|balance|funds/i.test(message) ? "Not enough funds on balance" : message });
    }
    const order = await db.query("SELECT public_id FROM vf_orders WHERE id = $1 AND user_id = $2", [json.orderId, user.id]);
    return reply(res, 200, { order: Number(order.rows[0]?.public_id) });
  }

  if (action === "status") {
    const many = params.orders != null;
    const ids = String(many ? params.orders : params.order || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 100);
    const numeric = ids.filter(id => /^[0-9]{1,18}$/.test(id));
    if (!numeric.length) return reply(res, 200, many ? {} : { error: "Incorrect order ID" });
    const found = await db.query(
      "SELECT id, public_id, status, total_minor, metadata, updated_at FROM vf_orders WHERE user_id = $1 AND public_id = ANY($2::bigint[])",
      [user.id, numeric]
    );
    // Refresh a few unfinished orders from the supplier so the reseller sees progress.
    if (!deps.skipRefresh) {
      const { refreshOrderFromSupplier } = require("../lib/fulfilment");
      const stale = found.rows.filter(o => o.status === "processing" && Date.now() - new Date(o.updated_at).getTime() > 2 * 60 * 1000).slice(0, 5);
      for (const o of stale) {
        const fresh = await refreshOrderFromSupplier(o.id, user.id).catch(() => null);
        if (fresh?.orderStatus) o.status = fresh.orderStatus;
      }
      if (stale.length) {
        const again = await db.query("SELECT id, public_id, status, total_minor, metadata FROM vf_orders WHERE id = ANY($1::uuid[])", [stale.map(o => o.id)]);
        for (const row of again.rows) Object.assign(found.rows.find(o => o.id === row.id), row);
      }
    }
    const byId = new Map(found.rows.map(o => [String(o.public_id), o]));
    if (!many) {
      const o = byId.get(numeric[0]);
      return reply(res, 200, o ? orderStatusPayload(o) : { error: "Incorrect order ID" });
    }
    const out = {};
    for (const id of ids) {
      const o = byId.get(id);
      out[id] = o ? orderStatusPayload(o) : { error: "Incorrect order ID" };
    }
    return reply(res, 200, out);
  }

  if (action === "refill" || action === "cancel" || action === "refill_status") {
    return reply(res, 200, { error: "Not supported for this service" });
  }
  return reply(res, 200, { error: "Incorrect action" });
};
