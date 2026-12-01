"use strict";

// Pricing is set so every AI build stays comfortably profitable even after
// AI price rises: a full build (20 credits) earns $0.60-$1.00 while its AI cost
// is typically $0.10-$0.35. Free sites carry "Website built with VerifyFlow".
const PLANS = Object.freeze({
  free: Object.freeze({
    code: "free", name: "Free", priceMinor: 0, periodDays: 0, monthlyCredits: 25,
    maxWebsites: 1, maxPages: 4, customDomain: false, removeBranding: false,
    features: ["1 website", "Up to 4 pages", "25 one-time AI credits (one full website)", "Visual editor and publishing", "Free VerifyFlow web address"]
  }),
  starter: Object.freeze({
    code: "starter", name: "Starter", priceMinor: 500, periodDays: 30, monthlyCredits: 100,
    maxWebsites: 1, maxPages: 6, customDomain: true, removeBranding: false,
    features: ["1 website", "Up to 6 pages", "100 AI credits (5 full builds)", "Connect a domain bought on VerifyFlow", "30 days of access"]
  }),
  pro: Object.freeze({
    code: "pro", name: "Pro", priceMinor: 1500, periodDays: 30, monthlyCredits: 400,
    maxWebsites: 5, maxPages: 25, customDomain: true, removeBranding: true,
    features: ["Up to 5 websites", "Up to 25 pages each", "400 AI credits (20 full builds)", "Connect VerifyFlow domains", "Remove the VerifyFlow footer", "30 days of access"]
  }),
  business: Object.freeze({
    code: "business", name: "Business", priceMinor: 3000, periodDays: 30, monthlyCredits: 1000,
    maxWebsites: 20, maxPages: 100, customDomain: true, removeBranding: true,
    features: ["Up to 20 websites — ideal for agencies", "Up to 100 pages each", "1,000 AI credits (50 full builds)", "Connect VerifyFlow domains", "Remove the VerifyFlow footer", "30 days of access"]
  })
});
const PLAN_ORDER = ["free", "starter", "pro", "business"];

// One-time credit top-ups for people who run out before their plan renews.
// Credits last 90 days (or until the plan ends, whichever is later).
const CREDIT_PACKS = Object.freeze({
  small: Object.freeze({ code: "small", name: "60 credits", credits: 60, priceMinor: 300, note: "3 full builds" }),
  medium: Object.freeze({ code: "medium", name: "200 credits", credits: 200, priceMinor: 800, note: "10 full builds · save 33%" }),
  large: Object.freeze({ code: "large", name: "500 credits", credits: 500, priceMinor: 1800, note: "25 full builds · save 40%" })
});
const CREDIT_PACK_DAYS = 90;

// What a paid plan costs today for someone on `active` (a subscription row or null).
// New plan: full price. Same plan: early renewal adds 30 days. Higher plan: upgrade
// now, with the unused days of the current plan taken off. Lower plan: wait.
function planQuote(planCode, active, now = Date.now()) {
  const plan = PLANS[planCode];
  if (!plan || plan.code === "free") return null;
  const current = active && active.status === "active" && new Date(active.ends_at).getTime() > now ? PLANS[active.plan_code] : null;
  if (!current) return { kind: "buy", chargeMinor: plan.priceMinor };
  if (current.code === plan.code) return { kind: "renew", chargeMinor: plan.priceMinor };
  if (PLAN_ORDER.indexOf(plan.code) < PLAN_ORDER.indexOf(current.code)) return { kind: "downgrade", chargeMinor: null };
  const remainingMs = Math.max(0, new Date(active.ends_at).getTime() - now);
  // Every unused day counts, including days added by an early renewal.
  const creditMinor = Math.floor(current.priceMinor * remainingMs / (30 * 24 * 3600 * 1000));
  return { kind: "upgrade", chargeMinor: Math.max(100, plan.priceMinor - creditMinor), creditMinor };
}

