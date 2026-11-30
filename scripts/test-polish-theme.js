"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const css = fs.readFileSync("polish.css", "utf8");
assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, "polish.css braces must balance");
assert.ok(css.includes("VerifyFlow polish layer") && css.includes("--vfp-lime:#c8f000"), "Brand polish layer must be present");
assert.ok(!fs.readFileSync("empla-storefront.css", "utf8").includes("@import"), "Stylesheets load in parallel, not through an @import chain");
for (const page of ["index.html", "dashboard.html", "account.html", "domains.html", "hosting.html", "business-email.html"]) {
  const head = fs.readFileSync(page, "utf8").split("</head>")[0];
  const links = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  assert.ok(links[links.length - 1].startsWith("/polish.css"), page + " must load the brand polish layer last");
  assert.ok(links[links.length - 2].startsWith("/storefront.css"), page + " must load the storefront sections before the polish layer");
  assert.ok(links[links.length - 3].startsWith("/empla-storefront.css"), page + " must load the brand stylesheet before the storefront sections");
}
assert.ok(fs.readFileSync("faq.html", "utf8").includes("/polish.css"), "FAQ help card must stay readable");
assert.ok(!fs.readFileSync("admin.html", "utf8").includes("empla-storefront.css"), "Admin keeps its own high-contrast theme");
console.log("Polish theme tests passed (brand layer last on storefront pages, parallel stylesheet loading, admin untouched).");
