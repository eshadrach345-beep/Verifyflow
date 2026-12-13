"use strict";
// Website Builder v2: online store, ordering channels, forms and safety rules
// shared by the builder API, the public site API and the tests.

const CURRENCIES = Object.freeze({
  NGN: { symbol: "₦", locale: "en-NG" }, USD: { symbol: "$", locale: "en-US" }, GHS: { symbol: "GH₵", locale: "en-GH" },
  KES: { symbol: "KSh", locale: "en-KE" }, ZAR: { symbol: "R", locale: "en-ZA" }, GBP: { symbol: "£", locale: "en-GB" },
  EUR: { symbol: "€", locale: "en-IE" }, CAD: { symbol: "CA$", locale: "en-CA" }, XOF: { symbol: "CFA", locale: "fr-SN" },
  UGX: { symbol: "USh", locale: "en-UG" }, TZS: { symbol: "TSh", locale: "en-TZ" }, RWF: { symbol: "RF", locale: "en-RW" },
  INR: { symbol: "₹", locale: "en-IN" }, AED: { symbol: "AED", locale: "en-AE" }
});
const MAX_PRODUCTS = 1000;
const MAX_PRICE_MINOR = 100000000000; // 1 billion in major units
const SITE_KINDS = ["store", "restaurant", "logistics", "bank", "investment", "realestate", "hotel", "school", "clinic", "salon",
  "church", "agency", "portfolio", "law", "events", "fitness", "automotive", "construction", "nonprofit", "general"];
const THEME_PRESETS = ["modern", "luxe", "tech", "corporate", "fresh", "bold", "minimal", "editorial"];
const RADII = ["sharp", "soft", "round"];
const FORM_KINDS = ["contact", "quote", "booking", "application", "newsletter", "reservation"];
const FIELD_TYPES = ["text", "email", "tel", "textarea", "date", "time", "number", "select"];
const CALC_KINDS = ["loan", "savings", "investment"];

function cleanText(value, max = 500) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}
function cleanBlock(value, max = 2000) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
function bool(value, fallback = false) { return typeof value === "boolean" ? value : value === "true" ? true : value === "false" ? false : fallback; }
function minor(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, MAX_PRICE_MINOR) : 0;
}
function phoneText(value) {
  const text = cleanText(value, 40);
  return /^[+()0-9 .-]{6,40}$/.test(text) && (text.match(/\d/g) || []).length >= 6 ? text : "";
}
function telegramHandle(value) {
  const text = cleanText(value, 80).replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(text) ? text : "";
}
function httpsUrl(value) {
  const text = cleanText(value, 400);
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch { return ""; }
}
// Images a site may show: curated Unsplash photos or the owner's own uploads.
const MEDIA_RE = /^media:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
function safeImageRef(value) {
  const text = cleanText(value, 1000);
  if (!text) return "";
  if (MEDIA_RE.test(text)) return text.toLowerCase();
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname === "images.unsplash.com" && !url.username && !url.password ? url.toString() : "";
  } catch { return ""; }
}
function productId(value, fallbackIndex) {
  const id = cleanText(value, 60).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return id.length >= 2 ? id : "p" + (fallbackIndex + 1);
}

function normalizeProduct(input, index) {
  const p = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const options = (Array.isArray(p.options) ? p.options : []).slice(0, 3).map(option => ({
    name: cleanText(option && option.name, 30),
    values: (Array.isArray(option && option.values) ? option.values : String(option && option.values || "").split(","))
      .map(v => cleanText(v, 30)).filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).slice(0, 15)
  })).filter(option => option.name && option.values.length);
  const stockRaw = p.stock;
  const stock = stockRaw === null || stockRaw === undefined || stockRaw === "" ? null : Math.max(0, Math.min(1000000, Math.floor(Number(stockRaw) || 0)));
  const price = minor(p.price);
  const compareAt = minor(p.compareAt);
  return {
    id: productId(p.id || p.name, index),
    name: cleanText(p.name, 120) || "Product " + (index + 1),
    price,
    compareAt: compareAt > price ? compareAt : 0,
    category: cleanText(p.category, 50),
    description: cleanBlock(p.description, 1500),
    images: (Array.isArray(p.images) ? p.images : []).map(safeImageRef).filter(Boolean).slice(0, 6),
    options,
    stock,
    featured: bool(p.featured),
    sample: bool(p.sample),
    badge: cleanText(p.badge, 24)
  };
}

