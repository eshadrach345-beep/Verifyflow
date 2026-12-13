"use strict";
// Website Builder v2: store pricing, ordering channels, forms, safety rules,
// templates, photo placement, uploads and the public order/form/tracking API.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const commerce = require("../lib/site-commerce");
const builder = require("../lib/website-builder");
const templates = require("../lib/site-templates");
const media = require("../lib/site-media");
const schema = require("../lib/site-schema");

// The lazy schema is exactly migration 044.
assert.equal(schema.SQL, fs.readFileSync(path.join(__dirname, "../db/migrations/044_website_builder_v2.sql"), "utf8"));

// ---------- Store normalisation ----------
const store = commerce.normalizeStore({
  currency: "ngn",
  products: [
    { id: "shoe", name: "Sneakers", price: 4500000, compareAt: 5000000, category: "Shoes", options: [{ name: "Size", values: "40, 41, 41, 42" }], stock: 3, images: ["https://images.unsplash.com/photo-1?w=1", "https://evil.example/x.jpg", "media:11111111-1111-4111-8111-111111111111"] },
    { id: "shoe", name: "Duplicate id", price: 1000 },
    { name: "Sample bag", price: 2000, sample: true },
    { name: "Cheap", price: 999, compareAt: 500 }
  ],
  ordering: { cart: false, whatsapp: true, whatsappNumber: "+234 803 123 4567", telegram: true, telegramUsername: "https://t.me/ada_store" },
  checkout: { payOnDelivery: false, bankTransfer: true, bankName: "", accountNumber: "0123456789", paymentLink: "javascript:alert(1)", deliveryFee: 150000, freeDeliveryOver: 10000000 }
});
assert.equal(store.currency, "NGN");
assert.deepEqual(store.products.map(p => p.id), ["shoe", "shoe-2", "sample-bag", "cheap"], "ids are unique");
assert.deepEqual(store.products[0].options[0].values, ["40", "41", "42"], "duplicate option values removed");
assert.equal(store.products[0].images.length, 2, "only Unsplash and own uploads are allowed as images");
assert.equal(store.products[3].compareAt, 0, "a compare price below the price is dropped");
assert.equal(store.ordering.telegramUsername, "ada_store");
assert.equal(store.ordering.cart, false);
assert.equal(store.checkout.bankTransfer, false, "bank transfer needs a bank name and account number");
assert.equal(store.checkout.paymentLink, "", "only https payment links");
assert.equal(store.checkout.payOnDelivery, true, "at least one way to pay always stays on");
assert.equal(commerce.normalizeStore({ ordering: { cart: false, whatsapp: true } }).ordering.cart, true, "WhatsApp without a number falls back to the cart");

// ---------- Pricing is done from the published store ----------
let priced = commerce.priceOrder(store, [{ productId: "shoe", qty: 2, options: { Size: "41" } }]);
assert.equal(priced.subtotal, 9000000);
assert.equal(priced.delivery, 150000);
assert.equal(priced.total, 9150000);
priced = commerce.priceOrder(store, [{ productId: "shoe", qty: 3, options: { Size: "41" } }]);
assert.equal(priced.delivery, 0, "free delivery above the threshold");
assert.match(commerce.priceOrder(store, [{ productId: "shoe", qty: 4, options: { Size: "41" } }]).error, /Only 3/);
assert.match(commerce.priceOrder(store, [{ productId: "shoe", qty: 1, options: { Size: "99" } }]).error, /Choose a size/);
assert.match(commerce.priceOrder(store, [{ productId: "sample-bag", qty: 1 }]).error, /sample product/);
assert.match(commerce.priceOrder(store, [{ productId: "nope", qty: 1 }]).error, /no longer available/);
assert.match(commerce.priceOrder(store, [{ productId: "cheap", qty: 0 }]).error, /quantity/);
assert.match(commerce.priceOrder(store, []).error, /empty/);
assert.equal(commerce.priceOrder({ ...store, checkout: { ...store.checkout, pickup: true } }, [{ productId: "cheap", qty: 1 }], { pickup: true }).delivery, 0, "pickup has no delivery fee");
assert.equal(commerce.formatMoney(4500000, "NGN"), "₦45,000");
assert.match(commerce.orderText("Ada", commerce.priceOrder(store, [{ productId: "cheap", qty: 2 }]), { name: "Bola" }), /2 × Cheap[\s\S]*Total/);

