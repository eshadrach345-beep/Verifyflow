"use strict";

const { randomBytes, randomUUID } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { ensureWalletAccount, postWalletTransaction } = require("../../lib/wallet");
const { calculateVat } = require("../../lib/vat");
const dynadot = require("../../lib/dynadot");
const { normalizeTld } = require("./catalog");
const { validateRegistrationContact } = require("../../lib/namesilo-commerce");
const { replayDynadotEvents } = require("../../lib/dynadot-webhooks");

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const CHECKOUT_RE = /^[A-Za-z0-9_-]{20,80}$/;

function clean(value, max) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, max);
}
function validDomain(value) {
  const domain = clean(value, 253).toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  return DOMAIN_RE.test(domain) ? domain : "";
}
function getMarkup(env = process.env) {
  const value = Number(env.DYNADOT_RETAIL_MARKUP_PERCENT || 20);
  if (!Number.isFinite(value) || value < 0 || value > 200) {
    const error = new Error("Domain pricing is temporarily unavailable.");
    error.status = 503;
    error.code = "DYNADOT_MARKUP_INVALID";
    throw error;
  }
  return value;
}
function priceForYears(value, years) {
  if (Array.isArray(value)) {
    const selected = value[years - 1];
    if (selected === undefined || selected === null) return null;
    const row = typeof selected === "object" ? selected.price ?? selected.amount ?? selected.value : selected;
    const amount = Number(String(row ?? "").replace(/[^0-9.]/g, ""));
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }
  if (years !== 1) return null;
  const amount = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}
function apiOrderId(reply) {
  const value = reply?.data?.order_id ?? reply?.data?.orderId ?? reply?.order_id ?? reply?.orderId;
  return /^\d{1,30}$/.test(String(value ?? "")) ? String(value) : "";
}
function buildRegistrantContact(contact) {
  const validated = validateRegistrationContact(contact || {});
  if (!validated) {
    const error = new Error("Enter complete and valid registrant contact details.");
    error.status = 400;
    error.code = "DYNADOT_CONTACT_INVALID";
    throw error;
  }
  const phone = validated.phone.match(/^\+([1-9]\d{0,2})\.(\d{4,14})$/);
  if (!phone) {
    const error = new Error("Enter the phone number with its country code, for example +234.8012345678.");
    error.status = 400;
    error.code = "DYNADOT_PHONE_INVALID";
    throw error;
  }
  return {
    name: (validated.firstName + " " + validated.lastName).trim(),
    email: validated.email,
    phone_number: phone[2],
    phone_cc: phone[1],
    address1: validated.address,
    city: validated.city,
    state: validated.state,
    zip: validated.postalCode,
    country: validated.country
  };
}
function expiryDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d{10,13}$/.test(String(value))) {
    const number = Number(value);
    const date = new Date(number > 100000000000 ? number : number * 1000);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}
