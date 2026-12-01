"use strict";

// Receives first-party page views and clicks from /vf-analytics.js.
// Stores only the page path (never query strings), the referring site's host,
// coarse location from Vercel's edge headers and device/browser labels. No IP addresses.
const { randomBytes } = require("node:crypto");
const { getPool, getSessionUser, readJson, sameOrigin } = require("../../lib/auth");
const { classifyTraffic, parseUserAgent } = require("../../lib/attribution");
const { ensureGrowthSchema } = require("../../lib/growth-schema");
const {
  readCookieValue, appendSetCookie, setReferralCookies, referrerForCode, bindReferral, requestRefCode
} = require("../../lib/referrals");

const SESSION_MINUTES = 30;
const throttle = new Map();

function noContent(res) {
  res.statusCode = 204;
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

const clip = (value, max) => {
  const text = String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return text ? text.slice(0, max) : null;
};

function pathOnly(value) {
  try {
    const url = new URL(String(value || ""), "https://verifyflow.invalid");
    return url.origin === "https://verifyflow.invalid" ? url.pathname : url.origin + url.pathname;
  } catch { return null; }
}

function decodeHeader(value) {
  try { return decodeURIComponent(String(value || "")); } catch { return String(value || ""); }
}

function encodeState(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeState(value) {
  try {
    const parsed = JSON.parse(Buffer.from(String(value || ""), "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch { return null; }
}

function secure() {
  return process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
}

function allowed(visitorId) {
  const minute = Math.floor(Date.now() / 60000);
  const key = visitorId + ":" + minute;
  const count = (throttle.get(key) || 0) + 1;
  throttle.set(key, count);
  if (throttle.size > 5000) for (const k of throttle.keys()) if (!k.endsWith(":" + minute)) throttle.delete(k);
  return count <= 60;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.statusCode = 405;
    return res.end();
  }
  // Preview deployments share the production database; only the live site records traffic.
  if (process.env.VERCEL_ENV === "preview") return noContent(res);
  if (!sameOrigin(req)) return noContent(res);

  let body;
  try { body = await readJson(req); } catch { return noContent(res); }
  const type = body && body.type === "click" ? "click" : body && body.type === "pageview" ? "pageview" : "";
  if (!type) return noContent(res);

  const agent = parseUserAgent(req.headers["user-agent"]);
  if (agent.bot) return noContent(res);

  let visitorId = readCookieValue(req, "vf_vid");
  if (!/^[a-f0-9]{32}$/.test(visitorId)) {
    visitorId = randomBytes(16).toString("hex");
    appendSetCookie(res, "vf_vid=" + visitorId + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (365 * 86400) + secure());
  }
  if (!allowed(visitorId)) return noContent(res);

  let sessionId = readCookieValue(req, "vf_sid");
  const newSession = !/^[a-f0-9]{24}$/.test(sessionId);
  if (newSession) sessionId = randomBytes(12).toString("hex");
  appendSetCookie(res, "vf_sid=" + sessionId + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (SESSION_MINUTES * 60) + secure());

  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const traffic = classifyTraffic({ url: body.url, referrer: body.referrer, siteHost: host });
  const path = pathOnly(body.path || body.url) || "/";

  // A session keeps the source it arrived from; a new campaign/referral link starts a new attribution.
  let session = decodeState(readCookieValue(req, "vf_sa"));
  const freshSource = type === "pageview" && (newSession || !session || (!traffic.internal && traffic.channel !== "Direct"));
  if (freshSource) {
    session = { ch: traffic.channel, src: traffic.source, med: traffic.medium, cmp: traffic.campaign, rh: traffic.referrerHost, ref: traffic.refCode };
  }
  if (session) appendSetCookie(res, "vf_sa=" + encodeState(session) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (SESSION_MINUTES * 60) + secure());
  const attribution = session || { ch: "Direct", src: "Direct / typed / app", med: "(none)", cmp: "", rh: "", ref: "" };

  if (type === "pageview" && !readCookieValue(req, "vf_ft")) {
    appendSetCookie(res, "vf_ft=" + encodeState({ ch: attribution.ch, src: attribution.src, cmp: attribution.cmp || "", land: path, at: Date.now() }) +
      "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (365 * 86400) + secure());
  }

  const db = getPool();
  await ensureGrowthSchema(db);
  try {
    const user = type === "pageview" && readCookieValue(req, "vf_session") !== "" ? await getSessionUser(req).catch(() => null) : null;

    if (type === "pageview" && traffic.refCode) {
      const referrer = await referrerForCode(db, traffic.refCode).catch(() => null);
      if (referrer && (!user || user.id !== referrer.userId)) {
        if (user) {
          const bound = await bindReferral(db, user.id, referrer.code).catch(() => "");
          if (bound && bound !== requestRefCode(req)) setReferralCookies(res, bound);
        } else if (requestRefCode(req) !== referrer.code) {
          setReferralCookies(res, referrer.code);
        }
      }
    }

    await db.query(
      "INSERT INTO vf_analytics_events (event_type, visitor_id, session_id, user_id, is_landing, path, title, channel, source, medium, campaign, referrer_host, ref_code, country, region, city, device, browser, os, link_url, link_text, link_kind) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)",
      [type, visitorId, sessionId, user ? user.id : null, type === "pageview" && freshSource, clip(path, 300), clip(body.title, 160),
        clip(attribution.ch, 60) || "Direct", clip(attribution.src, 120) || "Direct / typed / app", clip(attribution.med, 60), clip(attribution.cmp, 120),
        clip(attribution.rh, 160), clip(attribution.ref, 12),
        clip(req.headers["x-vercel-ip-country"], 2), clip(decodeHeader(req.headers["x-vercel-ip-country-region"]), 60), clip(decodeHeader(req.headers["x-vercel-ip-city"]), 80),
        agent.device, agent.browser, agent.os,
        type === "click" ? clip(pathOnly(body.linkUrl), 500) : null, type === "click" ? clip(body.linkText, 120) : null, type === "click" ? clip(body.linkKind, 20) : null]
    );
  } catch (error) {
    if (error && error.code !== "42P01") console.error("[analytics/collect]", error.code || error.message);
  }
  return noContent(res);
};
