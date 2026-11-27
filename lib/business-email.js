"use strict";

const { createCipheriv, createDecipheriv, hkdfSync, randomBytes } = require("node:crypto");
const dns = require("node:dns").promises;
const { getPool } = require("./auth");
const openprovider = require("./openprovider");
const namesilo = require("./namesilo");
const businessEmailDomain = require("./business-email-domain");

function validDateOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function isBusinessEmailPaymentVerified(row = {}) {
  return row.payment_status === "paid" && Boolean(row.verified_at) &&
    ["squad", "nowpayments", "wallet"].includes(String(row.payment_provider || "").toLowerCase()) &&
    !["failed", "refunded"].includes(String(row.order_status || ""));
}

function encryptionKey() {
  const secret = String(process.env.BUSINESS_EMAIL_ENCRYPTION_KEY || "").trim();
  if (secret.length < 32) {
    const error = new Error("Mailbox password encryption is not configured.");
    error.code = "BUSINESS_EMAIL_ENCRYPTION_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  return Buffer.from(hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from("verifyflow-business-email", "utf8"),
    Buffer.from("mailbox-passwords-v1", "utf8"),
    32
  ));
}

function domainVerificationKey() {
  const secret = String(process.env.BUSINESS_EMAIL_ENCRYPTION_KEY || "").trim();
  if (secret.length < 32) {
    const error = new Error("Domain verification is not configured.");
    error.code = "BUSINESS_EMAIL_ENCRYPTION_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  return Buffer.from(hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from("verifyflow-business-email", "utf8"),
    Buffer.from("domain-verification-v1", "utf8"),
    32
  ));
}

function encryptPassword(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64")
  };
}

function decryptPassword(record) {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(record.password_iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.password_auth_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.password_ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}

function webmailUrl() {
  const raw = String(process.env.NEXT_PUBLIC_WEBMAIL_URL || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password ||
        url.hostname.toLowerCase() !== "mail.verifyflow.us.ci") return "";
    return url.toString().replace(/\/$/, "");
  } catch { return ""; }
}

function pricePerMailboxMinor() {
  const raw = String(process.env.OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR || "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function mailboxPriceQuote(quantity, baseUnitPriceMinor = pricePerMailboxMinor()) {
  const count = Number(quantity);
  if (!Number.isSafeInteger(count) || count < 1 || count > 10 ||
      !Number.isSafeInteger(baseUnitPriceMinor) || baseUnitPriceMinor <= 0) return null;
  const discountPercent = count >= 10 ? 15 : count >= 5 ? 10 : count >= 2 ? 5 : 0;
  const unitPriceMinor = Math.round(baseUnitPriceMinor * (100 - discountPercent) / 100);
  const subtotalMinor = baseUnitPriceMinor * count;
  const totalMinor = unitPriceMinor * count;
  return {
    quantity: count,
    baseUnitPriceMinor,
    unitPriceMinor,
    discountPercent,
    subtotalMinor,
    discountMinor: subtotalMinor - totalMinor,
    totalMinor
  };
}

function liveTestConfirmed() {
  return process.env.VERIFYFLOW_BUSINESS_EMAIL_LIVE_TEST_CONFIRMED === "true";
}

// Checkout remains available with secure manual fallback. When supplier and
// DNS configuration is present, the fulfilment worker attempts Openprovider
// provisioning first; any failure is kept in the paid admin queue for the owner.
function manualCheckoutConfigured() {
  try {
    encryptionKey();
    return process.env.VERIFYFLOW_BUSINESS_EMAIL_ENABLED === "true" &&
      Boolean(pricePerMailboxMinor());
  } catch {
    return false;
  }
}

function dnsAutomationConfigured() {
  return namesilo.configured() &&
    typeof namesilo.listDnsRecords === "function" &&
    typeof namesilo.addDnsRecord === "function";
}

function fulfilmentConfigured() {
  try {
    openprovider.configuration();
    openprovider.baseUrl();
    encryptionKey();
    return process.env.VERIFYFLOW_BUSINESS_EMAIL_ENABLED === "true" &&
      Boolean(webmailUrl()) && Boolean(pricePerMailboxMinor());
  } catch {
    return false;
  }
}

function registeredDomainParts(domain, tld) {
  const value = String(domain || "").trim().toLowerCase().replace(/\.$/, "");
  const suffix = String(tld || "").trim().toLowerCase().replace(/^\./, "");
  if (!suffix || !value.endsWith("." + suffix)) {
    const error = new Error("The registered domain extension could not be verified.");
    error.code = "BUSINESS_EMAIL_DOMAIN_EXTENSION_UNVERIFIED";
    error.status = 409;
    throw error;
  }
  const name = value.slice(0, -(suffix.length + 1));
  if (!name || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) ||
      !/^(?:[a-z0-9-]{1,63}\.)*[a-z0-9-]{2,63}$/.test(suffix)) {
    const error = new Error("The registered domain is not supported for Business Email.");
    error.code = "BUSINESS_EMAIL_INVALID_DOMAIN";
    error.status = 400;
    throw error;
  }
  return { name, extension: suffix };
}