// ---------- Forms never collect credentials ----------
const fields = commerce.normalizeFields([{ label: "Your name", required: true }, { label: "Password" }, { label: "Enter your PIN" }, { label: "OTP code" }, { label: "Card number" }, { label: "BVN" }, { label: "Message", type: "textarea" }, { label: "Plan", type: "select", options: "Basic, Pro" }]);
assert.deepEqual(fields.map(f => f.label), ["Your name", "Message", "Plan"]);
assert.match(commerce.checkSubmission(fields, {}).error, /Your name/);
assert.match(commerce.checkSubmission(fields, { "your-name": "Ada", plan: "Gold" }).error, /option/);
assert.deepEqual(commerce.checkSubmission(fields, { "your-name": "Ada", message: "Hi", plan: "Pro" }).data, { "Your name": "Ada", Message: "Hi", Plan: "Pro" });
assert.match(commerce.checkSubmission(commerce.defaultFields("booking"), { name: "A", phone: "abc", date: "2026-12-20" }).error, /phone/);
for (const kind of commerce.FORM_KINDS) assert.ok(commerce.defaultFields(kind).length >= 1);

// ---------- Safety ----------
assert.equal(commerce.protectedNameIn("DHL Express Nigeria"), "dhl");
assert.equal(commerce.protectedNameIn("GTBank Online"), "gtbank");
assert.equal(commerce.protectedNameIn("Zenith Bank Loans"), "zenith bank");
assert.equal(commerce.protectedNameIn("Ada's Kitchen"), "");
assert.equal(commerce.protectedNameIn("Apple Fresh Juice"), "", "ordinary words are not blocked");
assert.equal(commerce.protectedNameIn("Pick-ups and Deliveries"), "");
assert.ok(commerce.riskyClaimIn("Earn guaranteed returns every month"));
assert.ok(commerce.riskyClaimIn("We pay 5% daily"));
assert.ok(commerce.riskyClaimIn("Double your money in 30 days"));
assert.equal(commerce.riskyClaimIn("Investments carry risk and returns are not guaranteed."), "");
assert.ok(commerce.PAY_TO_RELEASE_RE.test("Pay the customs clearance fee to release your parcel"));
assert.ok(!commerce.PAY_TO_RELEASE_RE.test("Arrived at Lagos hub"));
const risky = builder.normalizeSite({ siteName: "FedEx Logistics", pages: [{ title: "Home", sections: [{ id: "h", type: "hero", heading: "Guaranteed returns of 10% weekly" }] }] });
const problems = commerce.publishProblems(risky);
assert.deepEqual(problems.map(p => p.code), ["PROTECTED_NAME", "RISKY_CLAIM"]);

// ---------- Templates: complete, safe and publishable ----------
for (const kind of templates.KINDS) {
  const site = builder.normalizeSite(templates.buildTemplate(kind, { name: "Test Co", contact: { whatsapp: "+2348031234567" } }), { maxPages: 10 });
  assert.ok(site.pages.length >= 2, kind + " has pages");
  assert.equal(site.kind, kind);
  assert.ok(site.pages.every(p => p.sections.length >= 1), kind + " pages have sections");
  assert.ok(site.pages.flatMap(p => p.sections).some(s => s.type === "form" || s.type === "shop"), kind + " has a working form or store");
  assert.ok(!commerce.publishProblems(site).some(p => !p.soft), kind + " template can be published");
  assert.equal(commerce.riskyClaimIn(commerce.allText(site)), "", kind + " template makes no risky claims");
  if (kind === "store" || kind === "restaurant") assert.ok(site.store.products.length && site.store.products.every(p => p.sample), kind + " products are marked as samples");
  if (kind === "logistics") assert.ok(site.pages.flatMap(p => p.sections).some(s => s.type === "tracking"));
  if (kind === "bank") assert.ok(site.pages.flatMap(p => p.sections).some(s => s.type === "calculator"));
}