function normalizeStore(value) {
  const s = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const ordering = s.ordering && typeof s.ordering === "object" ? s.ordering : {};
  const checkout = s.checkout && typeof s.checkout === "object" ? s.checkout : {};
  const used = new Set();
  const products = (Array.isArray(s.products) ? s.products : []).slice(0, MAX_PRODUCTS).map((raw, index) => {
    const product = normalizeProduct(raw, index);
    let id = product.id, n = 2;
    while (used.has(id)) id = product.id.slice(0, 36) + "-" + n++;
    used.add(id);
    return { ...product, id };
  });
  const result = {
    currency: CURRENCIES[String(s.currency || "").toUpperCase()] ? String(s.currency).toUpperCase() : "NGN",
    products,
    ordering: {
      cart: bool(ordering.cart, true),
      whatsapp: bool(ordering.whatsapp, false),
      telegram: bool(ordering.telegram, false),
      whatsappNumber: phoneText(ordering.whatsappNumber),
      telegramUsername: telegramHandle(ordering.telegramUsername)
    },
    checkout: {
      payOnDelivery: bool(checkout.payOnDelivery, true),
      bankTransfer: bool(checkout.bankTransfer, false),
      bankName: cleanText(checkout.bankName, 60),
      accountName: cleanText(checkout.accountName, 80),
      accountNumber: cleanText(checkout.accountNumber, 34).replace(/[^0-9A-Za-z -]/g, ""),
      paymentLink: httpsUrl(checkout.paymentLink),
      paymentLinkLabel: cleanText(checkout.paymentLinkLabel, 40),
      deliveryFee: minor(checkout.deliveryFee),
      freeDeliveryOver: minor(checkout.freeDeliveryOver),
      pickup: bool(checkout.pickup, false),
      pickupAddress: cleanText(checkout.pickupAddress, 160),
      note: cleanText(checkout.note, 300)
    }
  };
  if (!result.ordering.cart && !result.ordering.whatsapp && !result.ordering.telegram) result.ordering.cart = true;
  if (result.ordering.whatsapp && !result.ordering.whatsappNumber) result.ordering.whatsapp = false;
  if (result.ordering.telegram && !result.ordering.telegramUsername) result.ordering.telegram = false;
  if (!result.ordering.cart && !result.ordering.whatsapp && !result.ordering.telegram) result.ordering.cart = true;
  if (result.checkout.bankTransfer && !(result.checkout.accountNumber && result.checkout.bankName)) result.checkout.bankTransfer = false;
  if (!result.checkout.payOnDelivery && !result.checkout.bankTransfer && !result.checkout.paymentLink) result.checkout.payOnDelivery = true;
  return result;
}

function categoriesOf(store) {
  const seen = new Map();
  for (const p of (store && store.products) || []) if (p.category && !seen.has(p.category.toLowerCase())) seen.set(p.category.toLowerCase(), p.category);
  return [...seen.values()];
}

function formatMoney(minorValue, currency) {
  const c = CURRENCIES[currency] || CURRENCIES.NGN;
  const major = Number(minorValue || 0) / 100;
  const digits = Number.isInteger(major) ? 0 : 2;
  return c.symbol + major.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
}

// Works out an order from the PUBLISHED store only, so a visitor can never
// change a price, buy a sample product or pick an option that does not exist.
function priceOrder(store, lines, options = {}) {
  if (!store || !Array.isArray(store.products) || !store.products.length) return { error: "This store has no products." };
  if (!Array.isArray(lines) || !lines.length) return { error: "Your cart is empty." };
  if (lines.length > 50) return { error: "Too many different items in one order." };
  const byId = new Map(store.products.map(p => [p.id, p]));
  const items = [];
  const wanted = new Map();
  for (const line of lines) {
    const product = byId.get(String(line && line.productId || ""));
    if (!product) return { error: "An item in your cart is no longer available. Please refresh the page." };
    if (product.sample) return { error: "“" + product.name + "” is a sample product and cannot be ordered." };
    const qty = Math.floor(Number(line.qty));
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return { error: "Choose a quantity between 1 and 999." };
    const chosen = {};
    for (const option of product.options) {
      const pick = cleanText(line.options && line.options[option.name], 30);
      if (!option.values.includes(pick)) return { error: "Choose a " + option.name.toLowerCase() + " for “" + product.name + "”." };
      chosen[option.name] = pick;
    }
    wanted.set(product.id, (wanted.get(product.id) || 0) + qty);
    if (product.stock !== null && wanted.get(product.id) > product.stock) {
      return { error: product.stock === 0 ? "“" + product.name + "” is sold out." : "Only " + product.stock + " of “" + product.name + "” left." };
    }
    items.push({ productId: product.id, name: product.name, qty, options: chosen, unitMinor: product.price, lineMinor: product.price * qty });
  }
  const subtotal = items.reduce((sum, item) => sum + item.lineMinor, 0);
  const c = store.checkout || {};
  const pickup = Boolean(options.pickup && c.pickup);
  const delivery = pickup || (c.freeDeliveryOver && subtotal >= c.freeDeliveryOver) ? 0 : (c.deliveryFee || 0);
  return { items, currency: store.currency, subtotal, delivery, total: subtotal + delivery, pickup };
}

