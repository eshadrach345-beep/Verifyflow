"use strict";
// Tells IndexNow search engines (Bing, Yandex, Seznam, Naver...) that the pages in sitemap.xml changed,
// so they recrawl them within hours instead of weeks. Google does not use IndexNow; it reads the sitemap.
// The key is public by design: search engines check that https://www.verifyflow.live/<key>.txt contains it.
//   node scripts/indexnow.js            submit every URL in sitemap.xml
//   node scripts/indexnow.js --dry-run  print what would be sent
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const HOST = "www.verifyflow.live";
const keyFile = fs.readdirSync(ROOT).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) throw new Error("IndexNow key file (<32 hex>.txt) missing from the site root");
const key = keyFile.slice(0, 32);
const urls = [...fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const body = { host: HOST, key, keyLocation: `https://${HOST}/${keyFile}`, urlList: urls };
if (process.argv.includes("--dry-run")) {
  console.log(JSON.stringify({ ...body, urlList: urls.length + " URLs" }, null, 2));
  process.exit(0);
}
(async () => {
  const res = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body) });
  const text = await res.text();
  console.log(`IndexNow answered ${res.status} for ${urls.length} URLs ${text ? "- " + text.slice(0, 200) : ""}`);
  // 200 = accepted, 202 = accepted (key check pending). Anything else is reported but does not fail the deploy.
})();
