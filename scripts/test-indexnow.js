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
assert.strictEqual(pickUrls(entries, new Date("2027-01-01T03:00:00Z")).length, entries.length, "all pages on the 1st");
assert.strictEqual(pickUrls([{ loc: "a", lastmod: "2026-12-10" }, { loc: "b", lastmod: "2026-11-01" }], new Date("2026-12-11T03:00:00Z")).join(), "a");

(async () => {
  const calls = [];
  const fake = async (url, opts) => { calls.push([url, opts]); return url.endsWith("sitemap.xml") ? { ok: true, text: async () => xml } : { status: 202 }; };
  const r = await submitIndexNow({ fetchImpl: fake, now: new Date("2027-01-01T03:00:00Z") });
  assert.strictEqual(r.status, 202);
  const body = JSON.parse(calls[1][1].body);
  assert.strictEqual(body.host, "www.verifyflow.live");
  assert.ok(body.urlList.every((u) => u.startsWith("https://www.verifyflow.live/")));
  console.log("IndexNow tests passed (" + body.urlList.length + " pages).");
})().catch((e) => { console.error(e); process.exit(1); });
