"use strict";
const assert = require("node:assert/strict");
const builder = require("../lib/website-builder");
assert.equal(builder.PLANS.starter.priceMinor, 500);
assert.equal(builder.PLANS.pro.priceMinor, 1500);
assert.equal(builder.PLANS.business.priceMinor, 3000);
assert.equal(builder.PLANS.business.monthlyCredits, 2500);
assert.equal(builder.PLANS.business.removeBranding, true);
assert.equal(builder.PLANS.pro.removeBranding, false);
assert.equal(builder.FREE_CREDITS, 25);
assert.equal(builder.WEBSITE_GENERATION_COST, 20);
assert.equal(builder.SECTION_REWRITE_COST, 3);
assert.equal(builder.slugify("Café & Co."), "cafe-co");
assert.equal(builder.safeUrl("javascript:alert(1)"), "");
assert.equal(builder.safeUrl("https://example.com"), "https://example.com");
assert.equal(builder.safeUrl("//evil.test"), "");
const site = builder.normalizeSite({
  siteName: "Test Biz",
  brand: { primary: "#123456", accent: "#abcdef", background: "red" },
  pages: [{ title: "Home", sections: [{ id: "x", type: "hero", heading: "Hello <script>", body: "Welcome", buttonUrl: "javascript:alert(1)", items: [{ title: "One", body: "Two" }] }] }]
});
assert.equal(site.siteName, "Test Biz");
assert.equal(site.brand.primary, "#123456");
assert.equal(site.brand.background, "#ffffff");
assert.equal(site.pages[0].sections[0].buttonUrl, "");
assert.equal(site.pages[0].sections[0].heading, "Hello <script>");
assert.throws(() => builder.normalizeSite({ pages: [] }));
assert.throws(() => builder.normalizeSite({ pages: [{ title: "1" }, { title: "2" }] }, { maxPages: 1 }));
console.log("Website Builder pricing, URL safety and site schema tests passed.");