const FREE_CREDITS = 25;
const WEBSITE_GENERATION_COST = 20;
const SECTION_REWRITE_COST = 3;
const SECTION_TYPES = new Set([
  "hero", "features", "services", "about", "process", "stats", "testimonial",
  "contact", "cta", "faq", "gallery", "team", "pricing", "logos", "portfolio",
  "products", "newsletter", "banner", "locations", "menu", "timeline"
]);
const LAYOUTS = new Set(["split", "center", "wide", "cards", "masonry", "steps", "list", "quote", "overlay"]);
const BACKGROUNDS = new Set(["plain", "soft", "dark", "primary", "accent"]);
const FONTS = new Set(["Inter", "Manrope", "DM Sans", "Poppins", "Playfair Display", "Space Grotesk", "Lora"]);
const ICONS = new Set(["star", "shield", "heart", "clock", "truck", "chat", "leaf", "bolt", "check", "phone", "map", "calendar",
  "users", "camera", "cart", "tool", "book", "sparkle", "home", "briefcase", "gift", "globe", "award", "coffee", "scissors", "music"]);
const SOCIALS = ["instagram", "facebook", "tiktok", "x", "linkedin", "youtube"];
const SOCIAL_HOSTS = {
  instagram: "instagram.com", facebook: "facebook.com", tiktok: "tiktok.com",
  x: "x.com", linkedin: "linkedin.com", youtube: "youtube.com"
};

function slugify(value) {
  const normalized = String(value || "website").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "");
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
function safeImageUrl(value) {
  const text = cleanText(value, 1000);
  if (!text) return "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname === "images.unsplash.com" && !url.username && !url.password ? url.toString() : "";
  } catch { return ""; }
}

const IMAGE_SETS = [
  {
    terms: ["restaurant", "food", "cafe", "café", "bakery", "catering", "dining", "bar", "coffee"],
    images: [
      ["photo-1517248135467-4c7edcad34c4", "Warm contemporary restaurant interior"],
      ["photo-1414235077428-338989a2e8c0", "Carefully presented dining experience"],
      ["photo-1555396273-367ea4eb4db5", "Modern restaurant dining room"],
      ["photo-1495474472287-4d71bcdd2085", "Fresh coffee in a cafe"]
    ]
  },
  {
    terms: ["salon", "beauty", "spa", "hair", "barber", "skincare", "nail"],
    images: [
      ["photo-1560066984-138dadb4c035", "Bright modern beauty studio"],
      ["photo-1521590832167-7bcbfaa6381f", "Refined salon interior"],
      ["photo-1562322140-8baeececf3df", "Professional hair styling"],
      ["photo-1600334129128-685c5582fd35", "Calm wellness treatment space"]
    ]
  },
  {
    terms: ["property", "real estate", "housing", "architecture", "interior", "furniture", "sofa", "home decor", "living room"],
    images: [
      ["photo-1600607687939-ce8a6c25118c", "Modern residential interior"],
      ["photo-1600566753086-00f18fb6b3ea", "Contemporary home living space"],
      ["photo-1600210492486-724fe5c67fb0", "Thoughtfully styled interior"],
      ["photo-1616486338812-3dadae4b4ace", "Warm modern home decor"]
    ]
  },
  {
    terms: ["fitness", "gym", "training", "yoga", "wellness", "sports", "personal trainer"],
    images: [
      ["photo-1534438327276-14e5300c3a48", "Modern fitness training space"],
      ["photo-1571019613454-1cb2f99b2d8b", "Personal training session"],
      ["photo-1517836357463-d25dfeac3438", "Strength and fitness training"],
      ["photo-1544367567-0f2fcb009e0b", "Calm yoga and wellness studio"]
    ]
  },
  {
    terms: ["technology", "software", "computer", "electronics", "digital", "agency", "consulting", "business", "startup"],
    images: [
      ["photo-1498050108023-c5249f4df085", "Modern technology workspace"],
      ["photo-1519389950473-47ba0277781c", "Creative team collaborating"],
      ["photo-1497366754035-f200968a6e72", "Bright professional office"],
      ["photo-1486406146926-c627a92ad1ab", "Contemporary business architecture"]
    ]
  },
  {
    terms: ["fashion", "clothing", "apparel", "boutique", "shoes", "jewelry", "retail", "store"],
    images: [
      ["photo-1441986300917-64674bd600d8", "Contemporary retail boutique"],
      ["photo-1483985988355-763728e1935b", "Fashion shopping and styling"],
      ["photo-1490481651871-ab68de25d43d", "Curated fashion collection"],
      ["photo-1529139574466-a303027c1d8b", "Editorial fashion portrait"]
    ]
  },
  {
    terms: ["education", "school", "course", "learning", "tutor", "training", "university"],
    images: [
      ["photo-1503676260728-1c00da094a0b", "Students learning together"],
      ["photo-1523050854058-8df90110c9f1", "Modern learning environment"],
      ["photo-1434030216411-0b793f4b4173", "Focused study and planning"],
      ["photo-1522202176988-66273c2fd55f", "Collaborative study session"]
    ]
  },
  {
    terms: ["photography", "photo", "videography", "film", "creative", "design", "art"],
    images: [
      ["photo-1516035069371-29a1b244cc32", "Professional photography equipment"],
      ["photo-1492691527719-9d1e07e534b4", "Creative photography session"],
      ["photo-1452587925148-ce544e77e70d", "Camera and creative workspace"],
      ["photo-1542038784456-1ea8e935640e", "Editorial photography setup"]
    ]
  },
  {
    terms: ["travel", "hotel", "tourism", "holiday", "resort", "hospitality"],
    images: [
      ["photo-1566073771259-6a8506099945", "Boutique hotel and resort"],
      ["photo-1516483638261-f4dbaf036963", "Beautiful travel destination"],
      ["photo-1530789253388-582c481c54b0", "Scenic travel experience"],
      ["photo-1571896349842-33c89424de2d", "Relaxing hospitality setting"]
    ]
  }
];
const GENERIC_IMAGES = [
  ["photo-1497366754035-f200968a6e72", "Bright contemporary workspace"],
  ["photo-1524758631624-e2822e304c36", "Thoughtfully designed studio"],
  ["photo-1497366811353-6870744d04b2", "Professional collaborative workspace"],
  ["photo-1497366216548-37526070297c", "Modern creative office"]
];
function stockImagesForBrief(value) {
  const brief = String(value || "").toLowerCase();
  const selected = IMAGE_SETS.find(set => set.terms.some(term => brief.includes(term)));
  const images = (selected ? selected.images : GENERIC_IMAGES).map(item => ({
    url: "https://images.unsplash.com/" + item[0] + "?auto=format&fit=crop&w=1600&q=85",
    alt: item[1]
  }));
  return images;
}

