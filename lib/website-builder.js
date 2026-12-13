"use strict";
const commerce = require("./site-commerce");

// The Website Builder is paid: a plan is needed to create, build with AI and
// publish. Every plan can be bought for 1, 3, 6, 12 or 24 months; longer terms
// cost less per month and include that many months of AI credits up front.
// Prices keep every AI build profitable: a full build (20 credits) earns at least
// $0.40 while its AI cost is typically $0.10-$0.35. Unlimited has a fair-use cap.
const TERMS = Object.freeze([
  Object.freeze({ months: 1, label: "1 month", discount: 0 }),
  Object.freeze({ months: 3, label: "3 months", discount: 0.10 }),
  Object.freeze({ months: 6, label: "6 months", discount: 0.15 }),
  Object.freeze({ months: 12, label: "1 year", discount: 0.20 }),
  Object.freeze({ months: 24, label: "2 years", discount: 0.30 })
]);
const DAYS_PER_MONTH = 30;
const UNLIMITED_CREDITS = 1000000;
// Fair use for Unlimited: full AI builds allowed per rolling 30 days.
const UNLIMITED_BUILDS_PER_30_DAYS = 100;
const PLANS = Object.freeze({
  free: Object.freeze({
    code: "free", name: "No plan", priceMinor: 0, periodDays: 0, monthlyCredits: 0, unlimited: false, canBuild: false,
    maxWebsites: 0, maxPages: 4, maxProducts: 10, maxMedia: 25, customDomain: false, removeBranding: false,
    features: ["Look around the builder and templates", "Choose a plan to build and publish"]
  }),
  starter: Object.freeze({
    code: "starter", name: "Starter", priceMinor: 500, periodDays: 30, monthlyCredits: 100, unlimited: false, canBuild: true,
    maxWebsites: 1, maxPages: 6, maxProducts: 100, maxMedia: 150, customDomain: true, removeBranding: false,
    features: ["1 website", "Up to 6 pages", "Online store with up to 100 products", "100 AI credits a month (5 full builds)", "Orders by cart, WhatsApp or Telegram", "Connect a domain bought on VerifyFlow"]
  }),
  pro: Object.freeze({
    code: "pro", name: "Pro", priceMinor: 1500, periodDays: 30, monthlyCredits: 400, unlimited: false, canBuild: true,
    maxWebsites: 5, maxPages: 25, maxProducts: 1000, maxMedia: 800, customDomain: true, removeBranding: true,
    features: ["Up to 5 websites", "Up to 25 pages each", "Online store with up to 1,000 products", "400 AI credits a month (20 full builds)", "Remove the VerifyFlow footer", "Connect VerifyFlow domains"]
  }),
  business: Object.freeze({
    code: "business", name: "Business", priceMinor: 3000, periodDays: 30, monthlyCredits: 1000, unlimited: false, canBuild: true,
    maxWebsites: 20, maxPages: 100, maxProducts: 1000, maxMedia: 3000, customDomain: true, removeBranding: true,
    features: ["Up to 20 websites — ideal for agencies", "Up to 100 pages each", "Stores with up to 1,000 products each", "1,000 AI credits a month (50 full builds)", "Remove the VerifyFlow footer", "Connect VerifyFlow domains"]
  }),
  unlimited: Object.freeze({
    code: "unlimited", name: "Unlimited", priceMinor: 4000, periodDays: 30, monthlyCredits: UNLIMITED_CREDITS, unlimited: true, canBuild: true,
    maxWebsites: 30, maxPages: 100, maxProducts: 1000, maxMedia: 5000, customDomain: true, removeBranding: true,
    termPrices: Object.freeze({ 1: 4000, 3: 11000, 6: 20000, 12: 36000, 24: 65000 }),
    features: ["Unlimited AI credits (fair use: " + UNLIMITED_BUILDS_PER_30_DAYS + " full builds per 30 days)", "Up to 30 websites", "Up to 100 pages each", "Stores with up to 1,000 products each", "Remove the VerifyFlow footer", "Connect VerifyFlow domains"]
  })
});
const PLAN_ORDER = ["free", "starter", "pro", "business", "unlimited"];