async function listOwnedDomains(userId) {
  const result = await getPool().query(
    "SELECT o.id AS order_id, o.status AS order_status, o.supplier_order_id, " +
    "COALESCE(o.metadata#>>'{fulfilment,serviceData,domain}', o.metadata#>>'{checkout,productSnapshot,domain}') AS domain, " +
    "o.metadata#>>'{checkout,productSnapshot,tld}' AS tld, " +
    "o.metadata#>>'{checkout,productSnapshot,years}' AS years, " +
    "o.metadata#>>'{fulfilment,serviceData,registrantEmail}' AS registrant_email " +
    "FROM vf_orders o WHERE o.user_id=$1 AND o.provider='namesilo' AND o.product_type='domain_registration' " +
    "AND o.status IN ('completed','processing') AND o.supplier_order_id IS NOT NULL " +
    "AND o.metadata#>>'{fulfilment,serviceData,registered}'='true' " +
    "ORDER BY o.updated_at DESC",
    [userId]
  );
  const seen = new Set();
  return result.rows.flatMap(row => {
    const domain = String(row.domain || "").toLowerCase();
    const tld = String(row.tld || "");
    if (!domain || !tld || seen.has(domain)) return [];
    try { registeredDomainParts(domain, tld); }
    catch { return []; }
    seen.add(domain);
    return [{
      orderId: row.order_id,
      domain,
      tld: tld.startsWith(".") ? tld : "." + tld,
      years: Number(row.years || 1),
      status: row.order_status,
      registrantEmail: row.registrant_email || ""
    }];
  });
}

function normalizeMailboxSelections(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 10) {
    const error = new Error("Choose between 1 and 10 separate mailboxes.");
    error.code = "BUSINESS_EMAIL_INVALID_QUANTITY";
    error.status = 400;
    throw error;
  }
  const used = new Set();
  return input.map((item, index) => {
    const prefix = String(item?.prefix || "").trim().toLowerCase();
    const displayName = String(item?.displayName || "").trim().replace(/\s+/g, " ");
    const password = String(item?.password || "");
    if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(prefix) || prefix.includes("..")) {
      const error = new Error("Mailbox " + (index + 1) + " has an invalid address prefix.");
      error.code = "BUSINESS_EMAIL_INVALID_PREFIX";
      error.status = 400;
      throw error;
    }
    if (used.has(prefix)) {
      const error = new Error("Each mailbox must have a different address prefix.");
      error.code = "BUSINESS_EMAIL_DUPLICATE_PREFIX";
      error.status = 400;
      throw error;
    }
    used.add(prefix);
    if (displayName.length < 2 || displayName.length > 80) {
      const error = new Error("Enter a display name between 2 and 80 characters for each mailbox.");
      error.code = "BUSINESS_EMAIL_INVALID_NAME";
      error.status = 400;
      throw error;
    }
    if (password.length < 12 || password.length > 128 || /\s/.test(password) ||
        !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) ||
        !/[^A-Za-z0-9]/.test(password)) {
      const error = new Error("Each mailbox password must be at least 12 characters and include uppercase, lowercase, a number and a symbol, with no spaces.");
      error.code = "BUSINESS_EMAIL_WEAK_PASSWORD";
      error.status = 400;
      throw error;
    }
    return { prefix, displayName, password };
  });
}

async function externalDomainsSchemaReady() {
  try {
    const result = await getPool().query(
      "SELECT version FROM vf_schema_migrations WHERE version=$1 LIMIT 1",
      ["035_business_email_external_domains"]
    );
    return result.rowCount > 0;
  } catch {
    return false;
  }
}

