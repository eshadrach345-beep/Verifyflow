"use strict";

// Admin traffic analytics: where visitors come from, what they read and click, and which
// sources turn into sign-ups and paid orders.
const { getPool, getSessionUser, sendJson } = require("../../lib/auth");
const { ensureGrowthSchema } = require("../../lib/growth-schema");

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
}

const num = value => Number(value || 0);

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    const allowed = adminEmails();
    if (!allowed.length) return sendJson(res, 503, { ok: false, error: "Admin access has not been configured." });
    if (!allowed.includes(String(user.email || "").toLowerCase())) return sendJson(res, 403, { ok: false, error: "You do not have admin access." });

    let days = 30;
    try { days = Number(new URL(String(req.url || "/"), "https://x.invalid").searchParams.get("days") || req.query?.days || 30); } catch {}
    days = [1, 7, 30, 90, 365].includes(days) ? days : 30;
    const db = getPool();
    await ensureGrowthSchema(db);
    const W = "occurred_at >= NOW() - ($1::int * INTERVAL '1 day')";
    const P = [days];
    const q = (sql, params = P) => db.query(sql, params).then(r => r.rows);

    const [totals, previous, live, daily, channels, sources, sites, campaigns, landings, pages, clicks, clickKinds,
      countries, cities, devices, browsers, systems, hours, refCodes, conversions, recent] = await Promise.all([
      q("SELECT COUNT(*) FILTER (WHERE event_type='pageview') AS pageviews, COUNT(DISTINCT visitor_id) AS visitors, " +
        "COUNT(DISTINCT session_id) AS sessions, COUNT(*) FILTER (WHERE event_type='click') AS clicks, " +
        "COUNT(DISTINCT user_id) AS signed_in FROM vf_analytics_events WHERE " + W),
      q("SELECT COUNT(DISTINCT visitor_id) AS visitors, COUNT(DISTINCT session_id) AS sessions, COUNT(*) FILTER (WHERE event_type='pageview') AS pageviews " +
        "FROM vf_analytics_events WHERE occurred_at >= NOW() - ($1::int * INTERVAL '2 day') AND occurred_at < NOW() - ($1::int * INTERVAL '1 day')"),
      q("SELECT COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE occurred_at >= NOW() - INTERVAL '5 minutes'", []),
      q("SELECT to_char(date_trunc('day', occurred_at AT TIME ZONE 'Africa/Lagos'), 'YYYY-MM-DD') AS day, COUNT(DISTINCT visitor_id) AS visitors, " +
        "COUNT(DISTINCT session_id) AS sessions, COUNT(*) FILTER (WHERE event_type='pageview') AS pageviews, COUNT(*) FILTER (WHERE event_type='click') AS clicks " +
        "FROM vf_analytics_events WHERE " + W + " GROUP BY 1 ORDER BY 1"),
      q("WITH s AS (SELECT session_id, MIN(channel) AS channel, COUNT(*) FILTER (WHERE event_type='pageview') AS pv, MIN(visitor_id) AS visitor_id " +
        "FROM vf_analytics_events WHERE " + W + " GROUP BY session_id) " +
        "SELECT channel, COUNT(*) AS sessions, COUNT(DISTINCT visitor_id) AS visitors, SUM(pv) AS pageviews, " +
        "ROUND(100.0 * COUNT(*) FILTER (WHERE pv <= 1) / NULLIF(COUNT(*),0), 1) AS bounce_rate FROM s GROUP BY channel ORDER BY sessions DESC"),
      q("SELECT channel, source, COUNT(DISTINCT session_id) AS sessions, COUNT(DISTINCT visitor_id) AS visitors " +
        "FROM vf_analytics_events WHERE " + W + " AND is_landing GROUP BY channel, source ORDER BY sessions DESC LIMIT 40"),
      q("SELECT referrer_host AS host, COUNT(DISTINCT session_id) AS sessions FROM vf_analytics_events WHERE " + W +
        " AND is_landing AND referrer_host IS NOT NULL AND referrer_host <> '' GROUP BY referrer_host ORDER BY sessions DESC LIMIT 25"),
      q("SELECT campaign, source, medium, COUNT(DISTINCT session_id) AS sessions, COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE " + W +
        " AND is_landing AND campaign IS NOT NULL AND campaign <> '' GROUP BY campaign, source, medium ORDER BY sessions DESC LIMIT 25"),
      q("SELECT path, COUNT(*) AS sessions FROM vf_analytics_events WHERE " + W + " AND is_landing GROUP BY path ORDER BY sessions DESC LIMIT 20"),
      q("SELECT path, MAX(title) AS title, COUNT(*) AS pageviews, COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE " + W +
        " AND event_type='pageview' GROUP BY path ORDER BY pageviews DESC LIMIT 25"),
      q("SELECT COALESCE(NULLIF(link_text,''), '(no label)') AS label, link_url, link_kind, path, COUNT(*) AS clicks, COUNT(DISTINCT visitor_id) AS visitors " +
        "FROM vf_analytics_events WHERE " + W + " AND event_type='click' GROUP BY 1, link_url, link_kind, path ORDER BY clicks DESC LIMIT 40"),
      q("SELECT COALESCE(link_kind,'button') AS kind, COUNT(*) AS clicks FROM vf_analytics_events WHERE " + W + " AND event_type='click' GROUP BY 1 ORDER BY clicks DESC"),
      q("SELECT COALESCE(country,'??') AS country, COUNT(DISTINCT visitor_id) AS visitors, COUNT(DISTINCT session_id) AS sessions FROM vf_analytics_events WHERE " + W + " GROUP BY 1 ORDER BY visitors DESC LIMIT 25"),
      q("SELECT city, COALESCE(country,'??') AS country, COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE " + W + " AND city IS NOT NULL AND city <> '' GROUP BY city, country ORDER BY visitors DESC LIMIT 20"),
      q("SELECT COALESCE(device,'Other') AS label, COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE " + W + " GROUP BY 1 ORDER BY visitors DESC"),
      q("SELECT COALESCE(browser,'Other') AS label, COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE " + W + " GROUP BY 1 ORDER BY visitors DESC LIMIT 10"),
      q("SELECT COALESCE(os,'Other') AS label, COUNT(DISTINCT visitor_id) AS visitors FROM vf_analytics_events WHERE " + W + " GROUP BY 1 ORDER BY visitors DESC LIMIT 10"),
      q("SELECT EXTRACT(HOUR FROM occurred_at AT TIME ZONE 'Africa/Lagos')::int AS hour, COUNT(DISTINCT session_id) AS sessions FROM vf_analytics_events WHERE " + W + " GROUP BY 1 ORDER BY 1"),
      q("SELECT e.ref_code AS code, u.email, COUNT(DISTINCT e.session_id) AS sessions, COUNT(DISTINCT e.visitor_id) AS visitors, " +
        "(SELECT COUNT(*) FROM vf_user_attribution a WHERE a.ref_code = e.ref_code AND a.created_at >= NOW() - ($1::int * INTERVAL '1 day')) AS signups " +
        "FROM vf_analytics_events e LEFT JOIN vf_referrers r ON r.code = e.ref_code LEFT JOIN vf_users u ON u.id = r.user_id " +
        "WHERE e." + W + " AND e.is_landing AND e.ref_code IS NOT NULL GROUP BY e.ref_code, u.email ORDER BY sessions DESC LIMIT 25"),
      q("SELECT COALESCE(a.first_channel, 'Before tracking') AS channel, COALESCE(a.first_source, '—') AS source, " +
        "COUNT(DISTINCT a.user_id) FILTER (WHERE a.created_at >= NOW() - ($1::int * INTERVAL '1 day')) AS signups, " +
        "COUNT(DISTINCT o.id) AS orders, COUNT(DISTINCT o.user_id) AS buyers, COALESCE(SUM(o.total_minor), 0) AS revenue_cents " +
        "FROM vf_user_attribution a LEFT JOIN vf_orders o ON o.user_id = a.user_id AND o.status IN ('paid','processing','completed') " +
        "AND o.currency = 'USD' AND o.created_at >= NOW() - ($1::int * INTERVAL '1 day') " +
        "GROUP BY 1, 2 HAVING COUNT(DISTINCT a.user_id) FILTER (WHERE a.created_at >= NOW() - ($1::int * INTERVAL '1 day')) > 0 OR COUNT(DISTINCT o.id) > 0 " +
        "ORDER BY revenue_cents DESC, signups DESC LIMIT 30"),
      q("SELECT occurred_at, channel, source, path, country, city, device, browser, os, ref_code, campaign FROM vf_analytics_events " +
        "WHERE " + W + " AND is_landing ORDER BY occurred_at DESC LIMIT 60")
    ]);

    const t = totals[0] || {};
    const p = previous[0] || {};
    const sessionsCount = num(t.sessions);
    const bounced = channels.reduce((sum, row) => sum + num(row.sessions) * num(row.bounce_rate) / 100, 0);
    return sendJson(res, 200, {
      ok: true,
      days,
      updatedAt: new Date().toISOString(),
      totals: {
        visitors: num(t.visitors), sessions: sessionsCount, pageviews: num(t.pageviews), clicks: num(t.clicks),
        signedInVisitors: num(t.signed_in), liveVisitors: num(live[0]?.visitors),
        pagesPerSession: sessionsCount ? Math.round(num(t.pageviews) / sessionsCount * 10) / 10 : 0,
        bounceRate: sessionsCount ? Math.round(bounced / sessionsCount * 1000) / 10 : 0,
        previous: { visitors: num(p.visitors), sessions: num(p.sessions), pageviews: num(p.pageviews) }
      },
      daily: daily.map(r => ({ day: r.day, visitors: num(r.visitors), sessions: num(r.sessions), pageviews: num(r.pageviews), clicks: num(r.clicks) })),
      channels: channels.map(r => ({ channel: r.channel, sessions: num(r.sessions), visitors: num(r.visitors), pageviews: num(r.pageviews), bounceRate: num(r.bounce_rate) })),
      sources: sources.map(r => ({ channel: r.channel, source: r.source, sessions: num(r.sessions), visitors: num(r.visitors) })),
      referringSites: sites.map(r => ({ host: r.host, sessions: num(r.sessions) })),
      campaigns: campaigns.map(r => ({ campaign: r.campaign, source: r.source, medium: r.medium, sessions: num(r.sessions), visitors: num(r.visitors) })),
      landingPages: landings.map(r => ({ path: r.path, sessions: num(r.sessions) })),
      pages: pages.map(r => ({ path: r.path, title: r.title, pageviews: num(r.pageviews), visitors: num(r.visitors) })),
      clicks: clicks.map(r => ({ label: r.label, url: r.link_url, kind: r.link_kind, path: r.path, clicks: num(r.clicks), visitors: num(r.visitors) })),
      clickKinds: clickKinds.map(r => ({ kind: r.kind, clicks: num(r.clicks) })),
      countries: countries.map(r => ({ country: r.country, visitors: num(r.visitors), sessions: num(r.sessions) })),
      cities: cities.map(r => ({ city: r.city, country: r.country, visitors: num(r.visitors) })),
      devices: devices.map(r => ({ label: r.label, visitors: num(r.visitors) })),
      browsers: browsers.map(r => ({ label: r.label, visitors: num(r.visitors) })),
      systems: systems.map(r => ({ label: r.label, visitors: num(r.visitors) })),
      hours: hours.map(r => ({ hour: num(r.hour), sessions: num(r.sessions) })),
      referralCodes: refCodes.map(r => ({ code: r.code, owner: r.email || "Unknown code", sessions: num(r.sessions), visitors: num(r.visitors), signups: num(r.signups) })),
      conversions: conversions.map(r => ({ channel: r.channel, source: r.source, signups: num(r.signups), orders: num(r.orders), buyers: num(r.buyers), revenueCents: num(r.revenue_cents) })),
      recent: recent.map(r => ({ at: r.occurred_at, channel: r.channel, source: r.source, path: r.path, country: r.country, city: r.city, device: r.device, browser: r.browser, os: r.os, refCode: r.ref_code, campaign: r.campaign }))
    });
  } catch (error) {
    if (error && error.code === "42P01") {
      return sendJson(res, 503, { ok: false, error: "Analytics tables are not installed yet. They are created automatically by the next Production deployment." });
    }
    console.error("[admin/analytics]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Analytics are temporarily unavailable." });
  }
};
