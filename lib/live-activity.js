"use strict";

// Public "Live on VerifyFlow" feed. Turns real completed orders into short, anonymous labels
// ("WhatsApp code · United States", "Instagram followers"). Never exposes names, emails,
// order numbers, links, domains, amounts or anything a customer typed.

const SAFE_APPS = [
  "WhatsApp", "Telegram", "Google", "Gmail", "YouTube", "Facebook", "Instagram", "TikTok", "Twitter",
  "Discord", "Snapchat", "Signal", "Viber", "WeChat", "LINE", "Tinder", "Bumble", "Uber", "Bolt", "Amazon",
  "Microsoft", "Outlook", "Apple", "PayPal", "Netflix", "Spotify", "LinkedIn", "Reddit", "Pinterest", "Twitch",
  "Steam", "OpenAI", "ChatGPT", "Claude", "Yahoo", "Shopee", "Lazada", "Grab", "Airbnb", "Coinbase", "Binance",
  "OKX", "Bybit", "Kucoin", "Payoneer", "Wise", "Skrill", "Revolut", "Cash App", "Venmo", "Truecaller", "Threads"
];
const SAFE_PLATFORMS = ["Instagram", "TikTok", "YouTube", "Facebook", "X (Twitter)", "Telegram", "Spotify", "Twitch",
  "LinkedIn", "Discord", "Threads", "Snapchat", "Pinterest", "SoundCloud", "Reddit", "Kick", "Audiomack", "Website"];
const SAFE_KINDS = ["Followers", "Likes", "Views", "Comments", "Members", "Plays", "Subscribers", "Shares", "Reactions", "Streams", "Traffic"];

const ICONS = {
  sms_otp: "✉", long_term_number: "◉", dedicated_number: "▣", mobile_proxy: "◎", smm_service: "✦",
  rdp_server: "▤", domain_registration: "⌘", business_email: "✉", hlr_lookup: "⌕", esim: "◇", manual_service: "▤"
};

function findWord(text, list) {
  const value = " " + String(text || "").toLowerCase().replace(/[^a-z0-9 ()]+/g, " ") + " ";
  for (const item of list) {
    const needle = item.toLowerCase().replace(/[^a-z0-9 ()]+/g, " ");
    if (value.includes(" " + needle + " ")) return item;
  }
  return "";
}

function countryName(value) {
  const text = String(value || "").trim();
  return /^[A-Za-z][A-Za-z .'-]{1,28}$/.test(text) ? text : "";
}

/** @returns {{ label: string, detail: string, icon: string, topic: string } | null} */
function describeOrder(row) {
  const type = String(row.product_type || "");
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const snap = meta.checkout && meta.checkout.productSnapshot && typeof meta.checkout.productSnapshot === "object" ? meta.checkout.productSnapshot : {};
  const input = meta.checkout && meta.checkout.supplierInput && typeof meta.checkout.supplierInput === "object" ? meta.checkout.supplierInput : {};
  const icon = ICONS[type] || "✓";
  if (type === "sms_otp") {
    const app = findWord([snap.productName, snap.serviceName, input.productName, row.product_name].join(" "), SAFE_APPS);
    return { label: app ? app + " verification code" : "SMS verification code", detail: countryName(input.country || snap.country), icon, topic: app || "OTP codes" };
  }
  if (type === "smm_service") {
    const platform = SAFE_PLATFORMS.includes(String(meta.platform || snap.platform)) ? String(meta.platform || snap.platform) : findWord(row.product_name, SAFE_PLATFORMS);
    const kind = findWord([snap.productName, row.product_name].join(" "), SAFE_KINDS);
    const label = platform ? platform + " " + (kind ? kind.toLowerCase() : "boost") : "Social media boost";
    return { label, detail: "", icon, topic: platform || "Social boosters" };
  }
  const simple = {
    long_term_number: ["Number rental", "Number rentals"],
    dedicated_number: ["Dedicated number", "Dedicated numbers"],
    mobile_proxy: ["Mobile proxy", "Mobile proxies"],
    rdp_server: ["Cloud server", "Cloud servers"],
    domain_registration: ["Domain name", "Domains"],
    business_email: ["Business email", "Business email"],
    hlr_lookup: ["Number lookup", "Lookups"],
    esim: ["eSIM", "eSIM"],
    manual_service: ["Hosting plan", "Hosting"]
  }[type];
  if (!simple) return null;
  const detail = type === "long_term_number" || type === "dedicated_number" ? countryName(input.country || snap.country) : "";
  return { label: simple[0], detail, icon, topic: simple[1] };
}

function buildFeed(recentRows, weekRows, browsingNow) {
  const recent = [];
  for (const row of recentRows) {
    const d = describeOrder(row);
    if (d) recent.push({ ...d, at: new Date(row.updated_at || row.created_at).toISOString() });
    if (recent.length >= 12) break;
  }
  const counts = new Map();
  let delivered = 0;
  for (const row of weekRows) {
    const d = describeOrder(row);
    if (!d) continue;
    delivered += 1;
    counts.set(d.topic, (counts.get(d.topic) || 0) + 1);
  }
  const trending = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([topic, orders]) => ({ topic, orders }));
  return { recent, trending, deliveredThisWeek: delivered, browsingNow: Math.max(0, Number(browsingNow) || 0) };
}

module.exports = { describeOrder, buildFeed, SAFE_APPS, SAFE_PLATFORMS };
