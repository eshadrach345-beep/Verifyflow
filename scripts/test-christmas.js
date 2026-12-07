"use strict";
// The Christmas theme is December-only (Lagos time) and is loaded on public VerifyFlow pages only.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..");

const sandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(root, "vf-xmas-loader.js"), "utf8"), { globalThis: sandbox, Date, Number, RegExp });
const active = sandbox.vfChristmasActive;
assert.equal(typeof active, "function");
const at = iso => active(new Date(iso));
assert.equal(at("2026-11-30T22:59:59Z"), false, "23:59 on 30 Nov in Lagos is not December yet");
assert.equal(at("2026-11-30T23:00:00Z"), true, "00:00 on 1 Dec in Lagos starts the theme");
assert.equal(at("2026-12-15T12:00:00Z"), true);
assert.equal(at("2026-12-31T22:59:59Z"), true, "23:59 on 31 Dec in Lagos is still December");
assert.equal(at("2026-12-31T23:00:00Z"), false, "midnight on New Year's Day in Lagos ends the theme");
assert.equal(at("2027-01-05T12:00:00Z"), false);
assert.equal(at("2027-06-01T12:00:00Z"), false);

const pages = [...fs.readdirSync(root).filter(f => f.endsWith(".html")), ...fs.readdirSync(path.join(root, "guides")).filter(f => f.endsWith(".html")).map(f => "guides/" + f)];
const excluded = new Set(["admin.html", "admin-login.html", "site.html", "invoice.html", "payment-return.html", "pay-transfer.html"]);
for (const page of pages) {
  const html = fs.readFileSync(path.join(root, page), "utf8");
  const has = html.includes('<script src="/vf-xmas-loader.js"></script>');
  if (excluded.has(page)) assert.equal(has, false, page + " must not load the Christmas theme");
  else assert.equal(has, true, page + " should load the Christmas theme loader");
}

const js = fs.readFileSync(path.join(root, "vf-christmas.js"), "utf8");
new Function(js); // parses
assert.ok(fs.existsSync(path.join(root, "vf-christmas.css")));
assert.ok(fs.existsSync(path.join(root, "assets/christmas/favicon-christmas.svg")));
assert.ok(!/% off|discount|free gift|giveaway/i.test(js), "the theme must not invent offers");
assert.ok(fs.readFileSync(path.join(root, "vf-delight.js"), "utf8").includes("if (window.__vfXmas) return;"), "the older festive ribbon steps aside in December");
console.log("Christmas theme tests passed (December only, public pages only).");