async function quoteBusinessEmail({ userId, domain, mailboxes, domainVerificationToken, authorizeNameSiloDns = false }) {
  const normalizedDomain = businessEmailDomain.normalizeDomain(domain);
  const registered = await listOwnedDomains(userId);
  const owned = registered.find(item => item.domain === normalizedDomain);
  let parts;
  if (owned) {
    parts = registeredDomainParts(owned.domain, owned.tld);
  } else {
    if (!await externalDomainsSchemaReady()) {
      const error = new Error("Existing-domain email setup is being prepared. Please try again after the domain setup update is complete.");
      error.code = "BUSINESS_EMAIL_EXTERNAL_DOMAIN_SCHEMA_NOT_READY";
      error.status = 503;
      throw error;
    }
    await businessEmailDomain.verifyDomainDns({
      userId,
      domain: normalizedDomain,
      token: domainVerificationToken,
      key: domainVerificationKey()
    });
    parts = businessEmailDomain.splitDomain(normalizedDomain);
  }
  const effectiveDomain = owned ? owned.domain : normalizedDomain;
  const dnsMode = owned && authorizeNameSiloDns === true ? "automatic" : "manual";
  const selections = normalizeMailboxSelections(mailboxes);
  const requestedAddresses = selections.map(item => item.prefix + "@" + effectiveDomain);
  const existingAddresses = await getPool().query(
    "SELECT email_address FROM vf_business_email_mailboxes WHERE domain=$1 AND email_address=ANY($2::text[]) LIMIT 1",
    [effectiveDomain, requestedAddresses]
  );
  if (existingAddresses.rowCount) {
    const error = new Error("One or more selected mailbox addresses already exist for this domain. Choose different prefixes.");
    error.code = "BUSINESS_EMAIL_MAILBOX_EXISTS";
    error.status = 409;
    throw error;
  }
  const unitPrice = pricePerMailboxMinor();
  if (!unitPrice) {
    const error = new Error("Business Email pricing is not configured yet. Please try again later.");
    error.code = "OPENPROVIDER_PRICING_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  const priceQuote = mailboxPriceQuote(selections.length, unitPrice);
  const salePriceCents = priceQuote?.totalMinor;
  if (!Number.isSafeInteger(salePriceCents) || salePriceCents <= 0) {
    const error = new Error("The Business Email price could not be calculated.");
    error.code = "BUSINESS_EMAIL_PRICE_INVALID";
    error.status = 503;
    throw error;
  }
  return {
    provider: "openprovider",
    productName: "Business Email · " + effectiveDomain + " · " + selections.length + (selections.length === 1 ? " mailbox" : " mailboxes"),
    salePriceCents,
    pricing: priceQuote,
    supplierPriceCents: null,
    supplierCurrency: "USD",
    domainOrderId: owned ? owned.orderId : null,
    mailboxes: selections,
    supplierInput: {
      domain: effectiveDomain,
      domainName: parts.name,
      domainExtension: parts.extension,
      quantity: selections.length,
      periodMonths: 1,
      domainOrderId: owned ? owned.orderId : null,
      domainSource: owned ? "verifyflow" : "external",
      dnsMode
    },
    productSnapshot: {
      platform: "Business Email",
      domain: effectiveDomain,
      domainOrderId: owned ? owned.orderId : null,
      domainSource: owned ? "verifyflow" : "external",
      dnsMode,
      quantity: selections.length,
      periodMonths: 1,
      retailUnitPriceCents: unitPrice,
      discountedUnitPriceCents: priceQuote.unitPriceMinor,
      discountPercent: priceQuote.discountPercent,
      subtotalCents: priceQuote.subtotalMinor,
      discountCents: priceQuote.discountMinor,
      totalCents: priceQuote.totalMinor,
      mailboxAddresses: selections.map(item => item.prefix + "@" + effectiveDomain)
    }
  };
}
async function persistCheckoutSelection(client, { userId, orderId, quote }) {
  const input = quote?.supplierInput || {};
  const parts = { name: input.domainName, extension: input.domainExtension };
  if (!input.domain || !parts.name || !parts.extension || !Array.isArray(quote.mailboxes) ||
      quote.mailboxes.length !== Number(input.quantity)) {
    const error = new Error("The Business Email checkout selection is incomplete.");
    error.code = "BUSINESS_EMAIL_CHECKOUT_INVALID";
    throw error;
  }
  const subscription = await client.query(
    "INSERT INTO vf_business_email_subscriptions " +
    "(order_id,user_id,domain_order_id,domain,domain_name,domain_extension,mailbox_quantity,period_months) " +
    "VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
    [orderId, userId, input.domainOrderId, input.domain, parts.name, parts.extension, quote.mailboxes.length, input.periodMonths || 1]
  );
  const subscriptionId = subscription.rows[0].id;
  for (const mailbox of quote.mailboxes) {
    const encrypted = encryptPassword(mailbox.password);
    const emailAddress = mailbox.prefix + "@" + input.domain;
    await client.query(
      "INSERT INTO vf_business_email_mailboxes " +
      "(subscription_id,order_id,user_id,domain,local_part,email_address,display_name,password_ciphertext,password_iv,password_auth_tag) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [subscriptionId, orderId, userId, input.domain, mailbox.prefix, emailAddress, mailbox.displayName,
        encrypted.ciphertext, encrypted.iv, encrypted.authTag]
    );
  }
  return subscriptionId;
}

function extractDomainRows(data) {
  if (Array.isArray(data)) return data;
  for (const key of ["results", "domains", "items", "result"]) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  if (data?.domain && typeof data.domain === "object") return [data];
  return [];
}

function domainIsListed(data, domain, parts) {
  return extractDomainRows(data).some(row => {
    const object = row?.domain && typeof row.domain === "object" ? row.domain : row;
    const name = String(object?.name || "").toLowerCase();
    const extension = String(object?.extension || "").replace(/^\./, "").toLowerCase();
    return name === parts.name.toLowerCase() && extension === parts.extension.toLowerCase();
  });
}

async function persistSubscriptionPatch(client, subscriptionId, patch) {
  const fields = [];
  const values = [subscriptionId];
  for (const [column, value] of Object.entries(patch)) {
    values.push(value);
    fields.push(column + "=$" + values.length);
  }
  if (!fields.length) return;
  fields.push("updated_at=NOW()");
  await client.query(
    "UPDATE vf_business_email_subscriptions SET " + fields.join(",") + " WHERE id=$1",
    values
  );
}

async function markSubscriptionReview(subscriptionId, code, message) {
  await getPool().query(
    "UPDATE vf_business_email_subscriptions SET status='manual_review',last_error_code=$2,last_error_message=$3,updated_at=NOW() WHERE id=$1",
    [subscriptionId, String(code || "BUSINESS_EMAIL_REVIEW").slice(0, 100), String(message || "Supplier provisioning requires reconciliation.").slice(0, 500)]
  );
  await getPool().query(
    "UPDATE vf_orders SET status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() " +
    "WHERE id=(SELECT order_id FROM vf_business_email_subscriptions WHERE id=$1)",
    [subscriptionId, JSON.stringify({ status: "manual_review", dnsStatus: "manual_review", lastErrorCode: String(code || "BUSINESS_EMAIL_REVIEW") })]
  );
}

