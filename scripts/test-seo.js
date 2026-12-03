"use strict";
// Search and sharing basics: titles, descriptions, canonical URLs, share image,
// structured data, sitemap and noindex on private pages.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = file => fs.readFileSync(file, "utf8");
const landing = ["otp-verification.html", "virtual-numbers.html", "social-media-boosters.html", "mobile-proxies.html"];
const publicPages = ["index.html", "dashboard.html", "domains.html", "hosting.html", "business-email.html", "faq.html", "terms.html", "privacy.html", "acceptable-use.html", ...landing];
for (const page of publicPages) {
  const html = read(page);
  const title = (html.match(/<title>([^<]+)<\/title>/) || [])[1] || "";
  assert.ok(title.length >= 15 && title.length <= 95, page + ": title length " + title.length);
  assert.match(html, /<meta name="description" content="[^"]{50,}"/, page + ": description");
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.verifyflow\.live\//, page + ": canonical");
  assert.ok(html.includes('content="https://www.verifyflow.live/assets/og-image.jpg"'), page + ": share image");
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'), page + ": large share card");
  assert.doesNotMatch(html, /<meta name="robots" content="noindex/, page + " must be indexable");
  for (const block of html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) || []) JSON.parse(block.replace(/^<script[^>]*>|<\/script>$/g, ""));
}
for (const page of landing) {
  const html = read(page);
  assert.equal((html.match(/<h1>/g) || []).length, 1, page + ": one H1");
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = ld["@graph"].find(item => item["@type"] === "FAQPage");
  assert.ok(faq.mainEntity.length >= 4, page + ": FAQ data");
  assert.ok(ld["@graph"].some(item => item["@type"] === "Service"), page + ": Service data");
  assert.match(html, /href="\/dashboard\?category=[a-z]+#catalogue"/, page + ": links to the live marketplace");
}
const faqLd = JSON.parse(read("faq.html").match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
assert.equal(faqLd["@type"], "FAQPage"); assert.ok(faqLd.mainEntity.length >= 20);
for (const page of ["account.html", "payment-return.html", "verify-email.html", "reset-password.html", "forgot-password.html", "admin.html", "admin-login.html"])
  assert.match(read(page), /<meta name="robots" content="noindex,nofollow">/, page + " is kept out of search");
const sitemap = read("sitemap.xml");
for (const page of publicPages) {
  const path = page === "index.html" ? "/" : "/" + page.replace(/\.html$/, "");
  assert.ok(sitemap.includes("<loc>https://www.verifyflow.live" + path + "</loc>"), "sitemap lists " + path);
}
// Vercel cleanUrls answers every ".html" address with a 308 redirect, and search engines skip redirecting
// addresses in a sitemap or canonical tag, so only the final, extensionless addresses may appear there.
assert.doesNotMatch(sitemap, /\.html</, "sitemap lists only final (extensionless) addresses");
for (const page of publicPages) {
  const html = read(page);
  assert.doesNotMatch(html, /<link rel="canonical" href="[^"]*\.html"/, page + ": canonical is the final address");
  assert.doesNotMatch(html, /property="og:url" content="[^"]*\.html"/, page + ": share address is the final address");
}
assert.ok(read("robots.txt").includes("Sitemap: https://www.verifyflow.live/sitemap.xml"));
const image = fs.readFileSync("assets/og-image.jpg");
assert.ok(image[0] === 0xff && image[1] === 0xd8 && image.length < 200000, "share image is a small JPEG");
assert.ok(read("index.html").includes('href="/otp-verification">OTP verification'), "footer links to the keyword pages");
console.log("SEO tests passed (titles, descriptions, canonical, share image, structured data, sitemap, noindex on private pages).");
