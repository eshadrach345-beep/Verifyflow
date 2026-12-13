"use strict";
// Tells IndexNow search engines (Bing, Yandex, Seznam, Naver...) which pages are new, changed or removed, so they
// recrawl them within hours instead of weeks. Google does not use IndexNow; it reads sitemap.xml and its <lastmod> dates.
// The key is public by design: search engines check that https://www.verifyflow.live/<key>.txt contains it.
//   node scripts/indexnow.js                         submit every URL in sitemap.xml
//   node scripts/indexnow.js --since <git sha>       submit only pages whose <lastmod> changed, or that were added or
//                                                    removed, since that commit (used by the SEO autopilot workflow)
//   node scripts/indexnow.js ... --wait-live         first wait (up to 10 minutes) until the live sitemap shows those dates,
//                                                    so search engines fetch the new version of each page
//   node scripts/indexnow.js ... --dry-run           print what would be sent
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { parseSitemap, INDEXNOW_KEY } = require("../lib/indexnow");
const ROOT = path.resolve(__dirname, "..");
const HOST = "www.verifyflow.live";
const SITE = "https://" + HOST;
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
// Same key as the daily cron (lib/indexnow.js); its file must sit at the site root.
const key = INDEXNOW_KEY;
const keyFile = key + ".txt";
if (fs.readFileSync(path.join(ROOT, keyFile), "utf8").trim() !== key) throw new Error("IndexNow key file must hold its key");

const toMap = (xml) => Object.fromEntries(parseSitemap(xml).filter((e) => e.loc.startsWith(SITE + "/")).map((e) => [e.loc, e.lastmod]));
const now = toMap(fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"));

/** Pages added, removed or with a new lastmod between two sitemaps. */
function diff(before, after) {
  return [...Object.keys(after).filter((u) => before[u] !== after[u]), ...Object.keys(before).filter((u) => !(u in after))];
}

function pick() {
  const since = arg("--since");
  if (!since) return Object.keys(now);
  try {
    const old = execFileSync("git", ["show", `${since}:sitemap.xml`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return diff(toMap(old), now);
  } catch {
    // The earlier commit is not available (first push of a branch, or history too shallow): send today's changes.
    const today = new Date().toISOString().slice(0, 10);
    return Object.keys(now).filter((u) => now[u] === today);
  }
}

async function waitLive(urls) {
  const deadline = Date.now() + 10 * 60 * 1000;
  for (;;) {
    try {
      const res = await fetch(SITE + "/sitemap.xml", { headers: { "User-Agent": "VerifyFlow-IndexNow", "Cache-Control": "no-cache" } });
      if (res.ok) {
        const live = toMap(await res.text());
        if (urls.every((u) => live[u] === now[u])) return true;
      }
    } catch { /* try again */ }
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 20000));
  }
}

if (require.main === module) (async () => {
  const urls = pick().slice(0, 10000);
  if (!urls.length) { console.log("No new, changed or removed pages to send."); return; }
  const body = { host: HOST, key, keyLocation: `${SITE}/${keyFile}`, urlList: urls };
  if (process.argv.includes("--dry-run")) { console.log(JSON.stringify(body, null, 2)); return; }
  if (process.argv.includes("--wait-live") && !(await waitLive(urls))) console.log("The live sitemap did not show the new dates within 10 minutes; sending anyway.");
  const res = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body) });
  const text = await res.text();
  console.log(`IndexNow answered ${res.status} for ${urls.length} URL(s): ${urls.join(", ")} ${text ? "- " + text.slice(0, 200) : ""}`);
  // 200 = accepted, 202 = accepted (key check pending). Anything else is reported but does not fail the workflow.
})();

module.exports = { diff };