function isUncertain(error) {
  return Boolean(error?.outcomeUnknown) ||
    ["OPENPROVIDER_TIMEOUT", "OPENPROVIDER_NETWORK_ERROR"].includes(String(error?.code || ""));
}

function safeSupplierData(data) {
  if (!data || typeof data !== "object") return {};
  const copy = { ...data };
  for (const key of ["password", "private_key", "token", "auth_token"]) delete copy[key];
  return copy;
}

function normalizeSeatOrderResponse(data) {
  const response = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  if (response.success === false) {
    const error = new Error("Openprovider did not accept the mailbox seat order.");
    error.code = "OPENPROVIDER_SEAT_ORDER_REJECTED";
    error.responseReceived = true;
    throw error;
  }
  const rawId = response.id == null ? "" : String(response.id);
  const orderId = rawId && /^\d{1,20}$/.test(rawId) ? rawId : null;
  if ((rawId && !orderId) || (response.success !== true && !orderId)) {
    const error = new Error("Openprovider did not clearly confirm the mailbox seat order.");
    error.code = "OPENPROVIDER_SEAT_ORDER_RESPONSE_UNCLEAR";
    error.outcomeUnknown = true;
    throw error;
  }
  const quota = response.quota == null || response.quota === "" ? null : Number(response.quota);
  return {
    id: orderId,
    quota: Number.isSafeInteger(quota) && quota > 0 ? quota : null,
    expiresAt: validDateOrNull(response.expired_at)
  };
}

function normalizeDkim(data, domain) {
  const rows = [
    ...(Array.isArray(data?.dkim_record) ? data.dkim_record : data?.dkim_record ? [data.dkim_record] : []),
    ...(data?.txt_record && typeof data.txt_record === "object" ? [data.txt_record] : [])
  ];
  const seen = new Set();
  return rows.map(record => {
    const name = String(record?.name || record?.host || "").trim().replace(/\.$/, "");
    const type = String(record?.record_type || record?.type || "TXT").toUpperCase();
    const value = String(record?.value || "").trim();
    if (!name || !value || !["TXT", "CNAME"].includes(type)) return null;
    const host = name.toLowerCase().endsWith("." + domain.toLowerCase())
      ? name.slice(0, -(domain.length + 1)) : name;
    const normalized = { host: host || "@", type, value };
    const key = JSON.stringify([normalized.host.toLowerCase(), type, value]);
    if (seen.has(key)) return null;
    seen.add(key);
    return normalized;
  }).filter(Boolean);
}

function recordHost(record, domain) {
  const raw = String(record?.host || "@").trim().replace(/\.$/, "");
  if (!raw || raw === "@" || raw.toLowerCase() === domain.toLowerCase()) return "@";
  return raw.toLowerCase().endsWith("." + domain.toLowerCase())
    ? raw.slice(0, -(domain.length + 1)).replace(/\.$/, "") || "@"
    : raw;
}

function recordType(record) {
  return String(record?.type || record?.rrtype || "").toUpperCase();
}

function recordValue(record) {
  return String(record?.value || record?.rrvalue || "").trim().replace(/\.$/, "").toLowerCase();
}

async function configureNameSiloDns(domain, dkimRecords) {
  if (!namesilo.configured() || typeof namesilo.listDnsRecords !== "function" || typeof namesilo.addDnsRecord !== "function") {
    const error = new Error("NameSilo DNS management is not configured.");
    error.code = "NAMESILO_DNS_NOT_CONFIGURED";
    throw error;
  }
  const listing = await namesilo.listDnsRecords(domain);
  const records = Array.isArray(listing?.resource_record) ? listing.resource_record : [];
  const add = async ({ type, host, value, priority = null }) => {
    await namesilo.addDnsRecord({ domain, type, host, value, priority, ttl: 3600 });
  };
  const apexMx = records.filter(row => recordType(row) === "MX" && recordHost(row, domain) === "@");
  const expectedMx = apexMx.find(row => recordValue(row) === "mail.op-email.eu");
  if (apexMx.length && !expectedMx) {
    const error = new Error("The domain already has different MX records. Existing mail routing was left unchanged.");
    error.code = "BUSINESS_EMAIL_MX_CONFLICT";
    throw error;
  }
  if (!expectedMx) await add({ type: "MX", host: "@", value: "mail.op-email.eu", priority: 10 });

  for (const host of ["autodiscover", "autoconfig"]) {
    const existing = records.filter(row => recordType(row) === "CNAME" && recordHost(row, domain) === host);
    if (existing.some(row => recordValue(row) === "mail.op-email.eu")) continue;
    if (existing.length) {
      const error = new Error("An existing " + host + " CNAME points elsewhere. Existing DNS was left unchanged.");
      error.code = "BUSINESS_EMAIL_CNAME_CONFLICT";
      throw error;
    }
    await add({ type: "CNAME", host, value: "mail.op-email.eu" });
  }

  const apexTxt = records.filter(row => recordType(row) === "TXT" && recordHost(row, domain) === "@");
  const spf = apexTxt.filter(row => /^v=spf1\b/i.test(String(row.value || "")));
  const expectedSpf = "v=spf1 mx a -all";
  if (spf.length && !spf.some(row => String(row.value || "").trim() === expectedSpf)) {
    const error = new Error("The domain already has an SPF policy. It was left unchanged to avoid breaking existing mail delivery.");
    error.code = "BUSINESS_EMAIL_SPF_CONFLICT";
    throw error;
  }
  if (!spf.length) await add({ type: "TXT", host: "@", value: expectedSpf });

  for (const dkim of dkimRecords) {
    const matches = records.filter(row => recordType(row) === dkim.type && recordHost(row, domain) === dkim.host);
    if (matches.some(row => String(row.value || "").trim() === dkim.value)) continue;
    if (matches.length) {
      const error = new Error("An existing DKIM record conflicts with the Openprovider record. Existing DNS was left unchanged.");
      error.code = "BUSINESS_EMAIL_DKIM_CONFLICT";
      throw error;
    }
    await add({ type: dkim.type, host: dkim.host, value: dkim.value });
  }
  return true;
}

