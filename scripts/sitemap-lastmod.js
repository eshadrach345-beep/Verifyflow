"use strict";
// Sets each sitemap <lastmod> to the day that page's HTML last changed (fingerprints in seo/lastmod.json).
//   node scripts/sitemap-lastmod.js          update sitemap.xml and seo/lastmod.json
//   node scripts/sitemap-lastmod.js --check  fail if they are out of date
// The SEO autopilot workflow runs this on every change to main, so nobody has to remember it.
const { refreshSitemap } = require("../lib/seo-lastmod");
const check = process.argv.includes("--check");
const r = refreshSitemap({ write: !check });
if (check && r.stale) {
  console.error("Sitemap dates are out of date; run node scripts/sitemap-lastmod.js (the SEO autopilot workflow does this on main).");
  process.exit(1);
}
console.log(r.changed.length ? `Sitemap dates updated for ${r.changed.length} changed page(s): ${r.changed.join(", ")}` : "Sitemap dates are up to date.");
