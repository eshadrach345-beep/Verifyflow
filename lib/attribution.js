"use strict";

// Traffic attribution: turns a page URL, its referrer and the browser's user agent into
// a channel (Social, Search, Referral program, Email, Paid, Other websites, Direct),
// a named source (Facebook, Google, WhatsApp, …) and device/browser/OS labels.
// Pure functions only, so they are easy to test.

const SOCIAL = [
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$|^l\.facebook\.com$|^m\.facebook\.com$/, "Facebook"],
  [/(^|\.)instagram\.com$|^l\.instagram\.com$/, "Instagram"],
  [/(^|\.)t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/, "X (Twitter)"],
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/, "LinkedIn"],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, "YouTube"],
  [/(^|\.)whatsapp\.com$|(^|\.)wa\.me$/, "WhatsApp"],
  [/(^|\.)t\.me$|(^|\.)telegram\.org$|(^|\.)telegram\.me$/, "Telegram"],
  [/(^|\.)reddit\.com$/, "Reddit"],
  [/(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/, "Pinterest"],
  [/(^|\.)snapchat\.com$/, "Snapchat"],
  [/(^|\.)threads\.net$/, "Threads"],
  [/(^|\.)discord\.com$|(^|\.)discord\.gg$/, "Discord"],
  [/(^|\.)quora\.com$/, "Quora"],
  [/(^|\.)nairaland\.com$/, "Nairaland"]
];

const SEARCH = [
  [/(^|\.)google\.[a-z.]+$/, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)yahoo\.[a-z.]+$/, "Yahoo"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yandex\.[a-z.]+$/, "Yandex"],
  [/(^|\.)baidu\.com$/, "Baidu"],
  [/(^|\.)ecosia\.org$/, "Ecosia"],
  [/(^|\.)brave\.com$/, "Brave Search"],
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$|(^|\.)perplexity\.ai$|(^|\.)claude\.ai$|(^|\.)gemini\.google\.com$|(^|\.)copilot\.microsoft\.com$/, "AI assistant"]
];

const EMAIL = /(^|\.)mail\.google\.com$|(^|\.)outlook\.(live|office)\.com$|(^|\.)mail\.yahoo\.com$|(^|\.)mail\.proton\.me$/;

const SOCIAL_UTM = {
  facebook: "Facebook", fb: "Facebook", meta: "Facebook", instagram: "Instagram", ig: "Instagram",
  twitter: "X (Twitter)", x: "X (Twitter)", tiktok: "TikTok", linkedin: "LinkedIn", youtube: "YouTube",
  whatsapp: "WhatsApp", wa: "WhatsApp", telegram: "Telegram", tg: "Telegram", reddit: "Reddit",
  pinterest: "Pinterest", snapchat: "Snapchat", threads: "Threads", discord: "Discord", nairaland: "Nairaland"
};

const clean = (value, max = 120) => String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);

function hostOf(url) {
  try { return new URL(String(url)).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return ""; }
}

function match(list, host) {
  for (const [pattern, name] of list) if (pattern.test(host)) return name;
  return "";
}

