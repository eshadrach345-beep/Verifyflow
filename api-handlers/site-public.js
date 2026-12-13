"use strict";
// Public API for published websites: place an order, send a form, track a parcel.
// Everything is checked against the PUBLISHED copy of the website, so visitors
// can never change prices or post to a form the owner has not published.
const { randomInt } = require("node:crypto");
const { getPool, sendJson, sameOrigin } = require("../lib/auth");
const { consumeRateLimit, getClientAddress } = require("../lib/rate-limit");
const { ensureSiteSchema } = require("../lib/site-schema");
const commerce = require("../lib/site-commerce");
const notify = require("../lib/site-notify");
const siteDomains = require("../lib/site-domains");
const { normalizeSite } = require("../lib/website-builder");
const { keepAlive } = require("../lib/memo-cache");

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const part of req) { raw += part.toString(); if (raw.length > 64 * 1024) throw Object.assign(new Error("Too large"), { status: 413 }); }
  return raw ? JSON.parse(raw) : {};
}
// Finds the published website by its /s/<slug> link or by the visitor's host (own domain).
async function findSite(req, slugValue) {
  const pool = getPool();
  const slug = String(slugValue || "");
  let q;
  if (/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) {
    q = await pool.query("SELECT p.id,p.user_id,p.name,p.site_data,p.published_site_data,u.email AS owner_email FROM vf_website_builder_projects p JOIN vf_users u ON u.id=p.user_id WHERE p.publish_slug=$1 AND p.published_at IS NOT NULL AND p.published_site_data IS NOT NULL LIMIT 1", [slug]);
  } else {
    const host = siteDomains.normalizeDomain(String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].split(":")[0].replace(/^www\./, ""));
    if (!host) return null;
    q = await pool.query("SELECT p.id,p.user_id,p.name,p.site_data,p.published_site_data,u.email AS owner_email FROM vf_website_builder_projects p JOIN vf_users u ON u.id=p.user_id WHERE p.site_data->'domain'->>'name'=$1 AND p.published_at IS NOT NULL AND p.published_site_data IS NOT NULL LIMIT 1", [host]);
  }
  if (!q.rowCount) return null;
  const row = q.rows[0];
  return { id: row.id, userId: row.user_id, ownerEmail: row.owner_email, site: normalizeSite(row.published_site_data, { maxPages: 100 }) };
}
async function limited(req, scope, siteId, limit, windowSeconds) {
  const ip = getClientAddress(req) || "unknown";
  const result = await consumeRateLimit(getPool(), { scope, identifier: siteId + ":" + ip, limit, windowSeconds });
  return !result.allowed;
}
function ownerEmails(found) {
  const list = [found.ownerEmail, found.site.contact && found.site.contact.email].filter(Boolean).map(e => String(e).toLowerCase());
  return [...new Set(list)];
}

async function placeOrder(req, res, body) {
  const found = await findSite(req, body.site);
  if (!found) return sendJson(res, 404, { ok: false, error: "This store is not available." });
  if (await limited(req, "site-order", found.id, 8, 600)) return sendJson(res, 429, { ok: false, error: "Too many orders from this device. Please wait a few minutes." });
  if (String(body.website || "")) return sendJson(res, 200, { ok: true, orderNumber: "000000" }); // honeypot
  const store = found.site.store;
  const channel = ["website", "whatsapp", "telegram"].includes(body.channel) ? body.channel : "website";
  if (channel === "website" && !store.ordering.cart) return sendJson(res, 400, { ok: false, error: "This store takes orders on WhatsApp or Telegram." });
  if (channel === "whatsapp" && !store.ordering.whatsapp) return sendJson(res, 400, { ok: false, error: "WhatsApp ordering is not available." });
  if (channel === "telegram" && !store.ordering.telegram) return sendJson(res, 400, { ok: false, error: "Telegram ordering is not available." });
  const c = body.customer && typeof body.customer === "object" ? body.customer : {};
  const customer = {
    name: commerce.cleanText(c.name, 80), phone: commerce.phoneText(c.phone), email: commerce.cleanText(c.email, 120).toLowerCase(),
    address: commerce.cleanText(c.address, 300), note: commerce.cleanText(c.note, 500)
  };
  if (customer.email && !notify.validEmail(customer.email)) return sendJson(res, 400, { ok: false, error: "Enter a valid email address or leave it empty." });
  if (customer.name.length < 2) return sendJson(res, 400, { ok: false, error: "Enter your name." });
  if (!customer.phone) return sendJson(res, 400, { ok: false, error: "Enter a phone number the store can reach you on." });
  const priced = commerce.priceOrder(store, body.items, { pickup: body.pickup === true });
  if (priced.error) return sendJson(res, 400, { ok: false, error: priced.error });
  if (channel === "website" && !priced.pickup && customer.address.length < 5) return sendJson(res, 400, { ok: false, error: "Enter your delivery address." });
  const methods = [store.checkout.payOnDelivery && "pay_on_delivery", store.checkout.bankTransfer && "bank_transfer", store.checkout.paymentLink && "payment_link", priced.pickup && "pickup"].filter(Boolean);
  const paymentMethod = channel !== "website" ? "chat" : methods.includes(body.payment) ? body.payment : methods[0];
  let orderNumber = "";
  for (let attempt = 0; attempt < 5 && !orderNumber; attempt++) {
    const candidate = String(randomInt(100000, 1000000));
    const inserted = await getPool().query(
      "INSERT INTO vf_site_orders (project_id,order_number,channel,currency,subtotal_minor,delivery_minor,total_minor,payment_method,customer,items,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11) ON CONFLICT (project_id,order_number) DO NOTHING RETURNING order_number",
      [found.id, candidate, channel, priced.currency, priced.subtotal, priced.delivery, priced.total, paymentMethod, JSON.stringify({ name: customer.name, phone: customer.phone, email: customer.email, address: priced.pickup ? "" : customer.address, pickup: priced.pickup }), JSON.stringify(priced.items), customer.note]
    );
    if (inserted.rowCount) orderNumber = candidate;
  }
  if (!orderNumber) return sendJson(res, 503, { ok: false, error: "The order could not be saved. Please try again." });
  const siteName = found.site.siteName;
  const emails = Promise.all([
    notify.notifyOwnerOfOrder({ ownerEmails: ownerEmails(found), siteName, order: priced, customer, orderNumber, channel }),
    channel === "website" ? notify.confirmOrderToCustomer({ siteName, replyTo: found.site.contact.email, customer, order: priced, orderNumber, store, paymentMethod }) : null
  ]).catch(() => null);
  keepAlive(emails);
  return sendJson(res, 201, {
    ok: true, orderNumber, total: priced.total, currency: priced.currency, paymentMethod,
    message: commerce.orderText(siteName, priced, customer) + "\nOrder number: #" + orderNumber
  });
}