// ---------- Owner photos are placed where they fit; references never ---------
const photo = id => "media:" + id + "-1111-4111-8111-111111111111";
const placed = builder.assignImages({
  siteName: "Ada",
  pages: [{ title: "Home", sections: [{ id: "hero", type: "hero" }, { id: "about", type: "about" }, { id: "team", type: "team", items: [{ title: "Ada" }] }] }]
}, "restaurant in Lagos", { kind: "restaurant", photos: [{ ref: photo("aaaaaaaa"), use: "team", alt: "Our chef" }, { ref: photo("bbbbbbbb"), use: "hero", alt: "Dining room" }, { ref: photo("cccccccc"), use: "gallery", alt: "Jollof" }, { ref: photo("eeeeeeee"), use: "product", alt: "Suya" }] });
const secs = placed.pages[0].sections;
assert.equal(secs[0].imageUrl, photo("bbbbbbbb"), "hero photo goes in the hero");
assert.equal(secs.find(x => x.type === "team").items[0].imageUrl, photo("aaaaaaaa"), "team photo goes on the team card");
const everywhere = JSON.stringify(placed);
for (const id of ["aaaaaaaa", "bbbbbbbb", "cccccccc", "eeeeeeee"]) assert.ok(everywhere.includes(photo(id)), "every uploaded photo is used somewhere");
assert.ok(secs.some(s => s.type === "gallery"), "photos without a place go into a gallery");
const stranger = builder.assignImages({ pages: [{ title: "Home", sections: [{ id: "h", type: "hero", imageUrl: photo("dddddddd") }] }] }, "", { photos: [] });
assert.ok(stranger.pages[0].sections[0].imageUrl.startsWith("https://images.unsplash.com/"), "someone else's upload is replaced");

// ---------- Uploads ----------
const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
assert.equal(media.decodeDataUrl(png, 1000).mime, "image/png");
assert.match(media.decodeDataUrl("data:image/jpeg;base64," + Buffer.from("<svg onload=alert(1)>").toString("base64"), 1000).error, /not a valid image/);
assert.match(media.decodeDataUrl("data:image/svg+xml;base64,PHN2Zz4=", 1000).error, /JPG, PNG or WebP/);
assert.match(media.decodeDataUrl(png, 5).error, /too large/);
assert.equal(media.colorsText(["#aabbcc", "red", "#ABCDEF"]), "#aabbcc,#ABCDEF");