function title(value) {
  const text = clean(value, 60).replace(/[_-]+/g, " ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

/**
 * @param {{ url?: string, referrer?: string, siteHost?: string }} input
 * @returns {{ channel: string, source: string, medium: string, campaign: string, referrerHost: string, refCode: string, internal: boolean }}
 */
function classifyTraffic(input = {}) {
  let params = new URLSearchParams();
  try { params = new URL(String(input.url || ""), "https://verifyflow.invalid").searchParams; } catch {}
  const utmSource = clean(params.get("utm_source"), 80).toLowerCase();
  const utmMedium = clean(params.get("utm_medium"), 80).toLowerCase();
  const campaign = clean(params.get("utm_campaign"), 120);
  const refCode = normalizeRefCode(params.get("ref"));
  const referrerHost = hostOf(input.referrer);
  const siteHost = String(input.siteHost || "").toLowerCase().replace(/^www\./, "");
  const internal = Boolean(referrerHost && siteHost && (referrerHost === siteHost || referrerHost.endsWith("." + siteHost)));
  const hasClickId = params.has("fbclid") ? "Facebook" : params.has("gclid") ? "Google" : params.has("ttclid") ? "TikTok" : params.has("twclid") ? "X (Twitter)" : "";

  if (refCode) return { channel: "Referral program", source: "Referral " + refCode, medium: "referral", campaign, referrerHost, refCode, internal };

  if (utmSource || utmMedium) {
    const social = SOCIAL_UTM[utmSource] || match(SOCIAL, utmSource);
    const paid = /^(cpc|ppc|paid|paidsocial|paid_social|paid-social|ads?|display|cpm|sponsored)$/.test(utmMedium);
    const channel = paid ? "Paid ads"
      : /e-?mail|newsletter/.test(utmMedium) || /e-?mail|newsletter/.test(utmSource) ? "Email"
      : social || /social/.test(utmMedium) ? "Social media"
      : /organic|seo/.test(utmMedium) ? "Search"
      : /sms/.test(utmMedium) ? "SMS"
      : /affiliate|referral|partner|influencer/.test(utmMedium) ? "Partners & influencers"
      : "Campaigns";
    return { channel, source: social || title(utmSource) || "Unknown", medium: utmMedium || "(none)", campaign, referrerHost, refCode: "", internal };
  }

  if (hasClickId) {
    return { channel: "Paid ads", source: hasClickId, medium: "click-id", campaign, referrerHost, refCode: "", internal };
  }

  if (!referrerHost || internal) {
    return { channel: internal ? "Internal" : "Direct", source: internal ? "VerifyFlow" : "Direct / typed / app", medium: "(none)", campaign, referrerHost, refCode: "", internal };
  }

  const social = match(SOCIAL, referrerHost);
  if (social) return { channel: "Social media", source: social, medium: "social", campaign, referrerHost, refCode: "", internal };
  const search = match(SEARCH, referrerHost);
  if (search) return { channel: search === "AI assistant" ? "AI assistants" : "Search", source: search === "AI assistant" ? title(referrerHost.split(".")[0]) : search, medium: "organic", campaign, referrerHost, refCode: "", internal };
  if (EMAIL.test(referrerHost)) return { channel: "Email", source: referrerHost, medium: "email", campaign, referrerHost, refCode: "", internal };
  return { channel: "Other websites", source: referrerHost, medium: "referral", campaign, referrerHost, refCode: "", internal };
}

function normalizeRefCode(value) {
  const code = String(value || "").trim().toUpperCase();
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : "";
}

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp\/|telegrambot|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch|go-http|java\/|vercel-screenshot|chrome-lighthouse/i;

function parseUserAgent(ua) {
  const text = String(ua || "");
  const bot = !text || BOT.test(text);
  const device = /ipad|tablet|(android(?!.*mobile))/i.test(text) ? "Tablet" : /mobi|iphone|ipod|android.*mobile|windows phone/i.test(text) ? "Mobile" : "Desktop";
  const browser = /edg\//i.test(text) ? "Edge"
    : /opr\/|opera/i.test(text) ? "Opera"
    : /samsungbrowser/i.test(text) ? "Samsung Internet"
    : /ucbrowser/i.test(text) ? "UC Browser"
    : /fban|fbav|instagram|tiktok|snapchat|line\//i.test(text) ? "In-app browser"
    : /firefox|fxios/i.test(text) ? "Firefox"
    : /chrome|crios/i.test(text) ? "Chrome"
    : /safari/i.test(text) ? "Safari"
    : "Other";
  const os = /windows/i.test(text) ? "Windows"
    : /iphone|ipad|ipod/i.test(text) ? "iOS"
    : /android/i.test(text) ? "Android"
    : /mac os x|macintosh/i.test(text) ? "macOS"
    : /cros/i.test(text) ? "ChromeOS"
    : /linux/i.test(text) ? "Linux"
    : "Other";
  return { bot, device, browser, os };
}

module.exports = { classifyTraffic, parseUserAgent, normalizeRefCode, hostOf };
