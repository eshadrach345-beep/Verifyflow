"use strict";
// Search and sharing basics: titles, descriptions, canonical URLs, share image,
// structured data, sitemap and noindex on private pages.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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

// Search landing pages and guides built from seo/content.js
const { pages: seoPages, guides } = require("../seo/content.js");
const builtSitemap = read("sitemap.xml");
const generated = [
  ...seoPages.map(p => ({ file: p.slug + ".html", url: "https://www.verifyflow.live/" + p.slug, faqs: p.faqs.length, landing: true })),
  ...guides.map(g => ({ file: "guides/" + g.slug + ".html", url: "https://www.verifyflow.live/guides/" + g.slug, faqs: 0, landing: false })),
  { file: "guides.html", url: "https://www.verifyflow.live/guides", faqs: 0, landing: false },
];
const titles = new Set();
for (const g of generated) {
  const html = read(g.file);
  const title = (html.match(/<title>([^<]+)<\/title>/) || [])[1] || "";
  assert.ok(title.length >= 15 && title.length <= 95, g.file + ": title length " + title.length);
  assert.ok(!titles.has(title), g.file + ": unique title"); titles.add(title);
  const desc = (html.match(/<meta name="description" content="([^"]+)"/) || [])[1] || "";
  assert.ok(desc.length >= 70 && desc.length <= 200, g.file + ": description length " + desc.length);
  assert.ok(html.includes('<link rel="canonical" href="' + g.url + '">'), g.file + ": canonical is its own final address");
  assert.equal((html.match(/<h1>/g) || []).length, 1, g.file + ": one H1");
  assert.ok(builtSitemap.includes("<loc>" + g.url + "</loc>"), g.file + ": in the sitemap");
  assert.doesNotMatch(html, /\$\d+\.\d\d/, g.file + ": no hard-coded prices (prices come from the live marketplace)");
  assert.doesNotMatch(html, /noindex/, g.file + ": indexable");
  assert.ok(html.includes('class="vf-mega-footer"') && html.includes('<a href="/guides">Guides</a>'), g.file + ": site footer with guides link");
  const blocks = html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) || [];
  assert.equal(blocks.length, 1, g.file + ": structured data");
  const graph = JSON.parse(blocks[0].replace(/^<script[^>]*>|<\/script>$/g, ""))["@graph"];
  assert.ok(graph.some(x => x["@type"] === "BreadcrumbList"), g.file + ": breadcrumb data");
  if (g.landing) {
    assert.ok(graph.find(x => x["@type"] === "FAQPage").mainEntity.length >= 4, g.file + ": FAQ data");
    assert.ok(graph.some(x => x["@type"] === "Service"), g.file + ": Service data");
    assert.match(html, /href="\/dashboard\?category=(sms|marketing)(&amp;|&)?[^"]*#catalogue"/, g.file + ": opens the live marketplace");
  }
}
for (const p of seoPages) {
  const hub = read(p.kind === "otp" ? "otp-verification.html" : "social-media-boosters.html");
  assert.ok(hub.includes('href="/' + p.slug + '"'), p.slug + " is linked from its hub page");
}
for (const g of guides) assert.ok(read("guides.html").includes('href="/guides/' + g.slug + '"'), g.slug + " is listed on the guides page");
// IndexNow: the key file must sit at the site root and contain exactly its own name
const indexNowKey = fs.readdirSync(path.join(__dirname, "..")).find(f => /^[0-9a-f]{32}\.txt$/.test(f));
assert.ok(indexNowKey, "IndexNow key file present");
assert.equal(read(indexNowKey).trim(), indexNowKey.slice(0, 32), "IndexNow key file holds its key");
// Homepage links to the most searched pages
assert.match(read("index.html"), /<!-- seo-links-home -->[\s\S]*href="\/website-builder"[\s\S]*<!-- \/seo-links-home -->/, "homepage links the business guides");
// Every main public page carries structured data (WebPage and breadcrumb), so search and AI answers understand it
for (const page of ["dashboard.html", "domains.html", "hosting.html", "business-email.html", "website-builder.html", "api-docs.html"]) {
  const block = read(page).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(block, page + ": structured data");
  const types = JSON.parse(block[1])["@graph"].map(x => x["@type"]);
  assert.ok(types.includes("WebPage") && types.includes("BreadcrumbList"), page + ": WebPage and breadcrumb data");
}
// llms.txt: a plain summary for AI assistants, listing the main pages, landing pages and guides
const llms = read("llms.txt");
assert.match(llms, /^# VerifyFlow\n\n> /, "llms.txt starts with the site name and summary");
for (const g of guides) assert.ok(llms.includes("https://www.verifyflow.live/guides/" + g.slug + ")"), "llms.txt lists " + g.slug);
assert.ok(llms.includes("(https://www.verifyflow.live/website-builder)"), "llms.txt lists the main pages");
console.log("SEO tests passed (titles, descriptions, canonical, share image, structured data, sitemap, noindex on private pages).");