async function provisionBusinessEmailOrder(orderId) {
  const pool = getPool();
  const found = await pool.query(
    "SELECT s.*,o.user_id,o.status AS order_status,o.metadata AS order_metadata,p.status AS payment_status,p.provider AS payment_provider,p.verified_at " +
    "FROM vf_business_email_subscriptions s JOIN vf_orders o ON o.id=s.order_id " +
    "LEFT JOIN LATERAL (SELECT status,provider,verified_at FROM vf_payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
    "WHERE s.order_id=$1 LIMIT 1",
    [orderId]
  );
  if (!found.rowCount) {
    const error = new Error("Business Email subscription record was not found.");
    error.code = "BUSINESS_EMAIL_SUBSCRIPTION_NOT_FOUND";
    throw error;
  }
  const subscription = found.rows[0];
  if (!isBusinessEmailPaymentVerified(subscription)) {
    const error = new Error("Business Email provisioning requires a confirmed external payment.");
    error.code = "BUSINESS_EMAIL_PAYMENT_NOT_VERIFIED";
    error.status = 409;
    throw error;
  }
  if (subscription.status === "active" || subscription.status === "dns_pending") {
    return { supplierOrderId: subscription.domain, status: subscription.status === "active" ? "active" : "dns_pending",
      chargedPriceCents: null, supplierData: { domain: subscription.domain, dnsStatus: subscription.dns_status } };
  }
  if (subscription.status === "manual_review") {
    const error = new Error("This Business Email order requires manual supplier reconciliation.");
    error.code = "BUSINESS_EMAIL_RECONCILIATION_REQUIRED";
    throw error;
  }

  const mailboxResult = await pool.query(
    "SELECT * FROM vf_business_email_mailboxes WHERE subscription_id=$1 ORDER BY created_at,id",
    [subscription.id]
  );
  const mailboxes = mailboxResult.rows;
  if (mailboxes.length !== Number(subscription.mailbox_quantity)) {
    const error = new Error("Saved mailbox count does not match the paid quantity.");
    error.code = "BUSINESS_EMAIL_MAILBOX_COUNT_MISMATCH";
    throw error;
  }
  const parts = { name: subscription.domain_name, extension: subscription.domain_extension };
  const fullName = subscription.domain;
  let alreadyPresent = false;
  try {
    // Read-only inventory check before purchasing supplier mailbox seats.
    const inventory = await openprovider.listDomains({ limit: 100, maxPages: 2000 });
    alreadyPresent = domainIsListed(inventory, fullName, parts);
  } catch (error) {
    await markSubscriptionReview(
      subscription.id,
      error.code || "OPENPROVIDER_DOMAIN_INVENTORY_UNAVAILABLE",
      "Openprovider Mailcow domain inventory could not be read. No mailbox seats were purchased."
    );
    throw error;
  }
  await pool.query(
    "UPDATE vf_business_email_subscriptions SET status='provisioning',updated_at=NOW() WHERE id=$1 AND status='pending'",
    [subscription.id]
  );

  const latest = await pool.query("SELECT seats_status FROM vf_business_email_subscriptions WHERE id=$1", [subscription.id]);
  const seatsStatus = latest.rows[0]?.seats_status;
  if (seatsStatus === "pending") {
    await pool.query(
      "UPDATE vf_business_email_subscriptions SET seats_status='submitting',updated_at=NOW() WHERE id=$1 AND seats_status='pending'",
      [subscription.id]
    );
    let seatOrder;
    let seatOrderInfo;
    try {
      seatOrder = await openprovider.createMailboxSeats(Number(subscription.mailbox_quantity), String(subscription.period_months || 1));
      seatOrderInfo = normalizeSeatOrderResponse(seatOrder);
    } catch (error) {
      const state = isUncertain(error) ? "unknown" : "failed";
      await pool.query(
        "UPDATE vf_business_email_subscriptions SET seats_status=$2,status='manual_review',last_error_code=$3,last_error_message=$4,updated_at=NOW() WHERE id=$1",
        [subscription.id, state, error.code || "OPENPROVIDER_SEAT_ORDER_FAILED", String(error.message || "").slice(0, 500)]
      );
      throw error;
    }
    await pool.query(
      "UPDATE vf_business_email_subscriptions SET seats_status='ordered',seat_order_id=$2,seat_quota=$3,seat_expires_at=$4,updated_at=NOW() WHERE id=$1",
      [subscription.id, seatOrderInfo.id, seatOrderInfo.quota, seatOrderInfo.expiresAt]
    );
  } else if (seatsStatus !== "ordered") {
    await markSubscriptionReview(subscription.id, "OPENPROVIDER_SEAT_ORDER_RECONCILIATION_REQUIRED", "The seat purchase may already have been submitted. It was not repeated.");
    const error = new Error("Mailbox seat purchase requires reconciliation before continuing.");
    error.code = "BUSINESS_EMAIL_RECONCILIATION_REQUIRED";
    throw error;
  }

  // The read-only inventory was checked before supplier seats were purchased.
  // An uncertain domain-create outcome is still reconciled before any retry.
  if (["pending", "unknown"].includes(subscription.domain_status)) {
    if (!alreadyPresent) {
      try {
        const created = await openprovider.addDomain({ domain: parts, description: "VerifyFlow customer domain" });
        if (created?.success === false) {
          await markSubscriptionReview(subscription.id, "OPENPROVIDER_DOMAIN_CREATE_REJECTED", "Openprovider did not accept the domain.");
          throw Object.assign(new Error("Openprovider did not accept the domain."), { code: "OPENPROVIDER_DOMAIN_CREATE_REJECTED" });
        }
      } catch (error) {
        if (isUncertain(error)) {
          try {
            const refreshed = await openprovider.listDomains({ limit: 100, maxPages: 2000 });
            if (!domainIsListed(refreshed, fullName, parts)) {
              await markSubscriptionReview(subscription.id, error.code, "Domain creation outcome is uncertain; no duplicate domain request was sent.");
              throw error;
            }
          } catch (lookupError) {
            await markSubscriptionReview(subscription.id, lookupError.code || error.code, "Domain creation outcome could not be reconciled.");
            throw lookupError;
          }
        } else {
          await markSubscriptionReview(subscription.id, error.code, "Openprovider rejected domain creation.");
          throw error;
        }
      }
    }
    await pool.query(
      "UPDATE vf_business_email_subscriptions SET domain_status=$2,updated_at=NOW() WHERE id=$1",
      [subscription.id, alreadyPresent ? "existing" : "created"]
    );
  }

  for (const mailbox of mailboxes) {
    if (mailbox.status === "active") continue;
    if (mailbox.status !== "pending") {
      await markSubscriptionReview(subscription.id, "OPENPROVIDER_MAILBOX_RECONCILIATION_REQUIRED", "A mailbox assignment may already have been submitted. It was not repeated.");
      const error = new Error("Mailbox assignment requires reconciliation before continuing.");
      error.code = "BUSINESS_EMAIL_RECONCILIATION_REQUIRED";
      throw error;
    }
    const claim = await pool.query(
      "UPDATE vf_business_email_mailboxes SET status='assigning',updated_at=NOW() WHERE id=$1 AND status='pending' RETURNING id",
      [mailbox.id]
    );
    if (!claim.rowCount) {
      await markSubscriptionReview(subscription.id, "OPENPROVIDER_MAILBOX_CLAIM_LOST", "A mailbox assignment was already claimed by another worker.");
      const error = new Error("Mailbox assignment is already being processed.");
      error.code = "BUSINESS_EMAIL_RECONCILIATION_REQUIRED";
      throw error;
    }
    let assigned;
    try {
      assigned = await openprovider.assignMailbox({
        domain: parts,
        mailbox: mailbox.local_part,
        name: mailbox.display_name,
        password: decryptPassword(mailbox),
        resetPassword: false,
        subscriptionPeriod: String(subscription.period_months || 1)
      });
      if (!assigned || assigned.success === false || !/^\d{1,20}$/.test(String(assigned.id ?? ""))) {
        const error = new Error("Openprovider did not return a confirmed mailbox order ID.");
        error.code = "OPENPROVIDER_MAILBOX_RESPONSE_UNCLEAR";
        error.outcomeUnknown = true;
        throw error;
      }
    } catch (error) {
      await pool.query(
        "UPDATE vf_business_email_mailboxes SET status='unknown',last_error_code=$2,updated_at=NOW() WHERE id=$1",
        [mailbox.id, String(error.code || "OPENPROVIDER_MAILBOX_ASSIGN_UNKNOWN").slice(0, 100)]
      );
      await markSubscriptionReview(subscription.id, error.code, "Mailbox assignment outcome is uncertain. It was not sent again.");
      throw error;
    }
    await pool.query(
      "UPDATE vf_business_email_mailboxes SET status='active',provider_order_id=$2,quota_mb=$3,expires_at=$4,supplier_response=$5::jsonb,updated_at=NOW() WHERE id=$1",
      [mailbox.id, String(assigned.id), Number.isFinite(Number(assigned.quota)) ? Number(assigned.quota) : null,
        validDateOrNull(assigned.expired_at), JSON.stringify(safeSupplierData(assigned))]
    );
  }

  let dkimRecords;
  try {
    const dkim = await openprovider.getDkim(parts);
    dkimRecords = normalizeDkim(dkim, fullName);
    if (!dkimRecords.length) throw Object.assign(new Error("Openprovider did not return usable DKIM DNS records."), { code: "OPENPROVIDER_DKIM_MISSING" });
    await pool.query("UPDATE vf_business_email_subscriptions SET dkim_records=$2::jsonb,updated_at=NOW() WHERE id=$1",
      [subscription.id, JSON.stringify(dkimRecords)]);
  } catch (error) {
    await markSubscriptionReview(subscription.id, error.code || "OPENPROVIDER_DKIM_FAILED", "DKIM details could not be verified.");
    throw error;
  }

  const requestedDnsMode = subscription.order_metadata?.checkout?.supplierInput?.dnsMode;
  const dnsMode = subscription.domain_order_id && requestedDnsMode === "automatic" ? "automatic" : "manual";
  let dnsStatus = "manual_review";
  let dnsWarning = null;
  if (dnsMode === "automatic") {
    try {
      await configureNameSiloDns(fullName, dkimRecords);
      dnsStatus = "propagating";
    } catch (error) {
      // A DNS conflict must never stop already-created mailboxes from being delivered.
      // Preserve existing DNS and give the customer the records for manual setup.
      dnsWarning = {
        code: String(error.code || "NAMESILO_DNS_FAILED").slice(0, 100),
        message: String(error.message || "DNS records need to be added manually.").slice(0, 500)
      };
    }
  }

  const refreshedMailboxes = await pool.query(
    "SELECT id,email_address,display_name,quota_mb,expires_at,status,provider_order_id FROM vf_business_email_mailboxes WHERE subscription_id=$1 ORDER BY created_at,id",
    [subscription.id]
  );
  const serviceData = {
    domain: fullName,
    status: "dns_pending",
    dnsStatus,
    dnsMode,
    dnsRecords: businessEmailDomain.buildDnsRecords(dkimRecords),
    dnsWarning,
    webmailUrl: webmailUrl(),
    mailboxes: refreshedMailboxes.rows.map(row => ({
      mailboxId: row.id,
      emailAddress: row.email_address,
      displayName: row.display_name,
      quotaMb: row.quota_mb == null ? null : Number(row.quota_mb),
      expiresAt: row.expires_at,
      status: row.status,
      providerOrderId: row.provider_order_id
    }))
  };
  await pool.query(
    "UPDATE vf_business_email_subscriptions SET status='dns_pending',dns_status=$2,last_error_code=$3,last_error_message=$4,updated_at=NOW() WHERE id=$1",
    [subscription.id, dnsStatus, dnsWarning?.code || null, dnsWarning?.message || null]
  );
  await pool.query(
    "UPDATE vf_fulfilment_jobs SET status='submitted',supplier_order_id=$2,supplier_status='dns_pending',supplier_response=$3::jsonb,locked_at=NULL,updated_at=NOW() WHERE order_id=$1",
    [orderId, fullName, JSON.stringify(serviceData)]
  );
  await pool.query(
    "UPDATE vf_orders SET supplier_order_id=$2,status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1",
    [orderId, fullName, JSON.stringify({ status: "dns_pending", supplierStatus: "dns_pending", serviceData, updatedAt: new Date().toISOString() })]
  );
  return { supplierOrderId: fullName, status: "dns_pending", chargedPriceCents: null, supplierData: serviceData };
}