function termFor(months) { return TERMS.find(t => t.months === Number(months)) || null; }
// Price of a plan for a term, in cents (rounded to 50 cents).
function termPrice(plan, months) {
  const term = termFor(months);
  if (!plan || plan.code === "free" || !term) return null;
  if (plan.termPrices && plan.termPrices[term.months]) return plan.termPrices[term.months];
  return Math.round(plan.priceMinor * term.months * (1 - term.discount) / 50) * 50;
}
function termCredits(plan, months) { return plan.unlimited ? UNLIMITED_CREDITS : plan.monthlyCredits * Number(months); }
function planTerms(plan) {
  if (!plan || plan.code === "free") return [];
  return TERMS.map(t => ({ months: t.months, label: t.label, priceMinor: termPrice(plan, t.months), credits: termCredits(plan, t.months),
    perMonthMinor: Math.round(termPrice(plan, t.months) / t.months), savePercent: Math.round((1 - termPrice(plan, t.months) / (plan.priceMinor * t.months)) * 100) }));
}

// One-time credit top-ups for people who run out before their plan renews.
// Credits last 90 days (or until the plan ends, whichever is later).
const CREDIT_PACKS = Object.freeze({
  small: Object.freeze({ code: "small", name: "60 credits", credits: 60, priceMinor: 300, note: "3 full builds" }),
  medium: Object.freeze({ code: "medium", name: "200 credits", credits: 200, priceMinor: 800, note: "10 full builds · save 33%" }),
  large: Object.freeze({ code: "large", name: "500 credits", credits: 500, priceMinor: 1800, note: "25 full builds · save 40%" })
});
const CREDIT_PACK_DAYS = 90;

// What a plan and term cost today for someone on `active` (a subscription row or null).
// New plan: the term price. Same plan: renewal adds the term to the current end date.
// Higher plan: upgrade now, with the unused value of the current plan taken off.
// Lower plan: wait until the current plan ends.
function planQuote(planCode, active, now = Date.now(), months = 1) {
  const plan = PLANS[planCode];
  const price = termPrice(plan, months);
  if (!plan || plan.code === "free" || price === null) return null;
  const current = active && active.status === "active" && new Date(active.ends_at).getTime() > now ? PLANS[active.plan_code] : null;
  if (!current) return { kind: "buy", chargeMinor: price };
  if (current.code === plan.code) return { kind: "renew", chargeMinor: price };
  if (PLAN_ORDER.indexOf(plan.code) < PLAN_ORDER.indexOf(current.code)) return { kind: "downgrade", chargeMinor: null };
  const endMs = new Date(active.ends_at).getTime();
  const startMs = active.starts_at ? new Date(active.starts_at).getTime() : endMs - 30 * 86400000;
  const remainingMs = Math.max(0, endMs - now);
  const lengthMs = Math.max(remainingMs, endMs - startMs, 86400000);
  // The unused share of what was paid for the current plan comes off the new price.
  const paid = Number(active.price_minor || current.priceMinor);
  const creditMinor = Math.min(paid, Math.floor(paid * remainingMs / lengthMs));
  return { kind: "upgrade", chargeMinor: Math.max(100, price - creditMinor), creditMinor };
}

