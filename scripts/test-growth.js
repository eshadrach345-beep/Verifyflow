"use strict";
// Traffic attribution, referral price list and referred-checkout pricing.
const assert = require("node:assert/strict");
const { classifyTraffic, parseUserAgent, normalizeRefCode } = require("../lib/attribution");
const referrals = require("../lib/referrals");

const site = "verifyflow.us.ci";
const c = (url, referrer) => classifyTraffic({ url: "https://" + site + url, referrer, siteHost: site });

assert.equal(c("/", "").channel, "Direct");
assert.equal(c("/", "https://l.facebook.com/l.php?u=x").source, "Facebook");
assert.equal(c("/", "https://l.facebook.com/").channel, "Social media");
assert.equal(c("/", "https://t.co/abc").source, "X (Twitter)");
assert.equal(c("/", "https://www.instagram.com/").source, "Instagram");
assert.equal(c("/", "https://wa.me/123").source, "WhatsApp");
assert.equal(c("/", "https://t.me/channel").source, "Telegram");
assert.equal(c("/", "https://www.tiktok.com/").source, "TikTok");
assert.equal(c("/", "https://www.google.com.ng/").channel, "Search");
assert.equal(c("/", "https://www.google.com.ng/").source, "Google");
assert.equal(c("/", "https://chatgpt.com/").channel, "AI assistants");
assert.equal(c("/", "https://someblog.example/post").channel, "Other websites");
assert.equal(c("/", "https://someblog.example/post").source, "someblog.example");
assert.equal(c("/dashboard.html", "https://verifyflow.us.ci/").channel, "Internal");
const ig = c("/?utm_source=instagram&utm_medium=social&utm_campaign=black_friday", "");
assert.deepEqual([ig.channel, ig.source, ig.campaign], ["Social media", "Instagram", "black_friday"]);
assert.equal(c("/?utm_source=facebook&utm_medium=cpc", "").channel, "Paid ads");
assert.equal(c("/?utm_source=newsletter&utm_medium=email", "").channel, "Email");
assert.equal(c("/?fbclid=abc", "").channel, "Paid ads");
const ref = c("/?ref=ab12cd34", "https://wa.me/1");
assert.deepEqual([ref.channel, ref.refCode], ["Referral program", "AB12CD34"]);
assert.equal(normalizeRefCode("bad code!"), "");