async function verifyDns(subscription) {
  const domain = String(subscription.domain || "");
  const dkim = Array.isArray(subscription.dkim_records) ? subscription.dkim_records : [];
  try {
    const [mx, txt] = await Promise.all([dns.resolveMx(domain), dns.resolveTxt(domain)]);
    const mxReady = mx.some(row => String(row.exchange || "").replace(/\.$/, "").toLowerCase() === "mail.op-email.eu");
    const cnameReady = await Promise.all(["autodiscover", "autoconfig"].map(async host => {
      try {
        const values = await dns.resolveCname(host + "." + domain);
        return values.some(value => String(value).replace(/\.$/, "").toLowerCase() === "mail.op-email.eu");
      } catch { return false; }
    }));
    const txtRows = txt.map(chunks => chunks.join(""));
    const spfRecords = txtRows.filter(value => /^v=spf1\b/i.test(value.trim()));
    const spfTokens = spfRecords.length === 1 ? spfRecords[0].trim().toLowerCase().split(/\s+/).slice(1) : [];
    const spfReady = spfRecords.length === 1 && spfTokens.includes("mx") && spfTokens.includes("a");
    let dkimReady = dkim.length > 0;
    for (const record of dkim) {
      const name = record.host === "@" ? domain : record.host + "." + domain;
      const values = record.type === "CNAME" ? await dns.resolveCname(name) : await dns.resolveTxt(name);
      const flattened = record.type === "CNAME"
        ? values.map(value => String(value).replace(/\.$/, "").toLowerCase())
        : values.map(chunks => chunks.join(""));
      if (!flattened.some(value => value.trim().replace(/\.$/, "").toLowerCase() === String(record.value).trim().replace(/\.$/, "").toLowerCase())) dkimReady = false;
    }
    return mxReady && cnameReady.every(Boolean) && spfReady && dkimReady;
  } catch {
    return false;
  }
}