function findForm(site, sectionId) {
  for (const page of site.pages || []) for (const s of page.sections || []) if (s.type === "form" && s.id === sectionId) return s;
  return null;
}
async function sendForm(req, res, body) {
  const found = await findSite(req, body.site);
  if (!found) return sendJson(res, 404, { ok: false, error: "This website is not available." });
  if (String(body.website || "")) return sendJson(res, 200, { ok: true });
  const form = findForm(found.site, String(body.sectionId || ""));
  if (!form) return sendJson(res, 404, { ok: false, error: "This form is no longer available. Please refresh the page." });
  if (await limited(req, "site-form", found.id, 6, 600)) return sendJson(res, 429, { ok: false, error: "Too many messages from this device. Please wait a few minutes." });
  const checked = commerce.checkSubmission(form.fields, body.data);
  if (checked.error) return sendJson(res, 400, { ok: false, error: checked.error });
  const inserted = await getPool().query("INSERT INTO vf_site_entries (project_id,kind,data) VALUES ($1,$2,$3::jsonb) RETURNING id", [found.id, form.formKind, JSON.stringify(checked.data)]);
  keepAlive(notify.notifyOwnerOfEntry({ ownerEmails: ownerEmails(found), siteName: found.site.siteName, kind: form.formKind, data: checked.data, entryId: inserted.rows[0].id }).catch(() => null));
  return sendJson(res, 201, { ok: true, message: form.successMessage || "Thank you — we've received your message and will get back to you soon." });
}

const STATUS_LABELS = { received: "Received", in_transit: "In transit", arrived: "Arrived at destination", out_for_delivery: "Out for delivery", delivered: "Delivered", on_hold: "On hold", returned: "Returned" };
async function track(req, res, query) {
  const found = await findSite(req, query.site);
  if (!found) return sendJson(res, 404, { ok: false, error: "This website is not available." });
  if (await limited(req, "site-track", found.id, 40, 600)) return sendJson(res, 429, { ok: false, error: "Too many searches. Please wait a few minutes." });
  const number = String(query.number || "").toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9-]{4,40}$/.test(number)) return sendJson(res, 400, { ok: false, error: "Enter a valid tracking number." });
  const q = await getPool().query("SELECT tracking_number,origin,destination,service,status,eta,events,updated_at FROM vf_site_shipments WHERE project_id=$1 AND tracking_number=$2", [found.id, number]);
  if (!q.rowCount) return sendJson(res, 404, { ok: false, error: "We couldn't find that tracking number. Check it and try again, or contact us." });
  const s = q.rows[0];
  return sendJson(res, 200, {
    ok: true,
    shipment: {
      trackingNumber: s.tracking_number, origin: s.origin, destination: s.destination, service: s.service,
      status: s.status, statusLabel: STATUS_LABELS[s.status] || s.status, eta: s.eta, updatedAt: s.updated_at,
      events: (Array.isArray(s.events) ? s.events : []).slice(-30).reverse()
    }
  });
}

module.exports = async function sitePublicHandler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    await ensureSiteSchema(getPool());
    if (req.method === "GET" && req.query && req.query.action === "track") return await track(req, res, req.query);
    if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
    if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
    const body = await readBody(req);
    if (body.action === "order") return await placeOrder(req, res, body);
    if (body.action === "form") return await sendForm(req, res, body);
    return sendJson(res, 400, { ok: false, error: "Unknown action." });
  } catch (error) {
    if (error.status === 413) return sendJson(res, 413, { ok: false, error: "Request too large." });
    console.error("[site-public]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "This service is temporarily unavailable. Please try again." });
  }
};
module.exports.STATUS_LABELS = STATUS_LABELS;
