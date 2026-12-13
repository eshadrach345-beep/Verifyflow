"use strict";
// Emails for websites built with VerifyFlow: the owner hears about every new
// order or form entry, and a shopper who gives an email gets a confirmation in
// the website's own name (replies go to the owner).
const { createHash } = require("node:crypto");
const { htmlEscape, renderBrandedEmail, sendTransactionalEmail } = require("./email");
const { formatMoney } = require("./site-commerce");

const esc = htmlEscape;
function idem(kind, token) { return "vfsite-" + kind + "-" + createHash("sha256").update(kind + ":" + token).digest("hex").slice(0, 40); }
function validEmail(value) { return /^[^\s@<>"]{1,64}@[^\s@<>"]{1,100}\.[a-z]{2,24}$/i.test(String(value || "")); }
function senderAddress() {
  const configured = String(process.env.VERIFYFLOW_EMAIL_FROM || "");
  const m = configured.match(/<([^>]+)>/);
  const address = (m ? m[1] : configured).trim();
  return validEmail(address) ? address : "";
}
function displayName(name) { return String(name || "Website").replace(/[<>"\\\r\n,;:@]/g, "").trim().slice(0, 60) || "Website"; }
function dashboardUrl() {
  try { return require("./public-url").publicAppUrl() + "/website-builder"; } catch { return "https://www.verifyflow.live/website-builder"; }
}

function itemsTable(order) {
  const rows = order.items.map(item => {
    const opts = Object.entries(item.options || {}).map(([k, v]) => esc(k) + ": " + esc(v)).join(", ");
    return '<tr><td style="padding:9px 12px;border-bottom:1px solid #eee;font-size:14px">' + esc(item.qty) + " × " + esc(item.name) + (opts ? '<br><small style="color:#777">' + opts + "</small>" : "") +
      '</td><td align="right" style="padding:9px 12px;border-bottom:1px solid #eee;font-size:14px;font-weight:700;white-space:nowrap">' + esc(formatMoney(item.lineMinor, order.currency)) + "</td></tr>";
  }).join("");
  const total = (label, value, strong) => '<tr><td style="padding:8px 12px;font-size:14px' + (strong ? ";font-weight:800" : ";color:#555") + '">' + label + '</td><td align="right" style="padding:8px 12px;font-size:' + (strong ? "16px;font-weight:800" : "14px") + '">' + esc(formatMoney(value, order.currency)) + "</td></tr>";
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #eee;border-radius:10px;border-collapse:separate;margin:14px 0">' + rows +
    total("Subtotal", order.subtotal) + (order.delivery ? total("Delivery", order.delivery) : "") + total("Total", order.total, true) + "</table>";
}
function paymentHtml(store, method) {
  const c = store.checkout || {};
  if (method === "bank_transfer" && c.bankTransfer) {
    return "<p><b>How to pay:</b> transfer the total to<br>" + esc(c.bankName) + "<br>Account name: " + esc(c.accountName) + "<br>Account number: <b>" + esc(c.accountNumber) + "</b><br>Use your order number as the reference.</p>";
  }
  if (method === "payment_link" && c.paymentLink) return '<p><b>How to pay:</b> <a href="' + esc(c.paymentLink) + '">' + esc(c.paymentLinkLabel || "Pay online") + "</a> and enter the total shown above.</p>";
  if (method === "pickup") return "<p><b>Payment:</b> pay when you collect your order" + (c.pickupAddress ? " at " + esc(c.pickupAddress) : "") + ".</p>";
  return "<p><b>Payment:</b> pay on delivery.</p>";
}

async function notifyOwnerOfOrder({ ownerEmails, siteName, order, customer, orderNumber, channel }) {
  const details = [
    { label: "Order", value: "#" + orderNumber }, { label: "Channel", value: channel === "website" ? "Website checkout" : channel === "whatsapp" ? "WhatsApp" : "Telegram" },
    { label: "Customer", value: customer.name }, { label: "Phone", value: customer.phone }, { label: "Email", value: customer.email },
    { label: "Delivery", value: order.pickup ? "Pickup" : customer.address }, { label: "Total", value: formatMoney(order.total, order.currency) }
  ];
  const message = renderBrandedEmail({
    preheader: "New order #" + orderNumber + " on " + siteName,
    title: "New order on " + siteName,
    paragraphs: ["You have a new order. Here is what was ordered:", itemsTable(order) + (customer.note ? "<p><b>Customer note:</b> " + esc(customer.note) + "</p>" : "")],
    details,
    cta: { label: "Open orders", url: dashboardUrl() + "#orders" },
    note: "Contact the customer to confirm the order. You can update its status from your Website Builder dashboard."
  });
  await Promise.all(ownerEmails.filter(validEmail).map(to => sendTransactionalEmail({ to, subject: "New order #" + orderNumber + " — " + siteName, html: message.html, text: message.text, idempotencyKey: idem("order-owner", orderNumber + ":" + to) }).catch(() => null)));
}

async function confirmOrderToCustomer({ siteName, replyTo, customer, order, orderNumber, store, paymentMethod }) {
  if (!validEmail(customer.email)) return;
  const apiKey = String(process.env.RESEND_API_KEY || ""), address = senderAddress();
  if (!apiKey || !address) return;
  const html = '<!DOCTYPE html><html><body style="margin:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#222"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px"><tr><td style="padding:28px">' +
    '<h1 style="margin:0 0 6px;font-size:22px">Thank you for your order</h1><p style="margin:0 0 16px;color:#555">' + esc(siteName) + " has received order <b>#" + esc(orderNumber) + "</b>.</p>" +
    itemsTable(order) + paymentHtml(store, paymentMethod) +
    '<p style="color:#555">' + esc(siteName) + " will contact you to confirm" + (order.pickup ? " when your order is ready." : " delivery.") + "</p>" +
    '<p style="margin-top:22px;font-size:12px;color:#888">This website was built with VerifyFlow. Questions about your order? Reply to this email to reach ' + esc(siteName) + ".</p>" +
    "</td></tr></table></td></tr></table></body></html>";
  const text = "Thank you for your order #" + orderNumber + " from " + siteName + ".\nTotal: " + formatMoney(order.total, order.currency) + "\n" + siteName + " will contact you to confirm.";
  const body = { from: displayName(siteName) + " <" + address + ">", to: [customer.email], subject: "Your order #" + orderNumber + " — " + siteName, html, text };
  if (validEmail(replyTo)) body.reply_to = replyTo;
  await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(12000),
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json", "Idempotency-Key": idem("order-customer", orderNumber + ":" + customer.email) },
    body: JSON.stringify(body)
  }).catch(() => null);
}

async function notifyOwnerOfEntry({ ownerEmails, siteName, kind, data, entryId }) {
  const label = { contact: "message", quote: "quote request", booking: "booking request", application: "application", newsletter: "newsletter sign-up", reservation: "reservation request" }[kind] || "message";
  const message = renderBrandedEmail({
    preheader: "New " + label + " from " + siteName,
    title: "New " + label + " on " + siteName,
    paragraphs: ["Someone filled in the form on your website:"],
    details: Object.entries(data).map(([k, v]) => ({ label: k, value: String(v).slice(0, 500) })),
    cta: { label: "Open inbox", url: dashboardUrl() + "#inbox" },
    note: "Reply to the visitor using the phone number or email they gave."
  });
  await Promise.all(ownerEmails.filter(validEmail).map(to => sendTransactionalEmail({ to, subject: "New " + label + " — " + siteName, html: message.html, text: message.text, idempotencyKey: idem("entry", entryId + ":" + to) }).catch(() => null)));
}

module.exports = { notifyOwnerOfOrder, confirmOrderToCustomer, notifyOwnerOfEntry, validEmail };