async function refreshDnsForUser(userId) {
  const result = await getPool().query(
    "SELECT s.id,s.order_id,s.domain,s.dkim_records FROM vf_business_email_subscriptions s " +
    "WHERE s.user_id=$1 AND s.status='dns_pending' AND s.dns_status IN ('propagating','manual_review') ORDER BY s.created_at DESC LIMIT 20",
    [userId]
  );
  for (const subscription of result.rows) {
    if (!await verifyDns(subscription)) continue;
    const mailboxes = await getPool().query(
      "SELECT id,email_address,display_name,quota_mb,expires_at,status,provider_order_id FROM vf_business_email_mailboxes WHERE subscription_id=$1 ORDER BY created_at,id",
      [subscription.id]
    );
    const serviceData = {
      domain: subscription.domain, status: "active", dnsStatus: "active",
      dnsRecords: businessEmailDomain.buildDnsRecords(subscription.dkim_records || []), webmailUrl: webmailUrl(),
      mailboxes: mailboxes.rows.map(row => ({
        mailboxId: row.id, emailAddress: row.email_address, displayName: row.display_name,
        quotaMb: row.quota_mb == null ? null : Number(row.quota_mb), expiresAt: row.expires_at,
        status: row.status, providerOrderId: row.provider_order_id
      }))
    };
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE vf_business_email_subscriptions SET status='active',dns_status='active',last_error_code=NULL,last_error_message=NULL,updated_at=NOW() WHERE id=$1 AND dns_status IN ('propagating','manual_review')",
        [subscription.id]
      );
      await client.query(
        "UPDATE vf_fulfilment_jobs SET status='completed',supplier_status='active',completed_at=COALESCE(completed_at,NOW()),supplier_response=$2::jsonb,updated_at=NOW() WHERE order_id=$1",
        [subscription.order_id, JSON.stringify(serviceData)]
      );
      await client.query(
        "UPDATE vf_orders SET status='completed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
        [subscription.order_id, JSON.stringify({ status: "active", supplierStatus: "active", serviceData, updatedAt: new Date().toISOString() })]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { client.release(); }
  }
}