const FREE_CREDITS = 25;
const WEBSITE_GENERATION_COST = 20;
const SECTION_REWRITE_COST = 3;
const SECTION_TYPES = new Set([
  "hero", "features", "services", "about", "process", "stats", "testimonial",
  "contact", "cta", "faq", "gallery", "team", "pricing", "logos", "portfolio",
  "products", "newsletter", "banner", "locations", "menu", "timeline",
  "shop", "featured", "categories", "form", "tracking", "calculator", "rates", "video", "map", "split"
]);
const LAYOUTS = new Set(["split", "center", "wide", "cards", "masonry", "steps", "list", "quote", "overlay"]);
const BACKGROUNDS = new Set(["plain", "soft", "dark", "primary", "accent"]);
const FONTS = new Set(["Inter", "Manrope", "DM Sans", "Poppins", "Playfair Display", "Space Grotesk", "Lora", "Sora", "Outfit", "Fraunces", "Cormorant Garamond", "Plus Jakarta Sans", "Archivo"]);
const ICONS = new Set(["star", "shield", "heart", "clock", "truck", "chat", "leaf", "bolt", "check", "phone", "map", "calendar",
  "users", "camera", "cart", "tool", "book", "sparkle", "home", "briefcase", "gift", "globe", "award", "coffee", "scissors", "music",
  "plane", "ship", "box", "bank", "chart", "lock", "card", "percent", "wallet", "key", "car", "building", "cross", "graduation", "utensils", "target"]);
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
// Curated Unsplash photos or the owner's own uploads ("media:<id>").
const safeImageUrl = commerce.safeImageRef;