function normalizeSection(input, index) {
  const item = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const requestedType = String(item.type || "").toLowerCase();
  const type = SECTION_TYPES.has(requestedType) ? requestedType : "features";
  const requestedLayout = String(item.layout || "").toLowerCase();
  const requestedBackground = String(item.background || "").toLowerCase();
  const items = Array.isArray(item.items) ? item.items.slice(0, 8).map(entry => ({
    title: cleanText(entry && entry.title, 100),
    body: cleanText(entry && entry.body, 420),
    imageUrl: safeImageUrl(entry && entry.imageUrl),
    imageAlt: cleanText(entry && entry.imageAlt, 160),
    label: cleanText(entry && entry.label, 60),
    meta: cleanText(entry && entry.meta, 100),
    value: cleanText(entry && entry.value, 32),
    icon: ICONS.has(String(entry && entry.icon || "").toLowerCase()) ? String(entry.icon).toLowerCase() : "",
    href: safeUrl(entry && entry.href)
  })).filter(entry => entry.title || entry.body || entry.imageUrl) : [];
  return {
    id: cleanText(item.id, 64).replace(/[^a-zA-Z0-9_-]/g, "") || "section-" + (index + 1),
    type,
    layout: LAYOUTS.has(requestedLayout) ? requestedLayout : "",
    background: BACKGROUNDS.has(requestedBackground) ? requestedBackground : "",
    eyebrow: cleanText(item.eyebrow, 90),
    heading: cleanText(item.heading || item.title, 160),
    body: cleanText(item.body || item.text, 1100),
    buttonLabel: cleanText(item.buttonLabel, 60),
    buttonUrl: safeUrl(item.buttonUrl),
    secondaryButtonLabel: cleanText(item.secondaryButtonLabel, 60),
    secondaryButtonUrl: safeUrl(item.secondaryButtonUrl),
    imageUrl: safeImageUrl(item.imageUrl),
    imageAlt: cleanText(item.imageAlt, 180),
    quote: cleanText(item.quote, 1000),
    author: cleanText(item.author, 100),
    items
  };
}