async function listEmailOrders(userId) {
  await refreshDnsForUser(userId);
  const result = await getPool().query(
    "SELECT s.id,s.order_id,s.domain,s.mailbox_quantity,s.status,s.dns_status,s.seat_expires_at,s.created_at,s.dkim_records,s.domain_order_id," +
    "o.order_number,o.status AS order_status " +
    "FROM vf_business_email_subscriptions s JOIN vf_orders o ON o.id=s.order_id " +
    "WHERE s.user_id=$1 ORDER BY s.created_at DESC LIMIT 30",
    [userId]
  );
  const ids = result.rows.map(row => row.id);
  const mailboxes = ids.length ? await getPool().query(
    "SELECT subscription_id,id,email_address,display_name,quota_mb,expires_at,status " +
    "FROM vf_business_email_mailboxes WHERE user_id=$1 AND subscription_id=ANY($2::uuid[]) ORDER BY created_at,id",
    [userId, ids]
  ) : { rows: [] };
  const bySubscription = new Map();
  for (const row of mailboxes.rows) {
    const rows = bySubscription.get(row.subscription_id) || [];
    rows.push({
      id: row.id, emailAddress: row.email_address, displayName: row.display_name,
      quotaMb: row.quota_mb == null ? null : Number(row.quota_mb), expiresAt: row.expires_at, status: row.status
    });
    bySubscription.set(row.subscription_id, rows);
  }
  return result.rows.map(row => ({
    id: row.id, orderId: row.order_id, orderNumber: row.order_number,
    domain: row.domain, mailboxQuantity: Number(row.mailbox_quantity),
    status: row.status === "pending" && row.order_status === "paid" ? "manual_pending" : row.status,
    dnsStatus: row.dns_status, expiresAt: row.seat_expires_at, createdAt: row.created_at,
    domainSource: row.domain_order_id ? "verifyflow" : "external",
    dnsRecords: businessEmailDomain.buildDnsRecords(Array.isArray(row.dkim_records) ? row.dkim_records : []),
    mailboxes: bySubscription.get(row.id) || []
  }));
}

async function getMailboxPasswordForUser(userId, mailboxId) {
  const result = await getPool().query(
    "SELECT m.password_ciphertext,m.password_iv,m.password_auth_tag,m.email_address,o.status AS order_status,p.status AS payment_status,p.provider AS payment_provider,p.verified_at " +
    "FROM vf_business_email_mailboxes m JOIN vf_orders o ON o.id=m.order_id " +
    "LEFT JOIN LATERAL (SELECT status,provider,verified_at FROM vf_payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
    "WHERE m.id=$1 AND m.user_id=$2 LIMIT 1",
    [mailboxId, userId]
  );
  const row = result.rows[0];
  if (!row || !isBusinessEmailPaymentVerified(row)) {
    const error = new Error("Mailbox password is not available.");
    error.code = "BUSINESS_EMAIL_PASSWORD_NOT_AVAILABLE";
    error.status = 404;
    throw error;
  }
  return { emailAddress: row.email_address, password: decryptPassword(row) };
}

module.exports = {
  encryptionKey,
  domainVerificationKey,
  validDateOrNull,
  isBusinessEmailPaymentVerified,
  normalizeDkim,
  normalizeSeatOrderResponse,
  encryptPassword,
  decryptPassword,
  webmailUrl,
  pricePerMailboxMinor,
  mailboxPriceQuote,
  fulfilmentConfigured,
  dnsAutomationConfigured,
  manualCheckoutConfigured,
  liveTestConfirmed,
  listOwnedDomains,
  externalDomainsSchemaReady,
  normalizeMailboxSelections,
  quoteBusinessEmail,
  persistCheckoutSelection,
  provisionBusinessEmailOrder,
  refreshDnsForUser,
  listEmailOrders,
  getMailboxPasswordForUser
};
