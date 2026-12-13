"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { parseSitemap, pickUrls, submitIndexNow, INDEXNOW_KEY } = require("../lib/indexnow");

const xml = fs.readFileSync(path.join(__dirname, "..", "sitemap.xml"), "utf8");
const entries = parseSitemap(xml);
assert.ok(entries.length > 20, "sitemap parsed");
assert.ok(fs.existsSync(path.join(__dirname, "..", INDEXNOW_KEY + ".txt")), "key file is served from the site root");
assert.strictEqual(fs.readFileSync(path.join(__dirname, "..", INDEXNOW_KEY + ".txt"), "utf8").trim(), INDEXNOW_KEY);
assert.strictEqual(pickUrls([{ loc: "a", lastmod: "2026-12-10" }, { loc: "b", lastmod: "2026-11-01" }], new Date("2026-12-11T03:00:00Z")).join(), "a");
assert.strictEqual(pickUrls([{ loc: "a", lastmod: "2026-12-01" }], new Date("2027-01-01T03:00:00Z")).length, 0, "no monthly resend of unchanged pages");
// The workflow sends only added, changed and removed pages
const { diff } = require("./indexnow.js");
assert.deepStrictEqual(diff({ x: "1", y: "1", z: "1" }, { x: "1", y: "2", w: "1" }).sort(), ["w", "y", "z"]);
// Every sitemap date matches the fingerprint book, which follows real page changes
const book = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "seo", "lastmod.json"), "utf8"));
for (const e of entries) assert.strictEqual((book[e.loc] || {}).lastmod, e.lastmod, "seo/lastmod.json matches the sitemap for " + e.loc);
const { applyLastmod } = require("../lib/seo-lastmod");
const xmlA = "<urlset><url><loc>https://www.verifyflow.live/a</loc><lastmod>2026-01-01</lastmod></url><url><loc>https://www.verifyflow.live/b</loc><lastmod>2026-01-01</lastmod></url></urlset>";
const first = applyLastmod(xmlA, {}, (f) => "<p>" + f + "</p>", "2026-12-13");
assert.deepStrictEqual(first.changed, [], "first fingerprint keeps the published dates");
assert.ok(first.xml.includes("<lastmod>2026-01-01</lastmod>"));
const second = applyLastmod(first.xml, first.book, (f) => f === "a.html" ? "<p>new</p>" : "<p>" + f + "</p>", "2026-12-14");
assert.deepStrictEqual(second.changed, ["https://www.verifyflow.live/a"], "only the edited page changes");
assert.ok(second.xml.includes("/a</loc><lastmod>2026-12-14</lastmod>") && second.xml.includes("/b</loc><lastmod>2026-01-01</lastmod>"));

(async () => {
  const calls = [];
  const fake = async (url, opts) => { calls.push([url, opts]); return url.endsWith("sitemap.xml") ? { ok: true, text: async () => xml } : { status: 202 }; };
  const latest = entries.map((e) => e.lastmod).sort().pop();
  const r = await submitIndexNow({ fetchImpl: fake, now: new Date(latest + "T03:00:00Z") });
  assert.strictEqual(r.status, 202);
  const body = JSON.parse(calls[1][1].body);
  assert.strictEqual(body.host, "www.verifyflow.live");
  assert.ok(body.urlList.every((u) => u.startsWith("https://www.verifyflow.live/")));
  console.log("IndexNow tests passed (" + body.urlList.length + " pages).");
})().catch((e) => { console.error(e); process.exit(1); });