assert.equal(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile/15E148 Safari/604.1").device, "Mobile");
assert.equal(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile/15E148 Safari/604.1").os, "iOS");
assert.equal(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36").browser, "Chrome");
assert.equal(parseUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36 [FBAN/FB4A;FBAV/1]").browser, "In-app browser");
assert.equal(parseUserAgent("Googlebot/2.1").bot, true);
assert.equal(parseUserAgent("").bot, true);

// Referral price list: +5%, rounded up to the next cent.
assert.equal(referrals.UPLIFT_PERCENT, 5);
assert.equal(referrals.upliftCents(100), 105);
assert.equal(referrals.upliftCents(199), 209);
assert.equal(referrals.upliftCents(2000), 2100);
const list = referrals.upliftPrices({ ok: true, sections: { sms: { items: [{ priceCents: 100, supplierPriceCents: 40, durations: [{ days: 7, priceCents: 1000 }] }] } }, marketing: [{ pricePer1000Minor: "300" }], pricePerMailboxMinor: 500 });
assert.equal(list.sections.sms.items[0].priceCents, 105);
assert.equal(list.sections.sms.items[0].supplierPriceCents, 40, "supplier costs are never touched");
assert.equal(list.sections.sms.items[0].durations[0].priceCents, 1050);
assert.equal(list.marketing[0].pricePer1000Minor, "315");
assert.equal(list.pricePerMailboxMinor, 525);
assert.equal(list.ok, true);

// Referred checkout: charge the referral price, never more than shown.
assert.deepEqual(referrals.priceReferredCheckout(1000, 1050), { chargedCents: 1050, orderValueCents: 1000, commissionCents: 50 });
assert.deepEqual(referrals.priceReferredCheckout(1000, null), { chargedCents: 1050, orderValueCents: 1000, commissionCents: 50 });
assert.deepEqual(referrals.priceReferredCheckout(1000, 1049), { chargedCents: 1049, orderValueCents: 1000, commissionCents: 49 }, "rounding differences favour the customer");
assert.deepEqual(referrals.priceReferredCheckout(1000, 1000), { chargedCents: 1000, orderValueCents: 1000, commissionCents: 0 }, "shown the normal price → charged the normal price");
assert.deepEqual(referrals.priceReferredCheckout(1000, 1200), { chargedCents: 1050, orderValueCents: 1000, commissionCents: 50 });
assert.deepEqual(referrals.priceReferredCheckout(1000, 900), { priceChanged: true, priceCents: 1050 });

assert.equal(referrals.maskEmail("jane.doe@gmail.com"), "j•••e@gmail.com");
assert.ok(referrals.PRICED_ROUTES.has("catalog") && !referrals.PRICED_ROUTES.has("domains/catalog"));

(async () => {
  const handler = async (req, res) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ items: [{ priceCents: 200 }] })); };
  const wrapped = referrals.withReferralPrices(handler);
  const run = async url => {
    const headers = {};
    const res = { setHeader(k, v) { headers[k.toLowerCase()] = v; }, getHeader(k) { return headers[k.toLowerCase()]; }, end(b) { this.body = String(b); } };
    await wrapped({ url, query: {} }, res);
    return JSON.parse(res.body);
  };
  assert.equal((await run("/api?path=catalog")).items[0].priceCents, 200);
  assert.equal((await run("/api?path=catalog&rp=1")).items[0].priceCents, 210);

  const mockReq = cookie => ({ headers: { cookie } });
  assert.equal(referrals.requestRefCode(mockReq("a=1; vf_ref=AB12CD34; b=2")), "AB12CD34");
  assert.equal(referrals.requestRefCode(mockReq("vf_ref=<script>")), "");
  const cookies = [];
  const res = { getHeader: () => cookies.length ? cookies.slice() : undefined, setHeader: (k, v) => { cookies.length = 0; cookies.push(...v); } };
  referrals.appendSetCookie(res, "vf_session=x");
  referrals.setReferralCookies(res, "AB12CD34");
  assert.equal(cookies.length, 3, "referral cookies are added without replacing the session cookie");
  assert.ok(cookies[1].includes("HttpOnly") && cookies[2].startsWith("vf_rp=1") && !cookies[2].includes("HttpOnly"));

  // The checkout applies referral pricing only for referred customers and records the commission.
  const create = require("fs").readFileSync(require("path").join(__dirname, "../api-handlers/orders/create.js"), "utf8");
  assert.match(create, /referralForCustomer\(getPool\(\), user\.id\)/);
  assert.match(create, /priceReferredCheckout\(quote\.salePriceCents, shownPrice\)/);
  assert.match(create, /\{ referral: quote\.referral \}/);
  const tracker = require("fs").readFileSync(require("path").join(__dirname, "../vf-analytics.js"), "utf8");
  for (const route of referrals.PRICED_ROUTES) assert.ok(tracker.includes('"/api/' + route + '"'), "tracker requests the referral list for " + route);
  const schema = require("../lib/growth-schema");
  assert.equal(schema.SQL, require("fs").readFileSync(require("path").join(__dirname, "../db/migrations/038_analytics_and_referrals.sql"), "utf8"), "runtime schema mirrors migration 038");
  delete process.env.VERCEL_ENV;
  assert.equal(await schema.ensureGrowthSchema({ query() { throw new Error("must not touch the database outside Production"); } }), false);
  // Live activity shows anonymous labels only, never customer data.
  const { describeOrder, buildFeed } = require("../lib/live-activity");
  const smm = describeOrder({ product_type: "smm_service", product_name: "Instagram Followers [Real]", metadata: { platform: "Instagram", checkout: { productSnapshot: { productName: "Instagram Followers [Real]", targetUrl: "https://instagram.com/private_handle" } } } });
  assert.equal(smm.label, "Instagram followers");
  assert.ok(!JSON.stringify(smm).includes("private_handle"));
  const mail = describeOrder({ product_type: "business_email", product_name: "Business email for secretbrand.com", metadata: {} });
  assert.equal(mail.label, "Business email");
  assert.equal(describeOrder({ product_type: "sms_otp", product_name: "x", metadata: { checkout: { supplierInput: { country: "<b>" } } } }).detail, "", "unsafe country text is dropped");
  assert.equal(describeOrder({ product_type: "sms_otp", product_name: "WhatsApp", metadata: {} }).label, "WhatsApp verification code");
  const feed = buildFeed([], [{ product_type: "mobile_proxy", metadata: {} }, { product_type: "mobile_proxy", metadata: {} }], "4");
  assert.deepEqual(feed.trending, [{ topic: "Mobile proxies", orders: 2 }]);
  assert.equal(feed.browsingNow, 4);
  console.log("Growth tests passed (traffic attribution, referral price list, referred checkout pricing).");
})().catch(error => { console.error(error); process.exit(1); });