const IMAGE_SETS = [
  {
    kind: "logistics",
    terms: ["logistics", "shipping", "courier", "freight", "cargo", "haulage", "delivery company", "dispatch", "import", "export", "clearing", "forwarding", "warehouse"],
    images: [
      ["photo-1494412519320-aa613dfb7738", "Aerial view of a shipping container yard"],
      ["photo-1586528116311-ad8dd3c8310d", "Organised warehouse stock ready for dispatch"],
      ["photo-1553413077-190dd305871c", "Large modern warehouse"],
      ["photo-1616432043562-3671ea2e5242", "Freight truck on the road"],
      ["photo-1587293852726-70cdb56c2866", "Parcels stored on warehouse racks"],
      ["photo-1606185540834-d6e7483ee1a4", "Cargo ship at sea"]
    ]
  },
  {
    kind: "bank",
    terms: ["bank", "microfinance", "fintech", "loan", "lending", "savings", "cooperative", "credit union", "mortgage", "insurance", "payments"],
    images: [
      ["photo-1486406146926-c627a92ad1ab", "Modern financial district buildings"],
      ["photo-1554224155-6726b3ff858f", "Reviewing finances with a calculator"],
      ["photo-1526304640581-d334cdbbf45e", "Cash and savings"],
      ["photo-1450101499163-c8848c66ca85", "Signing a financial agreement"],
      ["photo-1579621970795-87facc2f976d", "Savings growing over time"],
      ["photo-1633059050703-0f1b50828402", "Established financial institution"]
    ]
  },
  {
    kind: "investment",
    terms: ["investment", "asset management", "wealth", "portfolio management", "trading", "stocks", "real estate investment", "fund", "capital", "advisory", "financial planning"],
    images: [
      ["photo-1460925895917-afdab827c52f", "Market analysis on a laptop"],
      ["photo-1454165804606-c3d57bc86b40", "Financial planning at a desk"],
      ["photo-1486406146926-c627a92ad1ab", "Financial district skyline"],
      ["photo-1590283603385-17ffb3a7f29f", "Market chart on a screen"],
      ["photo-1628348068343-c6a848d2b6dd", "Advisor reviewing a portfolio"],
      ["photo-1579621970588-a35d0e7ab9b6", "Growth and long-term planning"]
    ]
  },
  {
    kind: "clinic",
    terms: ["clinic", "hospital", "medical", "doctor", "health", "pharmacy", "dental", "dentist", "laboratory", "diagnostic", "nursing", "physio"],
    images: [
      ["photo-1519494026892-80bbd2d6fd0d", "Bright hospital reception"],
      ["photo-1576091160550-2173dba999ef", "Doctor reviewing patient notes"],
      ["photo-1532938911079-1b06ac7ceec7", "Doctor with a stethoscope"],
      ["photo-1584820927498-cfe5211fd8bf", "Clinician preparing for care"],
      ["photo-1505751172876-fa1923c5c528", "Medical care"],
      ["photo-1576085898384-b3cdb88736e9", "Calm patient room"]
    ]
  },
  {
    kind: "law",
    terms: ["law", "legal", "lawyer", "attorney", "solicitor", "barrister", "chambers", "notary"],
    images: [
      ["photo-1589829545856-d10d557cf95f", "Scales of justice"],
      ["photo-1505664194779-8beaceb93744", "Law library"],
      ["photo-1450101499163-c8848c66ca85", "Reviewing a legal document"],
      ["photo-1479142506502-19b3a3b7ff33", "Books in a lawyer's office"],
      ["photo-1436450412740-6b988f486c6b", "Classic court architecture"],
      ["photo-1562564055-71e051d33c19", "Signing an agreement"]
    ]
  },
  {
    kind: "church",
    terms: ["church", "ministry", "worship", "parish", "fellowship", "mosque", "faith", "chapel", "gospel"],
    images: [
      ["photo-1478147427282-58a87a120781", "Congregation in worship"],
      ["photo-1438232992991-995b7058bbb3", "Hands raised in praise"],
      ["photo-1504052434569-70ad5836ab65", "Open scripture"],
      ["photo-1529070538774-1843cb3265df", "Quiet reading and reflection"],
      ["photo-1508829040592-72f179f8a73f", "Hope and light"]
    ]
  },
  {
    kind: "construction",
    terms: ["construction", "builder", "building contractor", "engineering", "civil", "architecture firm", "renovation", "roofing", "plumbing", "electrical"],
    images: [
      ["photo-1587582423116-ec07293f0395", "Construction worker on a building frame"],
      ["photo-1429497419816-9ca5cfb4571a", "Cranes over a new building"],
      ["photo-1531834685032-c34bf0d84c77", "Builders on site"],
      ["photo-1535732759880-bbd5c7265e3f", "Tower crane on a project"],
      ["photo-1508450859948-4e04fabaa4ea", "Building under construction"]
    ]
  },
  {
    kind: "automotive",
    terms: ["car", "cars", "auto", "automobile", "dealership", "vehicle", "mechanic", "car rental", "car hire", "spare parts"],
    images: [
      ["photo-1692406069831-0bb7ea297645", "Car showroom"],
      ["photo-1622046120199-32f27980473d", "Sports car on display"],
      ["photo-1643142314913-0cf633d9bbb5", "Car in a showroom"],
      ["photo-1644749700856-a82a92828a1b", "Vehicle on display"],
      ["photo-1547165900-656dbc4f4557", "Premium dealership"]
    ]
  },
  {
    kind: "events",
    terms: ["wedding", "event", "events", "party", "decor", "planner", "venue", "catering service", "rentals", "celebration"],
    images: [
      ["photo-1519225421980-715cb0215aed", "Elegant reception table"],
      ["photo-1469371670807-013ccf25f16a", "Floral aisle arrangement"],
      ["photo-1523438885200-e635ba2c371e", "Garden event setup"],
      ["photo-1527529482837-4698179dc6ce", "Guests celebrating"],
      ["photo-1502635385003-ee1e6a1a742d", "Glassware set for a celebration"]
    ]
  },
  {
    kind: "grocery",
    terms: ["supermarket", "grocery", "groceries", "provisions", "foodstuff", "mini mart", "farm produce", "fruits", "vegetables"],
    images: [
      ["photo-1604719312566-8912e9227c6a", "Well stocked grocery aisle"],
      ["photo-1542838132-92c53300491e", "Fresh vegetables"],
      ["photo-1583258292688-d0213dc5a3a8", "Fresh fruit display"],
      ["photo-1550989460-0adf9ea622e2", "Market produce stand"],
      ["photo-1534723452862-4c874018d66d", "Grocery shelves"]
    ]
  },
  {
    kind: "electronics",
    terms: ["electronics", "gadgets", "phones", "phone", "laptop", "computer", "accessories", "smartphone", "tech store", "appliances"],
    images: [
      ["photo-1498049794561-7780e7231661", "Laptop, phone and headphones"],
      ["photo-1505740420928-5e560c06d30e", "Wireless headphones"],
      ["photo-1550009158-9ebf69173e03", "Headphones on a keyboard"],
      ["photo-1519389950473-47ba0277781c", "Team working on laptops"],
      ["photo-1548092372-0d1bd40894a3", "Laptop on a desk"]
    ]
  },
  {
    kind: "restaurant",
    terms: ["restaurant", "food", "cafe", "café", "bakery", "catering", "dining", "bar", "coffee", "kitchen", "eatery", "lounge"],
    images: [
      ["photo-1517248135467-4c7edcad34c4", "Warm contemporary restaurant interior"],
      ["photo-1414235077428-338989a2e8c0", "Carefully presented dining experience"],
      ["photo-1555396273-367ea4eb4db5", "Modern restaurant dining room"],
      ["photo-1495474472287-4d71bcdd2085", "Fresh coffee in a cafe"]
    ]
  },
  {
    kind: "salon",
    terms: ["salon", "beauty", "spa", "hair", "barber", "skincare", "nail", "makeup", "cosmetics"],
    images: [
      ["photo-1560066984-138dadb4c035", "Bright modern beauty studio"],
      ["photo-1521590832167-7bcbfaa6381f", "Refined salon interior"],
      ["photo-1562322140-8baeececf3df", "Professional hair styling"],
      ["photo-1600334129128-685c5582fd35", "Calm wellness treatment space"]
    ]
  },
  {
    kind: "realestate",
    terms: ["property", "real estate", "realtor", "housing", "apartment", "architecture", "interior", "furniture", "sofa", "home decor", "living room", "shortlet"],
    images: [
      ["photo-1600607687939-ce8a6c25118c", "Modern residential interior"],
      ["photo-1600566753086-00f18fb6b3ea", "Contemporary home living space"],
      ["photo-1600210492486-724fe5c67fb0", "Thoughtfully styled interior"],
      ["photo-1616486338812-3dadae4b4ace", "Warm modern home decor"]
    ]
  },
  {
    kind: "fitness",
    terms: ["fitness", "gym", "training", "yoga", "wellness", "sports", "personal trainer"],
    images: [
      ["photo-1534438327276-14e5300c3a48", "Modern fitness training space"],
      ["photo-1571019613454-1cb2f99b2d8b", "Personal training session"],
      ["photo-1517836357463-d25dfeac3438", "Strength and fitness training"],
      ["photo-1544367567-0f2fcb009e0b", "Calm yoga and wellness studio"]
    ]
  },
  {
    kind: "agency",
    terms: ["technology", "software", "digital", "agency", "consulting", "business", "startup", "marketing", "it services", "saas"],
    images: [
      ["photo-1498050108023-c5249f4df085", "Modern technology workspace"],
      ["photo-1519389950473-47ba0277781c", "Creative team collaborating"],
      ["photo-1497366754035-f200968a6e72", "Bright professional office"],
      ["photo-1486406146926-c627a92ad1ab", "Contemporary business architecture"]
    ]
  },
  {
    kind: "store",
    terms: ["fashion", "clothing", "apparel", "boutique", "shoes", "jewelry", "jewellery", "retail", "store", "shop", "bags", "perfume", "wears"],
    images: [
      ["photo-1441986300917-64674bd600d8", "Contemporary retail boutique"],
      ["photo-1483985988355-763728e1935b", "Fashion shopping and styling"],
      ["photo-1490481651871-ab68de25d43d", "Curated fashion collection"],
      ["photo-1529139574466-a303027c1d8b", "Editorial fashion portrait"]
    ]
  },
  {
    kind: "school",
    terms: ["education", "school", "course", "learning", "tutor", "training", "university", "academy", "college", "lessons"],
    images: [
      ["photo-1503676260728-1c00da094a0b", "Students learning together"],
      ["photo-1523050854058-8df90110c9f1", "Modern learning environment"],
      ["photo-1434030216411-0b793f4b4173", "Focused study and planning"],
      ["photo-1522202176988-66273c2fd55f", "Collaborative study session"]
    ]
  },
  {
    kind: "portfolio",
    terms: ["photography", "photo", "videography", "film", "creative", "design", "art", "artist", "studio"],
    images: [
      ["photo-1516035069371-29a1b244cc32", "Professional photography equipment"],
      ["photo-1492691527719-9d1e07e534b4", "Creative photography session"],
      ["photo-1452587925148-ce544e77e70d", "Camera and creative workspace"],
      ["photo-1542038784456-1ea8e935640e", "Editorial photography setup"]
    ]
  },
  {
    kind: "hotel",
    terms: ["travel", "hotel", "tourism", "holiday", "resort", "hospitality", "guest house", "airbnb", "tours"],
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
// Picks the photo set for a site: by its kind first, then by words in the brief.
function stockImagesForBrief(value, kind) {
  const brief = " " + String(value || "").toLowerCase() + " ";
  const has = term => new RegExp("(^|[^a-z])" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z]|$)").test(brief);
  const selected = IMAGE_SETS.find(set => set.terms.some(has)) || (kind && IMAGE_SETS.find(set => set.kind === kind));
  return (selected ? selected.images : GENERIC_IMAGES).map(item => ({
    url: "https://images.unsplash.com/" + item[0] + "?auto=format&fit=crop&w=1600&q=85",
    alt: item[1]
  }));
}

function normalizeSection(input, index) {
  const item = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const requestedType = String(item.type || "").toLowerCase();
  const type = SECTION_TYPES.has(requestedType) ? requestedType : "features";
  const requestedLayout = String(item.layout || "").toLowerCase();
  const requestedBackground = String(item.background || "").toLowerCase();
  const items = Array.isArray(item.items) ? item.items.slice(0, 12).map(entry => ({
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
    items,
    ...sectionExtras(type, item)
  };
}
// Settings used only by the interactive section types.
const MAP_QUERY_MAX = 160;
function sectionExtras(type, item) {
  const extra = {};
  if (type === "form") {
    const kind = commerce.FORM_KINDS.includes(item.formKind) ? item.formKind : "contact";
    const fields = commerce.normalizeFields(item.fields);
    extra.formKind = kind;
    extra.fields = fields.length ? fields : commerce.defaultFields(kind);
    extra.submitLabel = cleanText(item.submitLabel, 40);
    extra.successMessage = cleanText(item.successMessage, 200);
  }
  if (type === "calculator") {
    extra.calcKind = commerce.CALC_KINDS.includes(item.calcKind) ? item.calcKind : "loan";
    const rate = Number(item.rate);
    extra.rate = Number.isFinite(rate) && rate > 0 && rate <= 200 ? Math.round(rate * 100) / 100 : 0;
    extra.currency = commerce.CURRENCIES[String(item.currency || "").toUpperCase()] ? String(item.currency).toUpperCase() : "";
  }
  if (type === "video") {
    const m = String(item.videoUrl || "").match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    extra.videoId = m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(String(item.videoId || "")) ? String(item.videoId) : "");
  }
  if (type === "map") extra.mapQuery = cleanText(item.mapQuery, MAP_QUERY_MAX);
  if (type === "shop" || type === "featured") {
    extra.category = cleanText(item.category, 50);
    const limit = Math.floor(Number(item.limit));
    extra.limit = Number.isInteger(limit) && limit >= 1 && limit <= 48 ? limit : (type === "featured" ? 8 : 0);
  }
  return extra;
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

// Places photos so the same picture is not repeated everywhere. The owner's
// own photos come first, each where it fits best (the AI's choice when it made
// one, otherwise the use worked out from the photo); curated stock photos fill
// the remaining slots. Hero, about, banner and split sections get a photo, and
// image-led card sections get one per card. A stock photo is used at most twice per page.
const IMAGE_SECTIONS = new Set(["hero", "about", "banner", "split"]);
const IMAGE_CARD_SECTIONS = new Set(["gallery", "portfolio", "products", "team", "locations"]);
const USE_FOR_SECTION = { hero: ["hero", "banner", "any"], banner: ["banner", "hero", "any"], about: ["about", "location", "any", "team"], split: ["about", "hero", "any"],
  gallery: ["gallery", "product", "any"], portfolio: ["gallery", "product", "any"], products: ["product", "gallery", "any"], team: ["team"], locations: ["location", "about"] };
function assignImages(site, brief, options = {}) {
  const images = stockImagesForBrief(brief, options.kind || site.kind);
  const owned = (Array.isArray(options.photos) ? options.photos : []).filter(p => p && commerce.MEDIA_RE.test(p.ref));
  const allowed = new Set(owned.map(p => p.ref.toLowerCase()));
  for (const extra of options.allowedMedia || []) allowed.add(String(extra).toLowerCase());
  const usedOwned = new Set();
  const keep = ref => {
    const value = String(ref || "");
    if (!value.startsWith("media:")) return value;
    if (!allowed.has(value.toLowerCase())) return "";
    usedOwned.add(value.toLowerCase());
    return value;
  };
  // The AI's own placements are kept only for photos this owner uploaded.
  let pages = (site.pages || []).map(page => ({ ...page, sections: (page.sections || []).map(section => ({
    ...section,
    imageUrl: keep(section.imageUrl),
    items: Array.isArray(section.items) ? section.items.map(item => item ? { ...item, imageUrl: keep(item.imageUrl) } : item) : section.items
  })) }));
  // First pass: only photos whose use matches the section exactly; second pass: sensible fallbacks.
  let exactOnly = true;
  const ownedFor = sectionType => {
    const wanted = exactOnly ? (USE_FOR_SECTION[sectionType] || []).slice(0, 1) : (USE_FOR_SECTION[sectionType] || ["any"]);
    for (const use of wanted) {
      const found = owned.find(p => !usedOwned.has(p.ref.toLowerCase()) && (use === "any" ? p.use !== "team" && p.use !== "logo" : p.use === use));
      if (found) { usedOwned.add(found.ref.toLowerCase()); return { url: found.ref, alt: found.alt || "" }; }
    }
    return null;
  };
  // Exact matches first, across every page.
  pages = pages.map(page => ({ ...page, sections: (page.sections || []).map(section => {
    const copy = { ...section };
    if (IMAGE_SECTIONS.has(copy.type) && !copy.imageUrl) { const chosen = ownedFor(copy.type); if (chosen) { copy.imageUrl = chosen.url; copy.imageAlt = copy.imageAlt || chosen.alt; } }
    if (IMAGE_CARD_SECTIONS.has(copy.type) && Array.isArray(copy.items)) copy.items = copy.items.map(item => { if (!item || item.imageUrl) return item; const chosen = ownedFor(copy.type); return chosen ? { ...item, imageUrl: chosen.url, imageAlt: item.imageAlt || chosen.alt } : item; });
    return copy;
  }) }));
  exactOnly = false;
  pages = pages.map((page, pageIndex) => {
    let cursor = pageIndex;
    const usage = new Map();
    const nextStock = () => {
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
          const chosen = ownedFor(copy.type) || nextStock();
          if (chosen) { copy.imageUrl = chosen.url; copy.imageAlt = copy.imageAlt || chosen.alt; }
        }
        if (IMAGE_CARD_SECTIONS.has(copy.type) && Array.isArray(copy.items)) {
          copy.items = copy.items.map(item => {
            if (!item || item.imageUrl) return item;
            const chosen = ownedFor(copy.type) || (copy.type === "team" ? null : nextStock());
            return chosen ? { ...item, imageUrl: chosen.url, imageAlt: item.imageAlt || chosen.alt } : item;
          });
        }
        return copy;
      })
    };
  });
  // Photos the owner uploaded that found no place yet go into a gallery, so none are lost.
  const leftover = owned.filter(p => !usedOwned.has(p.ref.toLowerCase()) && p.use !== "logo");
  if (leftover.length && pages.length) {
    const home = pages[0];
    const gallery = home.sections.find(sec => sec.type === "gallery");
    const extraItems = leftover.slice(0, 12).map(p => ({ title: "", body: "", imageUrl: p.ref, imageAlt: p.alt || "" }));
    if (gallery) gallery.items = (gallery.items || []).concat(extraItems).slice(0, 12);
    else {
      const insertAt = Math.max(1, home.sections.length - 1);
      home.sections.splice(insertAt, 0, { id: "our-photos", type: "gallery", layout: "masonry", eyebrow: "Gallery", heading: "A look at " + (site.siteName || "our work"), body: "", items: extraItems });
    }
  }
  return { ...site, pages };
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
      fontFamily,
      bodyFont: FONTS.has(String(brandInput.bodyFont || "")) ? String(brandInput.bodyFont) : "",
      logo: safeImageUrl(brandInput.logo)
    },
    seo: {
      title: cleanText(seoInput.title || value.siteName || value.businessName || "Website", 65),
      description: cleanText(seoInput.description || value.tagline, 180)
    },
    contact: normalizeContact(value.contact),
    kind: commerce.SITE_KINDS.includes(value.kind) ? value.kind : "general",
    theme: normalizeTheme(value.theme),
    announcement: {
      text: cleanText(value.announcement && value.announcement.text, 140),
      url: safeUrl(value.announcement && value.announcement.url)
    },
    store: commerce.normalizeStore(value.store),
    pages
  };
}
function normalizeTheme(value) {
  const t = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    preset: commerce.THEME_PRESETS.includes(t.preset) ? t.preset : "modern",
    radius: commerce.RADII.includes(t.radius) ? t.radius : "soft",
    dark: t.dark === true,
    heroStyle: ["auto", "split", "overlay", "center", "editorial"].includes(t.heroStyle) ? t.heroStyle : "auto"
  };
}
// Sites that use their store need at least one way to receive orders.
function storeInUse(site) {
  return (site.pages || []).some(page => (page.sections || []).some(s => s.type === "shop" || s.type === "featured" || s.type === "categories"));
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
    maxProducts: plan.maxProducts, maxMedia: plan.maxMedia, unlimited: Boolean(plan.unlimited), canBuild: Boolean(plan.canBuild),
    terms: planTerms(plan),
    customDomain: plan.customDomain, removeBranding: plan.removeBranding,
    features: [...plan.features]
  };
}

module.exports = {
  PLANS, TERMS, DAYS_PER_MONTH, UNLIMITED_CREDITS, UNLIMITED_BUILDS_PER_30_DAYS, termFor, termPrice, termCredits, planTerms,
  FREE_CREDITS, WEBSITE_GENERATION_COST, SECTION_REWRITE_COST,
  SECTION_TYPES, ICONS, CREDIT_PACKS, CREDIT_PACK_DAYS, PLAN_ORDER, planQuote, slugify, cleanText, safeUrl, safeImageUrl, stockImagesForBrief,
  normalizeSite, normalizeContact, hasContact, assignImages, allocateCredits, publicPlan, normalizeTheme, storeInUse, IMAGE_SETS
};
