"use strict";
// The address customers, payment providers and emails are sent to. PUBLIC_APP_URL is used only
// when it is a valid HTTPS address on a live VerifyFlow domain; anything else (for example the
// expired verifyflow.us.ci) falls back to https://www.verifyflow.live, so payment return links,
// webhooks and email links never point at a dead site.
const DEFAULT_ORIGIN = "https://www.verifyflow.live";
const LIVE_HOSTS = ["verifyflow.live", "www.verifyflow.live"];

function publicAppUrl(env = process.env) {
  const raw = String(env.PUBLIC_APP_URL || "").trim();
  if (!raw) return DEFAULT_ORIGIN;
  try {
    const url = new URL(raw);
    const extra = String(env.VERIFYFLOW_PUBLIC_HOSTS || "").split(",").map(h => h.trim().toLowerCase()).filter(Boolean);
    if (url.protocol !== "https:" || url.username || url.password) return DEFAULT_ORIGIN;
    if (!LIVE_HOSTS.includes(url.hostname.toLowerCase()) && !extra.includes(url.hostname.toLowerCase())) return DEFAULT_ORIGIN;
    return url.origin;
  } catch {
    return DEFAULT_ORIGIN;
  }
}

module.exports = { publicAppUrl, DEFAULT_ORIGIN };
