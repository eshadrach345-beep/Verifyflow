"use strict";
// Builds the search landing pages and guides from seo/content.js, using the header, footer and styles of
// otp-verification.html so every page looks like the rest of the site.
//   node scripts/build-seo-pages.js          write the pages, sitemap entries and hub links
//   node scripts/build-seo-pages.js --check  fail if any generated file is out of date (used by npm run check)
const fs = require("node:fs");
const path = require("node:path");
const { pages, guides } = require("../seo/content.js");
const { refreshSitemap, readBook } = require("../lib/seo-lastmod");

const ROOT = path.resolve(__dirname, "..");
const SITE = "https://www.verifyflow.live";
const LASTMOD = "2026-12-03";
const checkOnly = process.argv.includes("--check");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ld = (obj) => JSON.stringify(obj).replace(/</g, "\\u003c");

// ---- shell taken from the existing OTP landing page
const base = read("otp-verification.html");
const headLines = base.slice(base.indexOf("<head>") + 6, base.indexOf("</head>")).split("\n");
const keepHead = headLines.filter((l) => /^<script src="\/vf-(analytics|xmas-loader)|^<meta charset|^<link rel="(icon|apple-touch-icon|manifest)"|^<meta name="viewport"|^<meta name="theme-color"|^<link rel="stylesheet"/.test(l.trim()));
const bodyOpen = base.slice(base.indexOf("<body"), base.indexOf('<main class="vf-landing">'));
const bodyClose = base.slice(base.indexOf("</main>") + "</main>".length);
const svgs = base.match(/<span class="vf-step-icon">(<svg[\s\S]*?<\/svg>)<\/span>/g).map((m) => m.replace(/^<span class="vf-step-icon">|<\/span>$/g, ""));
const tileIcon = (base.match(/<span class="vf-tile-icon">(<svg[\s\S]*?<\/svg>)<\/span>/) || [])[1] || "";

function head({ title, description, url, ogType = "website", graph }) {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    ...keepHead.filter((l) => !l.includes('rel="stylesheet"')),
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    '<meta name="robots" content="index,follow,max-image-preview:large">',
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="${ogType}"><meta property="og:site_name" content="VerifyFlow"><meta property="og:locale" content="en_US">`,
    `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${SITE}/assets/og-image.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="VerifyFlow: OTP numbers, social boosters and digital services in one wallet">`,
    `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${SITE}/assets/og-image.jpg">`,
    ...keepHead.filter((l) => l.includes('rel="stylesheet"')),
    `<script type="application/ld+json">${ld({ "@context": "https://schema.org", "@graph": graph })}</script>`,
    "</head>",
  ].join("\n");
}

const crumbsHtml = (trail) =>
  '<nav class="vf-crumbs" aria-label="Breadcrumb">' +
  trail.map((c, i) => (i < trail.length - 1 ? `<a href="${c.href}">${esc(c.name)}</a><span aria-hidden="true">/</span>` : `<span>${esc(c.name)}</span>`)).join("") +
  "</nav>";
