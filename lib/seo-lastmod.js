"use strict";
// Keeps each sitemap <lastmod> equal to the day that page's HTML last changed.
// seo/lastmod.json holds a short fingerprint and date per address; a page whose fingerprint changes gets today's date.
// Search engines (Google above all) trust <lastmod> only when it is accurate, and IndexNow uses it to send just the changed pages.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SITE = "https://www.verifyflow.live";

/** The file that serves an address: / -> index.html, /guides/x -> guides/x.html, /x -> x.html. */
function fileFor(url) {
  const p = url.slice(SITE.length).replace(/^\/+|\/+$/g, "");
  return p ? p + ".html" : "index.html";
}
const fingerprint = (text) => crypto.createHash("sha256").update(String(text)).digest("hex").slice(0, 16);

/**
 * Returns { xml, book, changed } with every <lastmod> in the sitemap set from the fingerprint book.
 * read(file) returns a page's HTML (or null if missing); today is YYYY-MM-DD.
 */
function applyLastmod(xml, book, read, today) {
  const next = {};
  const changed = [];
  const out = String(xml).replace(/<url>([\s\S]*?)<\/url>/g, (block, inner) => {
    const loc = ((/<loc>([^<]+)<\/loc>/.exec(inner) || [])[1] || "").trim();
    if (!loc.startsWith(SITE + "/")) return block;
    const html = read(fileFor(loc));
    if (html == null) return block;
    const hash = fingerprint(html);
    const listed = ((/<lastmod>([^<]+)<\/lastmod>/.exec(inner) || [])[1] || "").trim();
    let rec = book[loc];
    if (!rec) rec = { hash, lastmod: listed || today };            // first fingerprint keeps the date already published
    else if (rec.hash !== hash) { rec = { hash, lastmod: today }; changed.push(loc); }
    next[loc] = rec;
    if (listed === rec.lastmod) return block;
    return listed ? block.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${rec.lastmod}</lastmod>`) : block.replace("</loc>", `</loc><lastmod>${rec.lastmod}</lastmod>`);
  });
  return { xml: out, book: next, changed };
}

const ROOT = path.resolve(__dirname, "..");
const BOOK = path.join(ROOT, "seo", "lastmod.json");
function readBook() { try { return JSON.parse(fs.readFileSync(BOOK, "utf8")); } catch { return {}; } }
function readPage(file) { try { return fs.readFileSync(path.join(ROOT, file), "utf8"); } catch { return null; } }
const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Updates sitemap.xml and seo/lastmod.json on disk. Returns the addresses whose content changed. */
function refreshSitemap({ today = todayUtc(), write = true } = {}) {
  const file = path.join(ROOT, "sitemap.xml");
  const xml = fs.readFileSync(file, "utf8");
  const book = readBook();
  const r = applyLastmod(xml, book, readPage, today);
  const sorted = Object.fromEntries(Object.keys(r.book).sort().map((k) => [k, r.book[k]]));
  const bookText = JSON.stringify(sorted, null, 1) + "\n";
  const stale = r.xml !== xml || bookText !== (fs.existsSync(BOOK) ? fs.readFileSync(BOOK, "utf8") : "");
  if (write && stale) { fs.writeFileSync(file, r.xml); fs.writeFileSync(BOOK, bookText); }
  return { changed: r.changed, stale };
}

module.exports = { applyLastmod, refreshSitemap, readBook, fileFor, fingerprint, SITE };
