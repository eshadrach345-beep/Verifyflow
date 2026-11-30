"use strict";
// Every local image, stylesheet and script referenced by a page must exist in the repository.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const missing = [];
for (const page of fs.readdirSync(root).filter(name => name.endsWith(".html"))) {
  const html = fs.readFileSync(path.join(root, page), "utf8");
  for (const match of html.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:svg|png|jpe?g|webp|gif|ico|css|js|pdf))(?:[?#][^"]*)?"/gi)) {
    if (!fs.existsSync(path.join(root, match[1]))) missing.push(page + " → " + match[1]);
  }
}
assert.deepEqual(missing, [], "Missing static assets:\n" + missing.join("\n"));
console.log("Static asset reference tests passed (every page asset exists).");