const crumbsLd = (trail, url) => ({
  "@type": "BreadcrumbList",
  itemListElement: trail.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: i < trail.length - 1 ? SITE + (c.href === "/" ? "/" : c.href) : url })),
});
const faqHtml = (faqs) =>
  '<section class="vf-section vf-lfaqs" aria-labelledby="faq-title"><div class="vf-section-head"><span class="vf-kicker">QUESTIONS</span><h2 id="faq-title">Frequently asked questions</h2></div><div class="vf-lfaq-list">' +
  faqs.map((f) => `<details class="vf-lfaq"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("") +
  "</div></section>";
const faqLd = (faqs) => ({ "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
const relatedHtml = (title, links) =>
  `<section class="vf-section vf-lrelated" aria-labelledby="rel-title"><div class="vf-section-head"><h2 id="rel-title">${esc(title)}</h2></div><div class="vf-lrel-grid">` +
  links.map((l) => `<a class="vf-lrel" href="${l.href}"><span class="vf-tile-icon">${tileIcon}</span><strong>${esc(l.name)}</strong><small>${esc(l.note)}</small></a>`).join("") +
  "</div></section>";
const payHtml = (heading, text, href, label) =>
  `<section class="vf-section vf-pay"><div class="vf-pay-card"><div class="vf-pay-copy"><span class="vf-kicker">GET STARTED</span><h2>${esc(heading)}</h2><p>${esc(text)}</p></div><div class="vf-pay-cta"><a class="vf-btn vf-btn-lime" href="${href}">${esc(label)} <span aria-hidden="true">→</span></a><a class="vf-btn vf-btn-ghost" href="/account">Create free account</a></div></div></section>`;
const prose = (id, h2, paras) =>
  `<section class="vf-section vf-lcontent" aria-labelledby="${id}"><div class="vf-lprose"><h2 id="${id}">${esc(h2)}</h2>${paras.map((p) => `<p>${esc(p)}</p>`).join("")}</div></section>`;

const pageName = (p) => p.name || (p.kind === "otp" ? (p.slug === "virtual-number-nigeria" ? "Virtual numbers in Nigeria" : p.app + " verification number") : p.platform + " growth services");
const pageNote = (p) => p.note || (p.kind === "otp" ? (p.slug === "virtual-number-nigeria" ? "Naira and crypto top-ups" : "Receive the " + p.app + " code") : "Followers, likes and views");

function renderPage(p) {
  const url = `${SITE}/${p.slug}`;
  const trail = [{ name: "Home", href: "/" }, p.parent, { name: pageName(p), href: "/" + p.slug }];
  const siblings = pages.filter((x) => x.kind === p.kind && x.slug !== p.slug).slice(0, 5);
  const cross = !p.search ? null : p.kind === "otp" ? pages.find((x) => x.kind === "smm" && x.search === p.search) : pages.find((x) => x.kind === "otp" && x.search === p.search);
  const related = [
    ...(cross ? [{ href: "/" + cross.slug, name: pageName(cross), note: pageNote(cross) }] : []),
    ...siblings.map((x) => ({ href: "/" + x.slug, name: pageName(x), note: pageNote(x) })),
    p.kind === "otp" ? { href: "/virtual-numbers", name: "Number rentals", note: "Keep a number for 3 to 30 days" } : { href: "/guides", name: "Guides", note: "How-tos and tips" },
  ].slice(0, 6);
  const graph = [
    {
      "@type": "Service",
      name: p.h1.join("").trim(),
      serviceType: p.kind === "otp" ? "SMS verification number" : "Social media marketing service",
      description: p.description,
      provider: { "@type": "Organization", name: "VerifyFlow", url: SITE + "/" },
      areaServed: "Worldwide",
      url,
    },
    faqLd(p.faqs),
    crumbsLd(trail, url),
  ];
  const [a, b, c] = p.h1;
  const main = [
    '<main class="vf-landing">',
    `<section class="vf-lhero">${crumbsHtml(trail)}<span class="vf-kicker">${esc(p.kicker)}</span><h1>${esc(a)}<span>${esc(b)}</span>${esc(c)}</h1><p class="vf-llead">${esc(p.lead)}</p><div class="vf-lcta"><a class="vf-btn vf-btn-lime" href="${p.marketplace}">${esc(p.cta)} <span aria-hidden="true">→</span></a><a class="vf-btn vf-btn-ghost" href="/account">Create free account</a></div><div class="vf-lchips" aria-label="Highlights">${p.chips.map((x) => `<span>${esc(x)}</span>`).join("")}</div></section>`,
    `<section class="vf-section vf-how" aria-labelledby="how-title"><div class="vf-section-head"><span class="vf-kicker">HOW IT WORKS</span><h2 id="how-title">${p.kind === "otp" ? "Three steps to your code" : "Three steps to your order"}</h2></div><ol class="vf-steps">` +
      p.steps.map(([h, t], i) => `<li class="vf-step"><span class="vf-step-num">${i + 1}</span><span class="vf-step-icon">${svgs[i % svgs.length]}</span><h3>${esc(h)}</h3><p>${esc(t)}</p></li>`).join("") +
      "</ol></section>",
    ...p.sections.map(([h2, paras], i) => prose("about-" + i, h2, paras)),
    p.tips ? `<section class="vf-section vf-lcontent" aria-labelledby="tips-title"><div class="vf-lprose"><h2 id="tips-title">Tips for a smooth verification</h2><ul>${p.tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div></section>` : "",
    p.caution ? prose("honest-title", "Before you buy", [p.caution]) : "",
    faqHtml(p.faqs),
    relatedHtml("Related on VerifyFlow", related),
    payHtml(p.kind === "otp" ? "Get your number now" : "Start your " + p.platform + " order", "Create a free account, fund your wallet once and order in seconds.", p.marketplace, p.cta),
    "</main>",
  ].join("\n");
  return head({ title: p.title, description: p.description, url, graph }) + "\n" + bodyOpen + main + bodyClose;
}

function renderGuide(g) {
  const url = `${SITE}/guides/${g.slug}`;
  const trail = [{ name: "Home", href: "/" }, { name: "Guides", href: "/guides" }, { name: g.h1, href: "/guides/" + g.slug }];
  const allLinks = [...pages.map((p) => ({ href: "/" + p.slug, name: pageName(p), note: pageNote(p) })), ...guides.map((x) => ({ href: "/guides/" + x.slug, name: x.h1, note: "Guide" }))];
  const known = {
    "/otp-verification": ["OTP verification numbers", "Codes for hundreds of apps"],
    "/virtual-numbers": ["Number rentals", "Keep a number for 3 to 30 days"],
    "/mobile-proxies": ["Mobile & residential proxies", "Rotating and static proxies"],
    "/faq": ["Help & FAQ", "Answers to common questions"],
    "/acceptable-use": ["Acceptable use policy", "What our services may be used for"],
  };
  const related = g.related.map((href) => allLinks.find((l) => l.href === href) || { href, name: (known[href] || [href])[0], note: (known[href] || [, "VerifyFlow"])[1] });
  const graph = [
    {
      "@type": "Article",
      headline: g.h1,
      description: g.description,
      mainEntityOfPage: url,
      datePublished: g.updated || LASTMOD,
      dateModified: g.updated || LASTMOD,
      image: SITE + "/assets/og-image.jpg",
      author: { "@type": "Organization", name: "VerifyFlow", url: SITE + "/" },
      publisher: { "@type": "Organization", name: "VerifyFlow", logo: { "@type": "ImageObject", url: SITE + "/assets/verifyflow-logo.svg" } },
    },
    crumbsLd(trail, url),
  ];
  const main = [
    '<main class="vf-landing">',
    `<section class="vf-lhero">${crumbsHtml(trail)}<span class="vf-kicker">GUIDE</span><h1>${esc(g.h1)}</h1><p class="vf-llead">${esc(g.summary)}</p></section>`,
    ...g.body.map(([h2, paras], i) => prose("part-" + i, h2, paras)),
    relatedHtml("Keep reading", related),
    payHtml("Ready when you are", "Create a free account and fund your wallet once to use every VerifyFlow service.", "/dashboard", "Open the marketplace"),
    "</main>",
  ].join("\n");
  return head({ title: g.title, description: g.description, url, ogType: "article", graph }) + "\n" + bodyOpen + main + bodyClose;
}

function renderGuidesHub() {
  const url = `${SITE}/guides`;
  const trail = [{ name: "Home", href: "/" }, { name: "Guides", href: "/guides" }];
  const title = "Guides: Verification Numbers, Social Boosters, Proxies & Payments — VerifyFlow";
  const description = "Plain-English guides to receiving SMS verification codes, choosing between one-time and rented numbers, fixing missing codes, funding your wallet and choosing proxies.";
  const graph = [
    { "@type": "CollectionPage", name: "VerifyFlow guides", description, url, hasPart: guides.map((g) => ({ "@type": "Article", headline: g.h1, url: `${SITE}/guides/${g.slug}` })) },
    crumbsLd(trail, url),
  ];
  const main = [
    '<main class="vf-landing">',
    `<section class="vf-lhero">${crumbsHtml(trail)}<span class="vf-kicker">GUIDES</span><h1>Guides and <span>how-tos</span></h1><p class="vf-llead">Short, practical answers to the questions people ask most about verification numbers, social boosters, proxies and paying with VerifyFlow.</p></section>`,
    `<section class="vf-section vf-lrelated" aria-labelledby="rel-title"><div class="vf-section-head"><h2 id="rel-title">All guides</h2></div><div class="vf-lrel-grid">` +
      guides.map((g) => `<a class="vf-lrel" href="/guides/${g.slug}"><span class="vf-tile-icon">${tileIcon}</span><strong>${esc(g.h1)}</strong><small>${esc(g.summary)}</small></a>`).join("") +
      "</div></section>",
    relatedHtml("Popular pages", pages.slice(0, 6).map((p) => ({ href: "/" + p.slug, name: pageName(p), note: pageNote(p) }))),
    "</main>",
  ].join("\n");
  return head({ title, description, url, graph }) + "\n" + bodyOpen + main + bodyClose;
}

// ---- hub links on the existing pages, sitemap entries, footer link
function hubBlock(kind) {
  const list = pages.filter((p) => p.kind === kind);
  const heading = kind === "otp" ? "Popular verification numbers" : "Grow on your favourite platform";
  return (
    "<!-- seo-links -->" +
    `<section class="vf-section vf-lrelated" aria-labelledby="popular-title"><div class="vf-section-head"><h2 id="popular-title">${heading}</h2></div><div class="vf-lrel-grid">` +
    list.map((p) => `<a class="vf-lrel" href="/${p.slug}"><span class="vf-tile-icon">${tileIcon}</span><strong>${esc(pageName(p))}</strong><small>${esc(pageNote(p))}</small></a>`).join("") +
    "</div></section><!-- /seo-links -->"
  );
}
function withHub(file, kind) {
  let s = read(file);
  const block = hubBlock(kind);
  if (s.includes("<!-- seo-links -->")) s = s.replace(/<!-- seo-links -->[\s\S]*?<!-- \/seo-links -->/, block);
  else s = s.replace('<section class="vf-section vf-lrelated"', block + "\n" + '<section class="vf-section vf-lrelated"');
  return s;
}
// Homepage: business services only (OTP numbers and social boosters are kept
// off the home page and live in the marketplace at /dashboard).
const HOME_BLOCK = "<!-- seo-links-home --><section class=\"vf-section vf-lrelated vf-popular\" aria-labelledby=\"vf-popular-title\"><div class=\"vf-section-head\"><span class=\"vf-kicker\">GET STARTED</span><h2 id=\"vf-popular-title\">Put your business online</h2><p>Everything you need for a professional presence. <a href=\"/guides\">See all guides</a></p></div><div class=\"vf-lrel-grid\"><a class=\"vf-lrel\" href=\"/domains\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Register a domain name</strong><small>Search .com, .ng, .net and more</small></a><a class=\"vf-lrel\" href=\"/website-builder\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Build a website with AI</strong><small>Stores, bookings and more</small></a><a class=\"vf-lrel\" href=\"/business-email\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Business email</strong><small>hello@yourbusiness.com</small></a><a class=\"vf-lrel\" href=\"/hosting\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Hosting &amp; servers</strong><small>Web hosting, SSL, VPS and RDP</small></a><a class=\"vf-lrel\" href=\"/mobile-proxies\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Mobile proxies</strong><small>Real mobile IPs</small></a><a class=\"vf-lrel\" href=\"/resellers\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Resellers</strong><small>Wholesale prices through our API</small></a><a class=\"vf-lrel\" href=\"/guides/refer-and-earn-cash\"><span class=\"vf-tile-icon\"><svg class=\"vf-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17\"/><path d=\"M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z\"/></svg></span><strong>Refer and earn 5% cash</strong><small>How the referral program works</small></a></div></section><!-- /seo-links-home -->";
function withHomeLinks() {
  const s = read("index.html");
  if (s.includes("<!-- seo-links-home -->")) return s.replace(/<!-- seo-links-home -->[\s\S]*?<!-- \/seo-links-home -->/, () => HOME_BLOCK);
  const anchor = '<section class="vf-section vf-pay" aria-labelledby="vf-pay-title">';
  if (!s.includes(anchor)) throw new Error("index.html: payments section not found for the home links");
  return s.replace(anchor, HOME_BLOCK + anchor);
}

function withSitemap() {
  let s = read("sitemap.xml");
  // Dates come from seo/lastmod.json (the day each page's HTML last changed); new pages start at LASTMOD
  // and scripts/sitemap-lastmod.js gives them their real date right after the pages are written.
  const book = readBook();
  const date = (url) => (book[url] && book[url].lastmod) || LASTMOD;
  const entries = [
    ...pages.map((p) => `  <url><loc>${SITE}/${p.slug}</loc><lastmod>${date(SITE + "/" + p.slug)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`),
    `  <url><loc>${SITE}/guides</loc><lastmod>${date(SITE + "/guides")}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
    ...guides.map((g) => `  <url><loc>${SITE}/guides/${g.slug}</loc><lastmod>${date(SITE + "/guides/" + g.slug)}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`),
  ].join("\n");
  const block = `  <!-- seo-pages -->\n${entries}\n  <!-- /seo-pages -->`;
  if (s.includes("<!-- seo-pages -->")) return s.replace(/  <!-- seo-pages -->[\s\S]*?<!-- \/seo-pages -->/, block);
  return s.replace("</urlset>", block + "\n</urlset>");
}

// llms.txt: a plain summary of VerifyFlow for AI assistants (ChatGPT, Claude, Perplexity, Copilot), rebuilt with the pages.
const MAIN_PAGES = ["", "dashboard", "domains", "website-builder", "business-email", "hosting", "otp-verification", "virtual-numbers",
  "social-media-boosters", "mobile-proxies", "resellers", "api-docs", "faq"];
function llmsTxt() {
  const unesc = (t) => String(t).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const meta = (file) => {
    const html = read(file);
    return { title: unesc((html.match(/<title>([^<]+)<\/title>/) || [])[1] || "").replace(/\s*[—|–-]\s*VerifyFlow$/, ""), desc: unesc((html.match(/<meta name="description" content="([^"]+)"/) || [])[1] || "") };
  };
  const home = meta("index.html");
  const line = (url, name, desc) => `- [${name}](${url}): ${desc}`;
  return [
    "# VerifyFlow", "",
    `> ${home.desc}`, "",
    "VerifyFlow (https://www.verifyflow.live) is an online store for digital services: domain names, business email, hosting and an AI website builder, plus OTP verification numbers, number rentals, social media boosters and mobile proxies, all paid from one VerifyFlow wallet.", "",
    "## Main pages", "",
    ...MAIN_PAGES.map((slug) => { const m = meta((slug || "index") + ".html"); return line(SITE + "/" + slug, m.title || "VerifyFlow", m.desc); }),
    "", "## Verification numbers and social media services", "",
    ...pages.map((p) => line(SITE + "/" + p.slug, p.h1.join("").trim(), p.description)),
    "", "## Guides", "",
    ...guides.map((g) => line(SITE + "/guides/" + g.slug, g.h1, g.description)),
    "", "## Optional", "",
    line(SITE + "/terms", "Terms of service", "the rules for using VerifyFlow"),
    line(SITE + "/privacy", "Privacy policy", "how VerifyFlow handles personal data"),
    line(SITE + "/sitemap.xml", "Sitemap", "every public page with the date it last changed"),
    "",
  ].join("\n");
}

function withGuidesFooterLink(s) {
  if (!s.includes('<li><a href="/guides">Guides</a></li>')) s = s.replace('<li><a href="/faq">FAQ</a></li>', '<li><a href="/faq">FAQ</a></li><li><a href="/guides">Guides</a></li>');
  if (!s.includes('<li><a href="/resellers">')) s = s.replace('<li><a href="/guides">Guides</a></li>', '<li><a href="/guides">Guides</a></li><li><a href="/resellers">Resellers</a></li>');
  return s;
}

// ---- write or check
const outputs = new Map();
for (const p of pages) outputs.set(p.slug + ".html", renderPage(p));
for (const g of guides) outputs.set("guides/" + g.slug + ".html", renderGuide(g));
outputs.set("guides.html", renderGuidesHub());
outputs.set("index.html", withHomeLinks());
outputs.set("sitemap.xml", withSitemap());
outputs.set("llms.txt", llmsTxt());
outputs.set("otp-verification.html", withGuidesFooterLink(withHub("otp-verification.html", "otp")));
outputs.set("social-media-boosters.html", withGuidesFooterLink(withHub("social-media-boosters.html", "smm")));
for (const f of fs.readdirSync(ROOT).filter((f) => f.endsWith(".html") && !outputs.has(f))) {
  const s = read(f);
  if (s.includes('<li><a href="/faq">FAQ</a></li>')) outputs.set(f, withGuidesFooterLink(s));
}
// generated pages carry the footer link too (their footer comes from the OTP page before it was updated)
for (const [f, s] of outputs) if (f.endsWith(".html")) outputs.set(f, withGuidesFooterLink(s));

let stale = [];
for (const [f, s] of outputs) {
  const full = path.join(ROOT, f);
  const current = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
  if (current === s) continue;
  if (checkOnly) stale.push(f);
  else {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, s);
  }
}
if (checkOnly && stale.length) {
  console.error("SEO pages are out of date; run node scripts/build-seo-pages.js. Stale: " + stale.join(", "));
  process.exit(1);
}
if (!checkOnly) {
  const dates = refreshSitemap();
  if (dates.changed.length) console.log(`Sitemap dates updated for ${dates.changed.length} changed page(s).`);
}
console.log(checkOnly ? "SEO pages are up to date." : `SEO pages written (${pages.length} landing pages, ${guides.length} guides).`);
