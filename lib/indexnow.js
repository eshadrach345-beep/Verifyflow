"use strict";
// IndexNow: tells Bing (and Yandex, Seznam, Naver) about new or changed pages right away.
// The key is public by design: it is served at https://www.verifyflow.live/<key>.txt to prove the site is ours.

const SITE = "https://www.verifyflow.live";
const KEY = "cb56f824b01a320911b7a08504669418";

function parseSitemap(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (/<loc>([^<]+)<\/loc>/.exec(m[1]) || [])[1];
    const lastmod = (/<lastmod>([^<]+)<\/lastmod>/.exec(m[1]) || [])[1] || "";
    if (loc) out.push({ loc: loc.trim(), lastmod: lastmod.trim() });
  }
  return out;
}

/** Pages changed in the last `days` days (all pages on the 1st of the month). */
function pickUrls(entries, now = new Date(), days = 7) {
  if (now.getUTCDate() === 1) return entries.map((e) => e.loc);
  const since = now.getTime() - days * 86400000;
  return entries.filter((e) => e.lastmod && Date.parse(e.lastmod) >= since).map((e) => e.loc);
}

async function submitIndexNow({ fetchImpl = fetch, now = new Date() } = {}) {
  const res = await fetchImpl(SITE + "/sitemap.xml", { headers: { "User-Agent": "VerifyFlow-IndexNow" } });
  if (!res.ok) throw new Error("sitemap " + res.status);
  const urls = pickUrls(parseSitemap(await res.text()), now).filter((u) => u.startsWith(SITE + "/")).slice(0, 10000);
  if (!urls.length) return { submitted: 0 };
  const r = await fetchImpl("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: "www.verifyflow.live", key: KEY, keyLocation: SITE + "/" + KEY + ".txt", urlList: urls }),
  });
  return { submitted: urls.length, status: r.status };
}

module.exports = { submitIndexNow, parseSitemap, pickUrls, INDEXNOW_KEY: KEY };
