"use strict";

// GET /api/live-activity — anonymous, real "Live on VerifyFlow" data for the storefront.
const { getPool, sendJson } = require("../lib/auth");
const { buildFeed } = require("../lib/live-activity");

let cache = null;

function sendCached(res, body) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (cache && Date.now() - cache.at < 60_000) return sendCached(res, cache.body);
  try {
    const db = getPool();
    const notTest = "NOT (o.metadata ? 'sandboxTest') AND COALESCE((o.metadata->>'noFulfilment')::boolean, false) = false";
    const [recent, week, live] = await Promise.all([
      db.query("SELECT o.product_type, o.product_name, o.metadata, o.created_at, o.updated_at FROM vf_orders o WHERE o.status = 'completed' AND o.updated_at >= NOW() - INTERVAL '72 hours' AND " + notTest + " ORDER BY o.updated_at DESC LIMIT 40"),
      db.query("SELECT o.product_type, o.product_name, o.metadata FROM vf_orders o WHERE o.status = 'completed' AND o.updated_at >= NOW() - INTERVAL '7 days' AND " + notTest + " LIMIT 5000"),
      db.query("SELECT COUNT(DISTINCT visitor_id) AS n FROM vf_analytics_events WHERE occurred_at >= NOW() - INTERVAL '5 minutes'").catch(() => ({ rows: [{ n: 0 }] }))
    ]);
    const body = { ok: true, updatedAt: new Date().toISOString(), ...buildFeed(recent.rows, week.rows, live.rows[0]?.n) };
    cache = { at: Date.now(), body };
    return sendCached(res, body);
  } catch (error) {
    console.error("[live-activity]", error.code || error.message);
    return sendJson(res, 200, { ok: true, recent: [], trending: [], deliveredThisWeek: 0, browsingNow: 0 });
  }
};