// ---------- Public API (orders, forms, tracking) against an in-memory database ----------
const SITE_ID = "22222222-2222-4222-8222-222222222222";
const published = builder.normalizeSite({
  siteName: "Ada Store", contact: { email: "owner@ada.ng", whatsapp: "+2348031234567" },
  store: { ...store, ordering: { cart: true, whatsapp: true, whatsappNumber: "+2348031234567" } },
  pages: [{ title: "Home", sections: [{ id: "contact-form", type: "form", formKind: "quote" }] }]
});
const db = { orders: [], entries: [], shipments: [{ tracking_number: "VF123456", origin: "Lagos", destination: "Abuja", service: "", status: "in_transit", eta: null, events: [{ at: "2026-12-01T10:00:00Z", status: "received" }], updated_at: new Date() }], limits: 0 };
const pool = {
  query: async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, " ");
    if (/^-- Website Builder v2/.test(String(sql).trim())) return { rows: [], rowCount: 0 };
    if (/FROM vf_website_builder_projects p JOIN vf_users/.test(q)) return params[0] === "ada-store" ? { rows: [{ id: SITE_ID, user_id: "u", name: "Ada", published_site_data: published, owner_email: "owner@ada.ng" }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (/INSERT INTO vf_auth_rate_limits/.test(q)) { db.limits++; return { rows: [{ attempts: 1, retry_after_seconds: 60 }], rowCount: 1 }; }
    if (/INSERT INTO vf_site_orders/.test(q)) { db.orders.push({ number: params[1], total: params[6], items: JSON.parse(params[9]), payment: params[7] }); return { rows: [{ order_number: params[1] }], rowCount: 1 }; }
    if (/INSERT INTO vf_site_entries/.test(q)) { db.entries.push(JSON.parse(params[2])); return { rows: [{ id: "e1" }], rowCount: 1 }; }
    if (/FROM vf_site_shipments/.test(q)) { const s = db.shipments.find(x => x.tracking_number === params[1]); return { rows: s ? [s] : [], rowCount: s ? 1 : 0 }; }
    throw new Error("Unexpected SQL: " + q.slice(0, 120));
  }
};
const auth = require("../lib/auth");
require.cache[path.resolve(__dirname, "../lib/auth.js")].exports = { ...auth, getPool: () => pool, sameOrigin: () => true };
const sent = [];
const notify = require("../lib/site-notify");
require.cache[path.resolve(__dirname, "../lib/site-notify.js")].exports = { ...notify, notifyOwnerOfOrder: async x => sent.push(["order", x.orderNumber]), confirmOrderToCustomer: async x => sent.push(["customer", x.customer.email]), notifyOwnerOfEntry: async x => sent.push(["entry", x.kind]) };
const handler = require("../api-handlers/site-public");
function call(method, { body, query = {} } = {}) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, end: text => resolve({ status: res.statusCode, body: JSON.parse(text) }) };
    handler({ method, query, body, headers: { host: "www.verifyflow.live" } }, res);
  });
}
(async () => {
  const good = await call("POST", { body: { action: "order", site: "ada-store", channel: "website", items: [{ productId: "shoe", qty: 1, options: { Size: "42" } }], customer: { name: "Bola", phone: "08031234567", email: "bola@example.com", address: "1 Allen Avenue, Ikeja" }, payment: "pay_on_delivery" } });
  assert.equal(good.status, 201, JSON.stringify(good.body));
  assert.match(good.body.orderNumber, /^\d{6}$/);
  assert.equal(db.orders[0].total, 4650000, "price comes from the published store, not the browser");
  const tampered = await call("POST", { body: { action: "order", site: "ada-store", items: [{ productId: "shoe", qty: 1, options: { Size: "42" }, price: 1 }], customer: { name: "Bola", phone: "08031234567", address: "1 Allen Avenue" } } });
  assert.equal(db.orders[1].total, 4650000, "a price sent by the browser is ignored");
  assert.equal(tampered.status, 201);
  assert.equal((await call("POST", { body: { action: "order", site: "ada-store", items: [{ productId: "cheap", qty: 1 }], customer: { name: "B", phone: "0803" } } })).status, 400, "name and phone are checked");
  assert.equal((await call("POST", { body: { action: "order", site: "ada-store", items: [{ productId: "cheap", qty: 1 }], customer: { name: "Bola", phone: "08031234567" } } })).status, 400, "delivery needs an address");
  assert.equal((await call("POST", { body: { action: "order", site: "ada-store", channel: "telegram", items: [{ productId: "cheap", qty: 1 }], customer: { name: "Bola", phone: "08031234567" } } })).status, 400, "Telegram ordering must be turned on");
  const wa = await call("POST", { body: { action: "order", site: "ada-store", channel: "whatsapp", items: [{ productId: "cheap", qty: 2 }], customer: { name: "Bola", phone: "08031234567" } } });
  assert.equal(wa.status, 201, "WhatsApp orders are recorded without an address");
  assert.match(wa.body.message, /2 × Cheap/);
  const bot = await call("POST", { body: { action: "order", site: "ada-store", website: "spam", items: [{ productId: "cheap", qty: 1 }], customer: {} } });
  assert.equal(bot.status, 200, "honeypot answers quietly");
  assert.equal(db.orders.length, 3, "the bot order was not saved");
  assert.equal((await call("POST", { body: { action: "order", site: "unknown-site", items: [] } })).status, 404);
  // Forms
  const formOk = await call("POST", { body: { action: "form", site: "ada-store", sectionId: "contact-form", data: { name: "Ada", phone: "08031234567", details: "20 cartons to Abuja", password: "secret" } } });
  assert.equal(formOk.status, 201, JSON.stringify(formOk.body));
  assert.deepEqual(Object.keys(db.entries[0]), ["Full name", "Phone number", "What do you need?"], "only the form's own fields are saved");
  assert.equal((await call("POST", { body: { action: "form", site: "ada-store", sectionId: "missing", data: {} } })).status, 404);
  // Tracking
  const tracked = await call("GET", { query: { action: "track", site: "ada-store", number: "vf 123456" } });
  assert.equal(tracked.status, 200);
  assert.equal(tracked.body.shipment.statusLabel, "In transit");
  assert.equal((await call("GET", { query: { action: "track", site: "ada-store", number: "NOPE1234" } })).status, 404);
  assert.equal((await call("GET", { query: { action: "track", site: "ada-store", number: "<x>" } })).status, 400);
  await new Promise(r => setTimeout(r, 20));
  assert.ok(sent.some(x => x[0] === "order") && sent.some(x => x[0] === "customer") && sent.some(x => x[0] === "entry"), "owner and customer are emailed");
  console.log("Website Builder v2 tests passed (store pricing, ordering channels, safe forms, impersonation and risky-claim checks, templates, photo placement, uploads, public order/form/tracking API).");
})().catch(error => { console.error(error); process.exit(1); });
