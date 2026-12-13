"use strict";
const assert = require("node:assert/strict");
const builder = require("../lib/website-builder");
assert.equal(builder.PLANS.starter.priceMinor, 500);
assert.equal(builder.PLANS.pro.priceMinor, 1500);
assert.equal(builder.PLANS.business.priceMinor, 3000);
assert.equal(builder.PLANS.business.monthlyCredits, 1000);
assert.equal(builder.PLANS.business.removeBranding, true);
assert.equal(builder.PLANS.pro.removeBranding, true);
assert.equal(builder.PLANS.free.removeBranding, false);
assert.equal(builder.PLANS.starter.removeBranding, false);
// Every paid build must earn at least $0.40 so AI costs (about $0.10-$0.35) stay covered,
// on every term. Unlimited is checked at its fair-use limit (the worst case).
for (const plan of Object.values(builder.PLANS).filter(p => p.priceMinor)) {
  for (const term of builder.planTerms(plan)) {
    const builds = plan.unlimited ? builder.UNLIMITED_BUILDS_PER_30_DAYS * term.months : term.credits / builder.WEBSITE_GENERATION_COST;
    const perBuild = term.priceMinor / builds;
    assert.ok(perBuild >= (plan.unlimited ? 25 : 40), plan.code + " " + term.label + " earns only " + perBuild + " cents per build");
  }
}
// Prices the owner chose: from $5, Unlimited 6 months $200.
assert.equal(builder.termPrice(builder.PLANS.starter, 1), 500);
assert.equal(builder.termPrice(builder.PLANS.unlimited, 6), 20000);
assert.deepEqual(builder.planTerms(builder.PLANS.starter).map(t => t.priceMinor), [500, 1350, 2550, 4800, 8400]);
assert.deepEqual(builder.planTerms(builder.PLANS.unlimited).map(t => t.priceMinor), [4000, 11000, 20000, 36000, 65000]);
assert.equal(builder.PLANS.free.canBuild, false, "building and publishing need a plan");
assert.equal(builder.termPrice(builder.PLANS.pro, 5), null, "only 1, 3, 6, 12 and 24 month terms");
for (const pack of Object.values(builder.CREDIT_PACKS)) {
  assert.ok(pack.priceMinor / (pack.credits / builder.WEBSITE_GENERATION_COST) >= 70, pack.code + " pack is under-priced");
}
// Upgrade, renew and downgrade quotes.
{
  const now = Date.parse("2026-12-01T00:00:00Z");
  const halfway = { plan_code: "starter", status: "active", ends_at: new Date(now + 15 * 864e5).toISOString(), price_minor: 500 };
  assert.deepEqual(builder.planQuote("pro", null, now), { kind: "buy", chargeMinor: 1500 });
  assert.deepEqual(builder.planQuote("starter", halfway, now), { kind: "renew", chargeMinor: 500 });
  assert.deepEqual(builder.planQuote("pro", halfway, now), { kind: "upgrade", chargeMinor: 1250, creditMinor: 250 });
  // A 6-month plan halfway through credits half of what was paid, not 30-day multiples.
  const longPlan = { plan_code: "starter", status: "active", starts_at: new Date(now - 90 * 864e5).toISOString(), ends_at: new Date(now + 90 * 864e5).toISOString(), price_minor: 2550 };
  assert.deepEqual(builder.planQuote("unlimited", longPlan, now, 6), { kind: "upgrade", chargeMinor: 20000 - 1275, creditMinor: 1275 });
  assert.equal(builder.planQuote("unlimited", null, now, 6).chargeMinor, 20000);
  assert.equal(builder.planQuote("starter", { ...halfway, plan_code: "business", price_minor: 3000 }, now).kind, "downgrade");
  assert.equal(builder.planQuote("free", null, now), null);
  const expired = { ...halfway, ends_at: new Date(now - 1000).toISOString() };
  assert.equal(builder.planQuote("pro", expired, now).kind, "buy");
}
assert.equal(builder.FREE_CREDITS, 25);
assert.equal(builder.WEBSITE_GENERATION_COST, 20);
assert.equal(builder.SECTION_REWRITE_COST, 3);
assert.deepEqual(builder.allocateCredits(25, 0, 20), { freeUsed: 20, paidUsed: 0, source: "free" });
assert.deepEqual(builder.allocateCredits(0, 200, 20), { freeUsed: 0, paidUsed: 20, source: "paid" });
assert.deepEqual(builder.allocateCredits(10, 15, 20), { freeUsed: 10, paidUsed: 10, source: "mixed" });
assert.deepEqual(builder.allocateCredits(2, 1, 3), { freeUsed: 2, paidUsed: 1, source: "mixed" });
assert.equal(builder.allocateCredits(10, 9, 20), null);
assert.throws(() => builder.allocateCredits(-1, 5, 3));
assert.throws(() => builder.allocateCredits(5, 5, 0));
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
const duplicateIds = builder.normalizeSite({
  pages: [
    { title: "Home", sections: [{ id: "hero", type: "hero" }] },
    { title: "About", sections: [{ id: "hero", type: "hero" }] }
  ]
});
assert.notEqual(duplicateIds.pages[0].sections[0].id, duplicateIds.pages[1].sections[0].id);
assert.throws(() => builder.normalizeSite({ pages: [] }));
assert.throws(() => builder.normalizeSite({ pages: [{ title: "1" }, { title: "2" }] }, { maxPages: 1 }));
assert.equal(builder.safeImageUrl("https://images.unsplash.com/photo-123?auto=format"), "https://images.unsplash.com/photo-123?auto=format");
assert.equal(builder.safeImageUrl("https://evil.example/photo.jpg"), "");
assert.equal(builder.safeImageUrl("javascript:alert(1)"), "");
const curated = builder.stockImagesForBrief("Premium furniture and interior design");
assert.ok(curated.length >= 3);
assert.ok(curated.every(item => item.url.startsWith("https://images.unsplash.com/") && item.alt));
const visualSite = builder.normalizeSite({
  siteName: "Visual Studio", tagline: "A considered creative studio",
  brand: { primary: "#123456", accent: "#abcdef", fontFamily: "Playfair Display" },
  pages: [{ title: "Home", sections: [{
    id: "hero", type: "hero", layout: "split", background: "dark",
    imageUrl: "https://images.unsplash.com/photo-123?auto=format", imageAlt: "Studio interior",
    secondaryButtonLabel: "Our work", secondaryButtonUrl: "#work",
    items: [{ title: "Design", body: "Beautiful design", imageUrl: "https://images.unsplash.com/photo-456", label: "Featured" }]
  }, { id: "process", type: "process", layout: "steps", items: [{ title: "Discover", body: "Understand the brief." }] }] }]
});
assert.equal(visualSite.brand.fontFamily, "Playfair Display");
assert.equal(visualSite.pages[0].sections[0].layout, "split");
assert.equal(visualSite.pages[0].sections[0].background, "dark");
assert.equal(visualSite.pages[0].sections[0].imageUrl, "https://images.unsplash.com/photo-123?auto=format");
assert.equal(visualSite.pages[0].sections[0].items[0].imageUrl, "https://images.unsplash.com/photo-456");
assert.equal(visualSite.pages[0].sections[1].type, "process");
console.log("Website Builder pricing, visual schema, image safety and credit tests passed.");
