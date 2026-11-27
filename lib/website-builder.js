"use strict";

const PLANS = Object.freeze({
  free: Object.freeze({
    code: "free", name: "Free", priceMinor: 0, periodDays: 0, monthlyCredits: 25,
    maxWebsites: 1, maxPages: 4, customDomain: false, removeBranding: false,
    features: ["1 website project", "4 pages per website", "25 one-time AI credits", "Visual section editor", "Save drafts and publish with a VerifyFlow link"]
  }),
  starter: Object.freeze({
    code: "starter", name: "Starter", priceMinor: 500, periodDays: 30, monthlyCredits: 200,
    maxWebsites: 1, maxPages: 5, customDomain: false, removeBranding: false,
    features: ["1 website project", "Up to 5 pages", "200 AI credits every 30 days", "Visual section editor", "30 days of premium plan access", "Publish and update your website"]
  }),
  pro: Object.freeze({
    code: "pro", name: "Pro", priceMinor: 1500, periodDays: 30, monthlyCredits: 800,
    maxWebsites: 5, maxPages: 25, customDomain: false, removeBranding: false,
    features: ["Up to 5 website projects", "Up to 25 pages per website", "800 AI credits every 30 days", "Everything in Starter", "More room for multiple brands", "30 days of premium plan access"]
  }),
  business: Object.freeze({
    code: "business", name: "Business", priceMinor: 3000, periodDays: 30, monthlyCredits: 2500,
    maxWebsites: 20, maxPages: 100, customDomain: false, removeBranding: true,
    features: ["Up to 20 website projects", "Up to 100 pages per website", "2,500 AI credits every 30 days", "Remove VerifyFlow footer branding while active", "Full visual editor and automatic AI website generation", "Manage websites for multiple brands", "30 days of premium plan access"]
  })
});

const FREE_CREDITS = 25;
const WEBSITE_GENERATION_COST = 20;
const SECTION_REWRITE_COST = 3;
const SECTION_TYPES = new Set(["hero", "features", "services", "about", "testimonial", "contact", "cta", "faq", "gallery"]);

function slugify(value) {
  const normalized = String(value || "website").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  return normalized.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || "website";
}
function cleanText(value, max = 500) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\s+/g, " ").trim().slice(0, max);
}
function safeUrl(value) {
  const text = cleanText(value, 500);
  if (!text) return "";
  if (/^(https:\/\/|mailto:|tel:|#|\/)/i.test(text) && !text.startsWith("//")) return text;
  return "";
}
function normalizeSection(input, index) {
  const item = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const type = SECTION_TYPES.has(String(item.type || "").toLowerCase()) ? String(item.type).toLowerCase() : "features";
  const items = Array.isArray(item.items) ? item.items.slice(0, 8).map(entry => ({
    title: cleanText(entry && entry.title, 90),
    body: cleanText(entry && entry.body, 320)
  })).filter(entry => entry.title || entry.body) : [];
  return {
    id: cleanText(item.id, 64).replace(/[^a-zA-Z0-9_-]/g, "") || "section-" + (index + 1),
    type,
    eyebrow: cleanText(item.eyebrow, 90),
    heading: cleanText(item.heading || item.title, 120),
    body: cleanText(item.body || item.text, 700),
    buttonLabel: cleanText(item.buttonLabel, 48),
    buttonUrl: safeUrl(item.buttonUrl),
    items
  };
}
function normalizeSite(value, options = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The website draft is not valid.");
  const maxPages = Math.max(1, Math.min(100, Number(options.maxPages) || 4));
  const rawPages = Array.isArray(value.pages) ? value.pages : [];
  if (!rawPages.length) throw new Error("Add at least one page before saving.");
  if (rawPages.length > maxPages) throw new Error("Your current plan allows up to " + maxPages + " pages per website.");
  const usedSectionIds = new Set();
  const pages = rawPages.map((page, pageIndex) => {
    const source = page && typeof page === "object" && !Array.isArray(page) ? page : {};
    const sections = Array.isArray(source.sections) ? source.sections.slice(0, 20).map((entry, sectionIndex) => {
      const normalized = normalizeSection(entry, sectionIndex);
      let id = normalized.id, suffix = 2;
      while (usedSectionIds.has(id)) {
        const ending = "-" + suffix++;
        id = normalized.id.slice(0, 64 - ending.length) + ending;
      }
      usedSectionIds.add(id);
      return { ...normalized, id };
    }) : [];
    return {
      slug: slugify(source.slug || (pageIndex === 0 ? "home" : "page-" + (pageIndex + 1))),
      title: cleanText(source.title || (pageIndex === 0 ? "Home" : "Page " + (pageIndex + 1)), 80),
      sections
    };
  });
  const brandInput = value.brand && typeof value.brand === "object" && !Array.isArray(value.brand) ? value.brand : {};
  const color = (candidate, fallback) => /^#[0-9a-f]{6}$/i.test(String(candidate || "")) ? String(candidate) : fallback;
  return {
    siteName: cleanText(value.siteName || value.businessName || "My website", 100),
    tagline: cleanText(value.tagline, 180),
    brand: {
      primary: color(brandInput.primary, "#15243a"),
      accent: color(brandInput.accent, "#b8ec74"),
      background: color(brandInput.background, "#ffffff"),
      text: color(brandInput.text, "#172238")
    },
    pages
  };
}
function allocateCredits(freeRemainingValue, paidRemainingValue, costValue) {
  const freeRemaining = Number(freeRemainingValue);
  const paidRemaining = Number(paidRemainingValue);
  const cost = Number(costValue);
  if (![freeRemaining, paidRemaining, cost].every(Number.isSafeInteger) ||
      freeRemaining < 0 || paidRemaining < 0 || cost < 1) {
    throw new TypeError("Credit balances and costs must be non-negative safe integers.");
  }
  if (freeRemaining + paidRemaining < cost) return null;
  const freeUsed = Math.min(freeRemaining, cost);
  const paidUsed = cost - freeUsed;
  return {
    freeUsed,
    paidUsed,
    source: freeUsed > 0 && paidUsed > 0 ? "mixed" : freeUsed > 0 ? "free" : "paid"
  };
}

function publicPlan(plan) {
  return {
    code: plan.code, name: plan.name, priceMinor: plan.priceMinor, periodDays: plan.periodDays,
    monthlyCredits: plan.monthlyCredits, maxWebsites: plan.maxWebsites, maxPages: plan.maxPages,
    customDomain: plan.customDomain, removeBranding: plan.removeBranding,
    features: [...plan.features]
  };
}

module.exports = {
  PLANS, FREE_CREDITS, WEBSITE_GENERATION_COST, SECTION_REWRITE_COST,
  slugify, cleanText, safeUrl, normalizeSite, allocateCredits, publicPlan
};
