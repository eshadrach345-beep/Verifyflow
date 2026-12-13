"use strict";
// Storefront layout: announcement bar, domain search hero with live extension
// prices, service tiles with live "from" prices, why/how/payment sections and
// the full footer on every storefront page.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = file => fs.readFileSync(file, "utf8");
const pages = ["index.html", "dashboard.html", "domains.html", "hosting.html", "business-email.html", "faq.html", "account.html"];
for (const page of pages) {
  const html = read(page);
  assert.equal((html.match(/class="vf-announce"/g) || []).length, 1, page + ": one announcement bar");
  assert.equal((html.match(/<footer class="vf-mega-footer">/g) || []).length, 1, page + ": one full footer");
  assert.ok(!html.includes('<footer class="site-footer">'), page + ": the old footer is replaced");
  const storefront = html.indexOf('href="/storefront.css'), polish = html.indexOf('href="/polish.css');
  assert.ok(storefront > 0 && polish > storefront, page + ": storefront styles load before the final polish layer");
  assert.ok(html.includes('<script src="/vf-storefront.js?v=2" defer></script>'), page + ": storefront script is deferred");
  for (const href of ["/privacy", "/terms", "/acceptable-use", "/faq"]) assert.ok(html.includes('href="' + href + '"'), page + " footer links " + href);
}
const index = read("index.html");
for (const marker of ['class="vf-domain-feature vf-dhb"', 'action="/domains"', 'name="domain"', 'class="vf-section vf-services"', 'class="vf-section vf-why"', 'class="vf-section vf-how"', 'class="vf-section vf-pay"'])
  assert.ok(index.includes(marker), "home page includes " + marker);
assert.equal((index.match(/class="vf-tile"/g) || []).length, 5, "five business service tiles");
for (const tile of ["domains", "builder", "email", "hosting", "proxies"]) assert.ok(index.includes('data-tile="' + tile + '"'), "home page has the " + tile + " tile");
// OTP numbers and social boosters live in the marketplace (/dashboard), not on the home page.
for (const category of ["sms", "rentals", "dedicated", "marketing"]) assert.ok(!index.includes('data-nav-category="' + category + '"') && !index.includes('data-catalog-tab="' + category + '"'), "home page does not promote " + category);
assert.ok(index.includes('const categoryKeys=["proxies","rdp"];'), "home catalogue shows proxies and servers only");
assert.ok(index.includes('document.dispatchEvent(new CustomEvent("vf:catalogue",{detail:catalogue}))'), "tiles follow the catalogue the page already loads");
assert.ok(!/<img[^>]+src="https?:/i.test(index.split("<script")[0]), "no third-party images in the page markup");

const script = read("vf-storefront.js");
assert.match(script, /fetch\("\/api\/domains\/catalog"/, "extension prices come from the live registrar catalogue");
assert.match(script, /item\.registrationSupported/, "only supported extensions show a price");
assert.doesNotMatch(script, /\$\d+\.\d\d/, "no hard-coded prices");
assert.match(read("domains.js"), /params\.get\("domain"\)/, "the domain page runs searches started from the home page");
const vercel = JSON.parse(read("vercel.json"));
for (const file of ["/storefront.css", "/vf-storefront.js"]) assert.ok(vercel.headers.some(rule => rule.source === file), file + " has cache headers");
for (const page of ["domains.html", "hosting.html", "business-email.html"]) {
  const html = read(page);
  assert.equal((html.match(/<header class="vf-mini-header">/g) || []).length, 1, page + ": brand header");
  assert.ok(html.includes('href="/' + page.replace(/\.html$/, "") + '" aria-current="page"'), page + ": current page marked in the header");
}
for (const page of ["terms.html", "privacy.html", "acceptable-use.html", "payment-return.html", "verify-email.html", "reset-password.html", "forgot-password.html"])
  assert.ok(read(page).includes('<link rel="stylesheet" href="/brand-pages.css?v=2">'), page + ": brand layer");
for (const page of ["terms.html", "privacy.html", "acceptable-use.html"]) assert.ok(read(page).includes('<footer class="vf-mega-footer">'), page + ": full footer");
assert.match(read("payment-return.html"), /setState\(state==="paid"\?"paid"/, "payment result shows a paid / attention state");
console.log("Storefront section tests passed (announcement, domain search hero, live-price service tiles, why/how/payments, full footer on every page).");
