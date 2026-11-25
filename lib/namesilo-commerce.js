"use strict";

const COMPLETE_TRANSFER_STATUSES = new Set(["transfer completed"]);
const US_STATE_CODES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AS GU MP PR VI".split(" "));\nconst CA_PROVINCE_CODES = new Set("AB BC MB NB NL NS NT NU ON PE QC SK YT".split(" "));\nconst FAILED_TRANSFER_STATUSES = new Set([
  "transfer rejected", "transfer timed out", "registry transfer request failed",
  "registrar rejected", "incorrect authorization code", "registry rejected",
  "domain transferred elsewhere", "user cancelled", "domain is locked",
  "domain is private", "domain has a pendingdelete status", "domain has a pendingtransfer status",
  "time out", "transfer price changed"
]);

function normalizeTransferStatus(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function classifyTransferStatus(value) {
  const status = normalizeTransferStatus(value);
  if (!status) return "unknown";
  if (COMPLETE_TRANSFER_STATUSES.has(status)) return "completed";
  if (FAILED_TRANSFER_STATUSES.has(status)) return "failed";
  return "processing";
}

function validateRegistrationContact(input = {}) {
  const clean = value => String(value || "").trim().replace(/\s+/g, " ");
  const contact = {
    firstName: clean(input.firstName), lastName: clean(input.lastName),
    address: clean(input.address), city: clean(input.city), state: clean(input.state),
    postalCode: clean(input.postalCode), country: clean(input.country).toUpperCase(),
    email: clean(input.email).toLowerCase(), phone: clean(input.phone)
  };
  const limits = { firstName: 32, lastName: 32, address: 128, city: 64, state: 64, postalCode: 16, country: 3, email: 128, phone: 32 };
  if (Object.entries(limits).some(([key, max]) => !contact[key] || contact[key].length > max)) return null;
  if (!/^[A-Z]{2,3}$/.test(contact.country)) return null;\n  if (contact.country === "US" && !US_STATE_CODES.has(contact.state.toUpperCase())) return null;\n  if (contact.country === "CA" && !CA_PROVINCE_CODES.has(contact.state.toUpperCase())) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) return null;
  if (!/^\+[1-9]\d{0,2}\.\d{4,14}$/.test(contact.phone)) return null;
  return contact;
}

function registrationOutcome(reply, expectedSupplierCents) {
  const code = Number(reply?.code);
  if (![300, 301, 302].includes(code)) return { registered: false, status: "failed" };
  const amount = reply?.order_amount == null || reply.order_amount === "" ? NaN : Number(reply.order_amount);
  const actualSupplierCents = Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
  const expected = Number(expectedSupplierCents);
  const priceReconciliation = actualSupplierCents == null || !Number.isSafeInteger(expected)
    ? "review_required" : actualSupplierCents === expected ? "matched" : "variance_review_required";
  return {
    registered: true, code, nameserverFallback: code === 301, contactFallback: code === 302,
    actualSupplierCents, expectedSupplierCents: Number.isSafeInteger(expected) ? expected : null,
    supplierPriceVarianceCents: actualSupplierCents == null || !Number.isSafeInteger(expected) ? null : actualSupplierCents - expected,
    priceReconciliation, needsReview: code === 302 || priceReconciliation !== "matched"
  };
}

module.exports = { normalizeTransferStatus, classifyTransferStatus, validateRegistrationContact, registrationOutcome };