// Contact facts the owner typed in. They are shown exactly as given and are
// the only contact details a generated website may use.
function phoneText(value) {
  const text = cleanText(value, 40);
  return /^[+()0-9 .-]{6,40}$/.test(text) && (text.match(/\d/g) || []).length >= 6 ? text : "";
}
function socialUrl(network, value) {
  const text = cleanText(value, 200);
  if (!text) return "";
  const host = SOCIAL_HOSTS[network];
  if (/^@?[A-Za-z0-9._-]{2,60}$/.test(text)) {
    const handle = text.replace(/^@/, "");
    return "https://" + (network === "tiktok" ? host + "/@" + handle : network === "linkedin" ? host + "/company/" + handle : host + "/" + handle);
  }
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text);
    const hostname = url.hostname.replace(/^www\./, "");
    const allowed = hostname === host || hostname.endsWith("." + host) || (network === "x" && (hostname === "twitter.com"));
    if (!allowed || url.username || url.password) return "";
    url.protocol = "https:";
    return url.toString();
  } catch { return ""; }
}
function normalizeContact(value) {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const email = cleanText(input.email, 120);
  const contact = {
    phone: phoneText(input.phone),
    whatsapp: phoneText(input.whatsapp),
    email: /^[^\s@<>"]{1,64}@[^\s@<>"]{1,100}\.[a-z]{2,24}$/i.test(email) ? email : "",
    address: cleanText(input.address, 200),
    hours: cleanText(input.hours, 160)
  };
  for (const network of SOCIALS) contact[network] = socialUrl(network, input[network]);
  return contact;
}
function hasContact(contact) {
  return Boolean(contact && Object.values(contact).some(Boolean));
}

// Places curated photos so the same picture is not repeated everywhere:
// hero, about, banner and image-led card sections get photos; each page
// starts at a different point of the set; a photo is used at most twice per page.
const IMAGE_SECTIONS = new Set(["hero", "about", "banner"]);
const IMAGE_CARD_SECTIONS = new Set(["gallery", "portfolio", "products", "team", "locations"]);
function assignImages(site, brief) {
  const images = stockImagesForBrief(brief);
  return {
    ...site,
    pages: (site.pages || []).map((page, pageIndex) => {
      let cursor = pageIndex;
      const usage = new Map();
      const next = () => {
        for (let tries = 0; tries < images.length; tries++) {
          const chosen = images[(cursor++) % images.length];
          if ((usage.get(chosen.url) || 0) < 2) { usage.set(chosen.url, (usage.get(chosen.url) || 0) + 1); return chosen; }
        }
        return null;
      };
      return {
        ...page,
        sections: (page.sections || []).map(section => {
          const copy = { ...section };
          if (IMAGE_SECTIONS.has(copy.type) && !copy.imageUrl) {
            const chosen = next();
            if (chosen) { copy.imageUrl = chosen.url; copy.imageAlt = copy.imageAlt || chosen.alt; }
          }
          if (IMAGE_CARD_SECTIONS.has(copy.type) && Array.isArray(copy.items)) {
            copy.items = copy.items.map(item => {
              if (!item || item.imageUrl) return item;
              const chosen = next();
              return chosen ? { ...item, imageUrl: chosen.url, imageAlt: item.imageAlt || chosen.alt } : item;
            });
          }
          return copy;
        })
      };
    })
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
      description: cleanText(source.description, 240),
      sections
    };
  });
  const brandInput = value.brand && typeof value.brand === "object" && !Array.isArray(value.brand) ? value.brand : {};
  const color = (candidate, fallback) => /^#[0-9a-f]{6}$/i.test(String(candidate || "")) ? String(candidate) : fallback;
  const fontFamily = FONTS.has(String(brandInput.fontFamily || "")) ? String(brandInput.fontFamily) : "Inter";
  const seoInput = value.seo && typeof value.seo === "object" && !Array.isArray(value.seo) ? value.seo : {};
  return {
    siteName: cleanText(value.siteName || value.businessName || "My website", 100),
    tagline: cleanText(value.tagline, 220),
    brand: {
      primary: color(brandInput.primary, "#15243a"),
      accent: color(brandInput.accent, "#b8ec74"),
      background: color(brandInput.background, "#ffffff"),
      text: color(brandInput.text, "#172238"),
      fontFamily
    },
    seo: {
      title: cleanText(seoInput.title || value.siteName || value.businessName || "Website", 65),
      description: cleanText(seoInput.description || value.tagline, 180)
    },
    contact: normalizeContact(value.contact),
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
  SECTION_TYPES, ICONS, CREDIT_PACKS, CREDIT_PACK_DAYS, PLAN_ORDER, planQuote, slugify, cleanText, safeUrl, safeImageUrl, stockImagesForBrief,
  normalizeSite, normalizeContact, hasContact, assignImages, allocateCredits, publicPlan
};