function domainInfo(reply, domain) {
  const data = reply?.data || {};
  const returnedName = String(data.domain_name ?? data.domainName ?? data.name ?? domain).toLowerCase();
  if (returnedName !== domain) return null;
  const expiration = expiryDate(data.expiration_date ?? data.expirationDate ?? data.expires_at ?? data.expiresAt);
  const status = String(data.status ?? data.domain_status ?? data.domainStatus ?? "").trim().toLowerCase();
  if (!expiration || status !== "active") return null;
  return { expiration, status };
}
function isDefiniteRejection(error) {
  return error?.definite === true ||
    [400, 401, 402, 403, 404, 422, 429].includes(Number(error?.status)) ||
    [400, 401, 402, 403, 404, 422, 429].includes(Number(error?.providerCode));
}
async function getTldPrice(domain) {
  // Ask Dynadot for every possible suffix so country-code TLDs such as
  // .co.uk are resolved correctly. Choose the longest matching registered TLD.
  const labels = domain.split(".");
  const candidates = labels.slice(1).map((_, index) => labels.slice(index + 1).join("."));
  const reply = await dynadot.getTldPrices({
    currency: "usd", page: 0, pageSize: 100, showMultiYear: true, tlds: candidates
  });
  const data = reply?.data || {};
  const pageRows = Array.isArray(data.tld_price_list) ? data.tld_price_list :
    Array.isArray(data.tldPriceList) ? data.tldPriceList : [];
  const matching = pageRows.filter(row => {
    const tld = String(row?.tld || "").replace(/^\./, "").toLowerCase();
    return candidates.includes(tld) && domain.endsWith("." + tld);
  }).sort((a, b) => String(b?.tld || "").length - String(a?.tld || "").length)[0];
  if (!matching) {
    const error = new Error("Dynadot has not returned a price for this domain extension.");
    error.status = 409;
    error.code = "DYNADOT_TLD_PRICE_MISSING";
    throw error;
  }
  const normalized = normalizeTld(matching);
  if (!normalized) {
    const error = new Error("Dynadot returned an invalid price record for this domain extension.");
    error.status = 503;
    error.code = "DYNADOT_TLD_PRICE_INVALID";
    throw error;
  }
  return { raw: matching, normalized };
}
function retailPrice(supplierUsd, markup) {
  const cents = Math.ceil(Number(supplierUsd) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    const error = new Error("Dynadot did not return a valid supplier price.");
    error.status = 503;
    error.code = "DYNADOT_PRICE_INVALID";
    throw error;
  }
  return Math.ceil(cents * (1 + markup / 100));
}
async function createWalletOrder({ user, checkoutKey, domain, productType, years, supplierPriceUsd, retailSubtotalMinor, supplierInput, snapshot }) {
  const pool = getPool();
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query("BEGIN");
    await ensureWalletAccount(client, user.id);
    const wallet = await client.query(
      "SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE",
      [user.id]
    );
    const duplicate = await client.query(
      "SELECT id,order_number,status FROM vf_orders WHERE user_id=$1 AND checkout_key=$2 LIMIT 1 FOR UPDATE",
      [user.id, checkoutKey]
    );
    if (duplicate.rowCount) {
      await client.query("COMMIT");
      committed = true;
      const row = duplicate.rows[0];
      return { reused: true, orderId: row.id, orderNumber: row.order_number, status: row.status };
    }
    const active = await client.query(
      "SELECT id,order_number,status FROM vf_orders WHERE user_id=$1 AND provider='dynadot' " +
      "AND product_type=$2 AND LOWER(product_name)=LOWER($3) " +
      "AND (status IN ('paid','processing') OR ($2 IN ('domain_registration','domain_transfer') AND status='completed')) " +
      "ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
      [user.id, productType, domain]
    );
    if (active.rowCount) {
      await client.query("COMMIT");
      committed = true;
      const row = active.rows[0];
      return { reused: true, orderId: row.id, orderNumber: row.order_number, status: row.status };
    }
    const tax = calculateVat(retailSubtotalMinor);
    const totalMinor = tax.totalUsdMinor;
    if (Number(wallet.rows[0]?.balance_minor || 0) < totalMinor) {
      await client.query("ROLLBACK");
      committed = true;
      return { errorStatus: 402, error: "Your VerifyFlow USD wallet balance is insufficient for this domain order." };
    }
    const orderId = randomUUID();
    const orderNumber = "VF-" + randomBytes(6).toString("hex").toUpperCase();
    const paymentReference = "VFDYN_" + randomBytes(12).toString("hex").toUpperCase();
    const metadata = {
      platform: "Domain Names",
      checkout: {
        productSnapshot: { platform: "Domain Names", domain, years, ...snapshot },
        supplierInput: { domain, years, ...supplierInput },
        supplierPriceCents: Math.ceil(supplierPriceUsd * 100),
        supplierCurrency: "USD",
        retailPriceCents: retailSubtotalMinor,
        retailTotalCents: totalMinor,
        paymentMethod: "wallet",
        walletPaid: true,
        currency: "USD",
        vatRate: tax.rate,
        vatAmountMinor: tax.vatMinor,
        checkoutCreatedAt: new Date().toISOString()
      }
    };
    await client.query(
      "INSERT INTO vf_orders (id,user_id,order_number,provider,product_type,product_name,status,currency," +
      "subtotal_minor,total_minor,idempotency_key,checkout_key,metadata) " +
      "VALUES ($1,$2,$3,'dynadot',$4,$5,'processing','USD',$6,$7,$8,$9,$10::jsonb)",
      [orderId, user.id, orderNumber, productType, domain, retailSubtotalMinor, totalMinor,
        "vf-order-" + orderId.replace(/-/g, ""), checkoutKey, JSON.stringify(metadata)]
    );
    await client.query(
      "INSERT INTO vf_payments (order_id,payment_reference,currency,amount_minor,status,provider,verified_at) " +
      "VALUES ($1,$2,'USD',$3,'paid','wallet',NOW())",
      [orderId, paymentReference, totalMinor]
    );
    await postWalletTransaction(client, {
      userId: user.id,
      amountMinor: -totalMinor,
      type: "purchase",
      referenceType: "wallet_order",
      referenceId: orderId,
      description: "Domain " + productType.replace("domain_", "") + ": " + domain,
      metadata: { orderId, orderNumber, paymentReference, subtotalMinor: retailSubtotalMinor, vatMinor: tax.vatMinor, vatRate: tax.rate }
    });
    await client.query(
      "INSERT INTO vf_order_events (order_id,event_type,message,details) " +
      "VALUES ($1,'wallet_payment_confirmed','Domain order paid from VerifyFlow wallet balance.',$2::jsonb)",
      [orderId, JSON.stringify({ provider: "dynadot", productType, domain, amountMinor: totalMinor, currency: "USD" })]
    );
    await client.query("COMMIT");
    committed = true;
    return { orderId, orderNumber, totalMinor, pool };
  } catch (error) {
    if (!committed) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
async function updateOrderEvent(pool, orderId, eventType, message, details) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE vf_orders SET status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
      [orderId, JSON.stringify({ status: "processing", supplierStatus: eventType, ...details })]
    );
    await client.query(
      "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,$2,$3,$4::jsonb)",
      [orderId, eventType, message, JSON.stringify(details)]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
async function recordSupplierAcceptance(order, reply, kind) {
  const supplierOrderId = apiOrderId(reply);
  if (!supplierOrderId) {
    await updateOrderEvent(order.pool, order.orderId, "dynadot_order_id_missing",
      "Dynadot accepted the request but did not return a verifiable order ID. Manual reconciliation is required before another attempt.",
      { status: "unknown", domain: order.domain, productType: order.productType, responseCode: reply?.code ?? null });
    return { ok: true, status: "processing", orderId: order.orderId, orderNumber: order.orderNumber,
      domain: order.domain, message: "Dynadot accepted the request. Its supplier order reference is being reconciled; do not submit again." };
  }
  const client = await order.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE vf_orders SET supplier_order_id=$2,status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$3::jsonb,true),updated_at=NOW() WHERE id=$1 AND provider='dynadot'",
      [order.orderId, supplierOrderId, JSON.stringify({
        status: "processing", supplierStatus: "submitted", supplierOrderId,
        productType: order.productType, domain: order.domain, submittedAt: new Date().toISOString()
      })]
    );
    await client.query(
      "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'dynadot_order_submitted','The Dynadot order was submitted and is awaiting registrar confirmation.',$2::jsonb)",
      [order.orderId, JSON.stringify({ supplierOrderId, domain: order.domain, productType: order.productType, requestType: kind })]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  // A webhook can arrive before this transaction saves the supplier order ID.
  await replayDynadotEvents(order.pool, supplierOrderId).catch(error => {
    console.error("[dynadot/early-webhook-replay]", error.code || error.message);
  });
  const current = await order.pool.query("SELECT status FROM vf_orders WHERE id=$1", [order.orderId]);
  const status = current.rows[0]?.status || "processing";
  return { ok: true, status, orderId: order.orderId, orderNumber: order.orderNumber, domain: order.domain,
    message: status === "completed" ? "Dynadot confirmed the domain order." :
      "Your wallet payment is confirmed. Dynadot is processing the domain order; do not submit again." };
}
async function refundDefiniteFailure(order, error) {
  const client = await order.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM vf_orders WHERE id=$1 FOR UPDATE", [order.orderId]);
    const refund = await postWalletTransaction(client, {
      userId: order.userId,
      amountMinor: order.totalMinor,
      type: "refund",
      referenceType: "order_refund",
      referenceId: order.orderId,
      description: "Refund: Dynadot rejected domain order",
      metadata: { orderId: order.orderId, reason: error.code || "DYNADOT_REJECTED" }
    });
    await client.query(
      "UPDATE vf_orders SET status='failed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
      [order.orderId, JSON.stringify({ status: "failed", supplierStatus: "rejected", reason: error.code || "DYNADOT_REJECTED" })]
    );
    await client.query(
      "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_refund_credited','Dynadot definitively rejected the domain order. The wallet refund is recorded in the wallet ledger.',$2::jsonb)",
      [order.orderId, JSON.stringify({ refunded: refund.applied, amountMinor: order.totalMinor, currency: "USD", code: error.code || null })]
    );
    await client.query("COMMIT");
    return refund;
  } catch (refundError) {
    await client.query("ROLLBACK").catch(() => {});
    throw refundError;
  } finally {
    client.release();
  }
}
async function markUnknown(order, error) {
  await updateOrderEvent(order.pool, order.orderId, "dynadot_outcome_unknown",
    "Dynadot's response was uncertain. The wallet debit is retained while the registrar outcome is reconciled. Do not retry this order.",
    { status: "unknown", domain: order.domain, productType: order.productType, code: error.code || "DYNADOT_UNKNOWN" });
}
function launchEnabled() {
  return process.env.VERCEL_ENV !== "preview" &&
    process.env.DYNADOT_COMMERCE_ENABLED === "true" &&
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true";
}
function makeHandler(kind) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }
    if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
    if (!launchEnabled()) {
      return sendJson(res, 503, {
        ok: false, code: "DYNADOT_COMMERCE_PENDING",
        error: "Dynadot domain checkout is paused until the isolated sandbox lifecycle and production launch checks are complete."
      });
    }
    let body;
    try { body = await readJson(req); }
    catch { return sendJson(res, 400, { ok: false, error: "Please submit valid domain order details." }); }
    try {
      const user = await getSessionUser(req);
      if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in before placing a domain order." });
      if (!dynadot.configured()) return sendJson(res, 503, { ok: false, error: "Dynadot is not configured for domain orders." });
      const domain = validDomain(body.domain);
      const checkoutKey = String(body.checkoutKey || "");
      if (!domain || !CHECKOUT_RE.test(checkoutKey)) {
        return sendJson(res, 400, { ok: false, error: "Enter a valid domain name and refresh the checkout before paying." });
      }
      const years = Number(body.years || 1);
      if (!Number.isInteger(years) || years < 1 || years > 10) {
        return sendJson(res, 400, { ok: false, error: "Choose a valid domain term from 1 to 10 years." });
      }
      const unsupported = ["us", "ca", "eu"];
      const extension = domain.split(".").pop();
      if (unsupported.includes(extension)) {
        return sendJson(res, 400, { ok: false, error: "This domain extension is not yet supported for VerifyFlow orders." });
      }
      const markup = getMarkup();
      let productType, supplierPriceUsd, retailSubtotalMinor, supplierInput = {}, snapshot = {}, supplierReply, registrantContact = null;
      if (kind === "purchase") {
        registrantContact = buildRegistrantContact(body.contact || body);
        const search = await dynadot.searchDomain(domain, { showPrice: true, currency: "usd" });
        const searchData = search?.data || {};
        const returnedName = String(searchData.domain_name ?? searchData.domainName ?? domain).toLowerCase();
        if (returnedName !== domain || typeof searchData.available !== "boolean") {
          return sendJson(res, 502, { ok: false, error: "Dynadot returned an incomplete availability result. No payment was taken." });
        }
        if (!searchData.available) return sendJson(res, 409, { ok: false, error: "This domain is no longer available. Search for another domain." });
        const premium = String(searchData.premium || "unknown").toLowerCase();
        if (premium !== "no") return sendJson(res, 409, { ok: false, error: "Premium or unclassified domains are not yet supported for automated checkout. No payment was taken." });
        const tldPrice = await getTldPrice(domain);
        const yearsPrice = priceForYears(tldPrice.raw.all_years_register_price ?? tldPrice.raw.allYearsRegisterPrice, years);
        const searchedPrice = years === 1 && Array.isArray(searchData.price_list) ? searchData.price_list[0]?.registration_price : null;
        supplierPriceUsd = years === 1 && Number(searchedPrice) > 0 ? Number(searchedPrice) : yearsPrice;
        if (!(supplierPriceUsd > 0)) return sendJson(res, 503, { ok: false, error: "Dynadot has not returned a reliable price for this registration term. No payment was taken." });
        productType = "domain_registration";
        supplierInput = {};
        snapshot = { premium: false, tld: tldPrice.normalized.tld };
      } else if (kind === "transfer") {
        if (years !== 1) return sendJson(res, 400, { ok: false, error: "Dynadot domain transfers are submitted as a one-year term." });
        const authCode = String(body.authCode || "").trim();
        if (!authCode || authCode.length > 256 || /[\r\n]/.test(authCode)) {
          return sendJson(res, 400, { ok: false, error: "Enter a valid domain transfer authorization code." });
        }
        const tldPrice = await getTldPrice(domain);
        supplierPriceUsd = Number(tldPrice.normalized?.transferUsd || 0);
        if (!(supplierPriceUsd > 0)) return sendJson(res, 409, { ok: false, error: "Dynadot has not returned a reliable transfer price for this extension. No payment was taken." });
        productType = "domain_transfer";
        supplierInput = { authCodeProvided: true };
        snapshot = { years: 1, tld: tldPrice.normalized.tld };
      } else {
        if (years !== 1) return sendJson(res, 400, { ok: false, error: "Choose a one-year renewal term." });
        const pool = getPool();
        const ownership = await pool.query(
          "SELECT id FROM vf_orders WHERE user_id=$1 AND provider='dynadot' AND status='completed' " +
          "AND product_type IN ('domain_registration','domain_transfer') " +
          "AND (LOWER(product_name)=LOWER($2) OR LOWER(metadata#>>'{checkout,productSnapshot,domain}')=LOWER($2)) " +
          "ORDER BY created_at DESC LIMIT 1",
          [user.id, domain]
        );
        if (!ownership.rowCount) return sendJson(res, 403, { ok: false, error: "This domain is not recorded as a completed Dynadot registration or transfer in your VerifyFlow account." });
        const current = domainInfo(await dynadot.getDomain(domain), domain);
        if (!current) return sendJson(res, 409, { ok: false, error: "Dynadot did not return a verifiable active domain and expiration date. No payment was taken." });
        const tldPrice = await getTldPrice(domain);
        supplierPriceUsd = Number(tldPrice.normalized?.renewalUsd || 0);
        if (!(supplierPriceUsd > 0)) return sendJson(res, 503, { ok: false, error: "Dynadot has not returned a reliable renewal price. No payment was taken." });
        productType = "domain_renewal";
        supplierInput = { expirationYear: current.expiration.getUTCFullYear() };
        snapshot = { previousExpiry: current.expiration.toISOString(), years: 1 };
      }
      const salePriceCents = retailPrice(supplierPriceUsd, markup);
      retailSubtotalMinor = salePriceCents;
      const created = await createWalletOrder({
        user, checkoutKey, domain, productType, years,
        supplierPriceUsd, retailSubtotalMinor, supplierInput, snapshot
      });
      if (created.errorStatus) return sendJson(res, created.errorStatus, { ok: false, error: created.error });
      if (created.reused) {
        return sendJson(res, 200, { ok: true, reused: true, orderId: created.orderId,
          orderNumber: created.orderNumber, domain, status: created.status,
          message: "This domain checkout already exists. Check its order status; VerifyFlow will not charge or submit it again." });
      }
      const order = { ...created, userId: user.id, domain, productType };
      try {
        if (kind === "purchase") {
          supplierReply = await dynadot.registerDomain(domain, {
            domain: { duration: years, registrant_contact: registrantContact },
            currency: "usd",
            register_premium: false
          });
        } else if (kind === "transfer") {
          supplierReply = await dynadot.transferDomain(domain, {
            domain: { duration: 1, auth_code: String(body.authCode).trim() },
            currency: "usd",
            transfer_premium: false
          });
        } else {
          supplierReply = await dynadot.renewDomain(domain, {
            duration: 1,
            year: supplierInput.expirationYear,
            currency: "usd",
            no_renew_if_late_renew_fee_needed: true
          });
        }
        const result = await recordSupplierAcceptance(order, supplierReply, kind);
        return sendJson(res, result.status === "completed" ? 200 : 202, result);
      } catch (error) {
        if (isDefiniteRejection(error)) {
          try {
            await refundDefiniteFailure({ ...order, totalMinor: created.totalMinor }, error);
            return sendJson(res, 502, { ok: false, error: "Dynadot rejected this domain order. The wallet refund has been credited.", orderNumber: created.orderNumber });
          } catch (refundError) {
            console.error("[dynadot/refund]", refundError.code || refundError.message);
            await markUnknown(order, refundError).catch(() => {});
            return sendJson(res, 202, { ok: true, status: "processing", orderId: created.orderId,
              orderNumber: created.orderNumber, domain, message: "The registrar rejected the request, but the wallet refund needs reconciliation. Check your orders before retrying." });
          }
        }
        await markUnknown(order, error);
        return sendJson(res, 202, { ok: true, status: "processing", orderId: created.orderId,
          orderNumber: created.orderNumber, domain, message: "Your wallet payment is recorded, but Dynadot's response is uncertain. We are reconciling the registrar outcome; do not submit again." });
      }
    } catch (error) {
      console.error("[domains/dynadot-" + kind + "]", error.code || error.message);
      const status = Number(error.status);
      if (status >= 400 && status < 500) return sendJson(res, status, { ok: false, error: error.message });
      return sendJson(res, 503, { ok: false, error: "Dynadot could not confirm this domain order. Check your VerifyFlow orders before retrying." });
    }
  };
}
module.exports = {
  purchase: makeHandler("purchase"),
  transfer: makeHandler("transfer"),
  renew: makeHandler("renew"),
  validDomain,
  priceForYears,
  apiOrderId,
  buildRegistrantContact,
  expiryDate,
  domainInfo,
  isDefiniteRejection
};