function orderText(siteName, priced, customer) {
  const lines = [(siteName ? "New order — " + siteName : "New order")];
  for (const item of priced.items) {
    const opts = Object.entries(item.options || {}).map(([k, v]) => k + ": " + v).join(", ");
    lines.push("• " + item.qty + " × " + item.name + (opts ? " (" + opts + ")" : "") + " — " + formatMoney(item.lineMinor, priced.currency));
  }
  lines.push("Subtotal: " + formatMoney(priced.subtotal, priced.currency));
  if (priced.delivery) lines.push("Delivery: " + formatMoney(priced.delivery, priced.currency));
  lines.push("Total: " + formatMoney(priced.total, priced.currency));
  if (customer && customer.name) lines.push("Name: " + customer.name);
  if (customer && customer.address) lines.push("Deliver to: " + customer.address);
  return lines.join("\n");
}

// ---------- Forms ----------
// Website forms collect enquiries only. Fields that look like a request for a
// password, PIN, one-time code, card or identity number are refused, so no
// website built here can be used to harvest someone's credentials.
const SENSITIVE_FIELD_RE = /(pass ?word|passcode|\bpin\b|\botp\b|one[- ]?time|verification code|\bcvv\b|\bcvc\b|card ?number|card details|expiry|\bbvn\b|\bnin\b|\bssn\b|social security|seed phrase|recovery phrase|private key|secret key|mnemonic|wallet phrase|log ?in|sign ?in|user ?name|security question|mother'?s maiden)/i;
function normalizeFields(value) {
  return (Array.isArray(value) ? value : []).slice(0, 12).map((field, index) => {
    const f = field && typeof field === "object" ? field : {};
    const type = FIELD_TYPES.includes(f.type) ? f.type : "text";
    return {
      id: cleanText(f.id || f.label || "field-" + (index + 1), 40).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "field-" + (index + 1),
      label: cleanText(f.label, 60),
      type,
      required: bool(f.required),
      options: type === "select" ? (Array.isArray(f.options) ? f.options : String(f.options || "").split(",")).map(o => cleanText(o, 50)).filter(Boolean).slice(0, 20) : []
    };
  }).filter(f => f.label && !SENSITIVE_FIELD_RE.test(f.label) && !SENSITIVE_FIELD_RE.test(f.id));
}
function defaultFields(kind) {
  const name = { id: "name", label: "Full name", type: "text", required: true };
  const phone = { id: "phone", label: "Phone number", type: "tel", required: true };
  const email = { id: "email", label: "Email", type: "email", required: false };
  const message = { id: "message", label: "Message", type: "textarea", required: false };
  if (kind === "newsletter") return [{ id: "email", label: "Email", type: "email", required: true }];
  if (kind === "booking" || kind === "reservation") return [name, phone, email, { id: "date", label: "Preferred date", type: "date", required: true }, { id: "time", label: "Preferred time", type: "time", required: false }, ...(kind === "reservation" ? [{ id: "guests", label: "Number of guests", type: "number", required: true }] : []), { ...message, label: "Anything we should know?" }];
  if (kind === "quote") return [name, phone, email, { id: "details", label: "What do you need?", type: "textarea", required: true }];
  if (kind === "application") return [name, phone, email, { id: "details", label: "Tell us about yourself", type: "textarea", required: true }];
  return [name, phone, email, { ...message, required: true }];
}
function checkSubmission(fields, data) {
  const out = {};
  for (const field of fields) {
    let value = cleanBlock(data && data[field.id], field.type === "textarea" ? 2000 : 200);
    if (field.type === "email" && value && !/^[^\s@<>"]{1,64}@[^\s@<>"]{1,100}\.[a-z]{2,24}$/i.test(value)) return { error: "Enter a valid email address." };
    if (field.type === "tel" && value && !phoneText(value)) return { error: "Enter a valid phone number." };
    if (field.type === "number" && value && !/^\d{1,9}(\.\d{1,2})?$/.test(value)) return { error: "“" + field.label + "” must be a number." };
    if (field.type === "date" && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { error: "Choose a valid date." };
    if (field.type === "select" && value && !field.options.includes(value)) return { error: "Choose an option for “" + field.label + "”." };
    if (field.required && !value) return { error: "Please fill in “" + field.label + "”." };
    if (value) out[field.label] = value;
  }
  if (!Object.keys(out).length) return { error: "Please fill in the form." };
  return { data: out };
}

// ---------- Safety ----------
// Names of well-known banks, couriers, payment companies and authorities. A
// website using one of these names could be used to deceive people, so it can
// only be published after VerifyFlow support has confirmed the owner.
const PROTECTED_NAMES = [
  "dhl", "fedex", "ups courier", "ups parcel", "usps", "aramex", "maersk", "gig logistics", "red star express", "royal mail", "canada post",
  "gtbank", "gtco", "guaranty trust", "zenith bank", "access bank", "first bank", "firstbank", "uba", "united bank for africa", "fidelity bank",
  "stanbic", "ecobank", "wema bank", "sterling bank", "polaris bank", "union bank", "fcmb", "kuda", "opay", "palmpay", "moniepoint",
  "paystack", "flutterwave", "chase bank", "jpmorgan", "jp morgan", "bank of america", "wells fargo", "citibank", "hsbc", "barclays", "lloyds bank",
  "standard chartered", "paypal", "binance", "coinbase", "western union", "moneygram", "worldremit", "remitly", "cash app", "venmo",
  "amazon com", "microsoft", "netflix", "central bank of nigeria", "cbn", "efcc", "interpol", "fbi", "irs", "hmrc", "unicef", "red cross",
  "world bank", "imf", "nnpc", "dangote", "mtn nigeria", "airtel", "globacom", "verifyflow"
];
function protectedNameIn(text) {
  const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  return PROTECTED_NAMES.find(name => t.includes(" " + name + " ")) || "";
}
const RISKY_CLAIMS = [
  /guarantee(d|s)?\s+(high\s+)?(returns?|profits?|income|roi|interest|payouts?)/i,
  /(returns?|profits?|roi|income)\s+(are|is)\s+guaranteed/i,
  /risk[\s-]?free\s+(investments?|returns?|profits?|trading)/i,
  /\b(double|triple)\s+your\s+(money|investment|capital|funds)/i,
  /\d+(\.\d+)?\s?%\s*(daily|per day|weekly|per week|a day|a week)\b/i,
  /\b(daily|weekly)\s+(roi|returns?|profits?|interest)\s+of\s+\d/i,
  /\bno\s+risk\b.*\b(invest|returns?|profits?)/i,
  /\b(get|make|earn)\s+rich\s+(quick|fast)/i
];
function riskyClaimIn(text) {
  const t = String(text || "");
  for (const re of RISKY_CLAIMS) { const m = t.match(re); if (m) return m[0]; }
  return "";
}
const PAY_TO_RELEASE_RE = /(pay|payment|fee|charge|deposit)[^.\n]{0,50}(release|clear(ance)?|customs|unlock|before (delivery|we deliver))|(customs|clearance|release|demurrage|insurance)\s+(fee|charge|payment)/i;

function allText(site) {
  const parts = [site.siteName, site.tagline, site.announcement && site.announcement.text];
  for (const page of site.pages || []) {
    parts.push(page.title, page.description);
    for (const s of page.sections || []) {
      parts.push(s.eyebrow, s.heading, s.body, s.quote, s.buttonLabel, s.secondaryButtonLabel);
      for (const item of s.items || []) parts.push(item.title, item.body, item.label, item.meta, item.value);
    }
  }
  for (const p of (site.store && site.store.products) || []) parts.push(p.name, p.description);
  return parts.filter(Boolean).join("\n");
}
// Problems that stop a site from being published (empty list = fine).
function publishProblems(site, extraNames = []) {
  const problems = [];
  const name = [site.siteName, ...extraNames].map(protectedNameIn).find(Boolean);
  if (name) problems.push({ code: "PROTECTED_NAME", message: "“" + name.toUpperCase() + "” is the name of a well-known company or authority. Websites can't use it unless you are that organisation — contact VerifyFlow support with proof and we'll review it." });
  const claim = riskyClaimIn(allText(site));
  if (claim) problems.push({ code: "RISKY_CLAIM", message: "Your website says “" + claim + "”. Promises of guaranteed or fixed high returns are not allowed — please reword it (for example, describe your approach and say that investments carry risk)." });
  const samples = ((site.store && site.store.products) || []).filter(p => p.sample);
  if (samples.length) problems.push({ code: "SAMPLE_PRODUCTS", soft: true, message: samples.length + " sample product" + (samples.length === 1 ? " is" : "s are") + " still in your store. Replace them with your real products (or delete them) — sample products can't be ordered." });
  return problems;
}

module.exports = {
  CURRENCIES, MAX_PRODUCTS, SITE_KINDS, THEME_PRESETS, RADII, FORM_KINDS, FIELD_TYPES, CALC_KINDS, MEDIA_RE,
  cleanText, cleanBlock, phoneText, telegramHandle, httpsUrl, safeImageRef, normalizeProduct, normalizeStore, categoriesOf,
  formatMoney, priceOrder, orderText, normalizeFields, defaultFields, checkSubmission, SENSITIVE_FIELD_RE,
  protectedNameIn, riskyClaimIn, PAY_TO_RELEASE_RE, publishProblems, allText
};
