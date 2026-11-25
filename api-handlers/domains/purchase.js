"use strict";

const { randomBytes, randomUUID } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { ensureWalletAccount, postWalletTransaction } = require("../../lib/wallet");
const namesilo = require("../../lib/namesilo");
const { calculateVat } = require("../../lib/vat");\nconst { validateRegistrationContact, registrationOutcome } = require("../../lib/namesilo-commerce");

function bucketDomains(value) {
  if (value == null) return [];
  const rows = Array.isArray(value) ? value : [value];
  return rows.flatMap(item => {
    if (typeof item === "string") return [item.toLowerCase()];
    if (item && typeof item === "object") { const name = item.domain || item.name || item.value; return name ? [String(name).toLowerCase()] : []; }
    return [];
  });
}
function clean(value, max) { return String(value || "").trim().replace(/\s+/g, " ").slice(0, max); }
function validDomain(value) {
  const domain = clean(value, 253).toLowerCase();
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? domain : "";
}
function validContact(body) {
  const contact = {
    firstName: clean(body.firstName, 64), lastName: clean(body.lastName, 64),
    address: clean(body.address, 180), city: clean(body.city, 80),
    state: clean(body.state, 80), postalCode: clean(body.postalCode, 24),
    country: clean(body.country, 64), email: clean(body.email, 254).toLowerCase(),
    phone: clean(body.phone, 32)
  };
  if (Object.values(contact).some(value => !value) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email) ||
      !/^\+?[0-9 ()-]{7,32}$/.test(contact.phone)) return null;
  return contact;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  // Preview deployments share production credentials/database. Never register a paid domain from Preview.
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Domain registration is available only on the live VerifyFlow website." });
  if (process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") {
    return sendJson(res, 503, { ok: false, error: "Domain registration is temporarily paused while VerifyFlow completes live payment and registrar launch checks." });
  }
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Please submit valid domain registration details." }); }
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in before registering a domain." });
    if (!namesilo.configured()) return sendJson(res, 503, { ok: false, error: "Domain registration is not configured yet." });
    const domain = validDomain(body.domain);
    const years = Number(body.years || 1);
    const contact = validContact(body.contact || body);
    const checkoutKey = String(body.checkoutKey || "");
    if (!domain || !Number.isInteger(years) || years < 1 || years > 10 || !contact ||
        !/^[A-Za-z0-9_-]{20,80}$/.test(checkoutKey)) {
      return sendJson(res, 400, { ok: false, error: "Enter a valid domain, registration term and complete registrant contact details." });
    }

    // Resolve the exact extension price and recheck availability immediately before charging.
    if (["us", "ca", "eu"].includes(domain.split(".").pop())) {
      return sendJson(res, 400, { ok: false, error: "This extension requires additional registry eligibility information that VerifyFlow does not collect yet. Choose another extension for now." });
    }
    const prices = await namesilo.getPrices();
    const price = prices.filter(item => domain.endsWith(item.tld)).sort((a, b) => b.tld.length - a.tld.length)[0];
    if (!price) return sendJson(res, 400, { ok: false, error: "NameSilo does not currently return a registration price for this extension." });
    const supplierPriceCents = Math.ceil(price.registrationUsd * years * 100);
    const markup = Number(process.env.NAMESILO_RETAIL_MARKUP_PERCENT || 20);
    if (!Number.isFinite(markup) || markup < 0 || markup > 200) return sendJson(res, 503, { ok: false, error: "Domain pricing is temporarily unavailable." });
    const salePriceCents = Math.ceil(supplierPriceCents * (1 + markup / 100));
    const tax = calculateVat(salePriceCents);
    const availability = await namesilo.checkAvailability(domain);
    const available = bucketDomains(availability?.available).includes(domain);
    if (!available) return sendJson(res, 409, { ok: false, error: "This domain is no longer available. Search for another domain." });

    const pool = getPool();
    const client = await pool.connect();
    let orderId, orderNumber;
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT id, order_number, status, metadata FROM vf_orders WHERE user_id=$1 AND checkout_key=$2 LIMIT 1 FOR UPDATE",
        [user.id, checkoutKey]
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        await client.query("COMMIT");
        return sendJson(res, 200, { ok: true, reused: true, orderId: row.id, orderNumber: row.order_number,
          domain: row.metadata?.checkout?.productSnapshot?.domain || domain, status: row.status,
          message: row.status === "completed" ? "This domain was already registered by this checkout." : "This checkout already exists. Check its status in your orders; no second charge or registration was started." });
      }
      await ensureWalletAccount(client, user.id);
      const wallet = await client.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE", [user.id]);
      if (Number(wallet.rows[0]?.balance_minor || 0) < tax.totalUsdMinor) {
        await client.query("ROLLBACK");
        return sendJson(res, 402, { ok: false, error: "Your wallet balance is insufficient for this domain registration." });
      }
      orderId = randomUUID();
      orderNumber = "VF-" + randomBytes(6).toString("hex").toUpperCase();
      const paymentRef = "VFDOM_" + randomBytes(12).toString("hex").toUpperCase();
      const metadata = {
        platform: "Domain Names",
        checkout: {
          productSnapshot: { platform: "Domain Names", domain, years, tld: price.tld },
          supplierInput: { domain, years, contact },
          supplierPriceCents, supplierCurrency: "USD",
          retailPriceCents: salePriceCents, retailTotalCents: tax.totalUsdMinor,
          paymentMethod: "wallet", walletPaid: true, currency: "USD",
          vatRate: tax.rate, vatAmountMinor: tax.vatMinor
        }
      };
      await client.query(
        "INSERT INTO vf_orders (id,user_id,order_number,provider,product_type,product_name,status,currency,subtotal_minor,total_minor,idempotency_key,checkout_key,metadata) VALUES ($1,$2,$3,'namesilo','domain_registration',$4,'paid','USD',$5,$6,$7,$8,$9::jsonb)",
        [orderId,user.id,orderNumber,domain,salePriceCents,tax.totalUsdMinor,"vf-order-"+orderId.replace(/-/g,""),checkoutKey,JSON.stringify(metadata)]
      );
      await client.query(
        "INSERT INTO vf_payments (order_id,payment_reference,currency,amount_minor,status,provider) VALUES ($1,$2,'USD',$3,'paid','wallet')",
        [orderId,paymentRef,tax.totalUsdMinor]
      );
      await postWalletTransaction(client, {
        userId:user.id, amountMinor:-tax.totalUsdMinor, type:"purchase",
        referenceType:"wallet_order", referenceId:orderId,
        description:"Domain registration: "+domain,
        metadata:{orderId,orderNumber,subtotalMinor:salePriceCents,vatMinor:tax.vatMinor}
      });
      await client.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_payment_confirmed','Domain registration paid from VerifyFlow wallet balance.',$2::jsonb)",
        [orderId,JSON.stringify({domain,years,amountMinor:tax.totalUsdMinor,currency:"USD"})]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(()=>{});
      throw error;
    } finally { client.release(); }

    try {
      const registration = await namesilo.registerDomain({ domain, years, contact });
      const supplierDomain = registration?.domain || registration?.domains?.domain || domain;
      const outcome = registrationOutcome(registration, supplierPriceCents);
      const contactFallback = outcome.contactFallback === true;
      const nameserverFallback = outcome.nameserverFallback === true;
      const finalStatus = outcome.needsReview ? "processing" : "completed";
      const serviceData = {
        domain: supplierDomain, years, registered: true, registrantEmail: contact.email,
        registrantContactStatus: contactFallback ? "account_profile_fallback_review_required" : "customer_details_accepted",
        nameserverStatus: nameserverFallback ? "default_nameservers_used_review_recommended" : "requested_nameservers_applied",
        supplierAmountCents: outcome.actualSupplierCents,
        expectedSupplierAmountCents: outcome.expectedSupplierCents,
        supplierPriceVarianceCents: outcome.supplierPriceVarianceCents,
        supplierPriceReconciliation: outcome.priceReconciliation,
        registeredAt: new Date().toISOString()
      };
      await pool.query(
        "UPDATE vf_orders SET status=$3,supplier_order_id=$2,metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$4::jsonb,true),updated_at=NOW() WHERE id=$1",
        [orderId,domain,finalStatus,JSON.stringify({status:finalStatus,supplierStatus:"registered",registrationCode:outcome.code,nameserverFallback,contactFallback,priceReconciliation:outcome.priceReconciliation,serviceData})]
      );
      await pool.query(
        "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,$2,$3,$4::jsonb)",
        [orderId,contactFallback ? "registrant_contact_review_required" : nameserverFallback ? "nameserver_fallback_applied" : outcome.needsReview ? "supplier_price_reconciliation_required" : "fulfilment_completed",
          contactFallback ? "NameSilo registered the domain using the account contact profile. Registrant details require support review." :
            nameserverFallback ? "NameSilo registered the domain using its default nameservers. Registration succeeded; nameserver settings should be reviewed." :
            outcome.needsReview ? "NameSilo confirmed registration, but the supplier amount could not be reconciled automatically. Support review is required." :
            "Your domain registration was confirmed by NameSilo.",
          JSON.stringify({domain,years,contactFallback,nameserverFallback,registrationCode:outcome.code,actualSupplierCents:outcome.actualSupplierCents,expectedSupplierCents:outcome.expectedSupplierCents,supplierPriceVarianceCents:outcome.supplierPriceVarianceCents,priceReconciliation:outcome.priceReconciliation})]
      );
      return sendJson(res,200,{ok:true,orderId,orderNumber,domain,status:finalStatus,
        message:contactFallback ? "The domain is registered, but NameSilo used its account contact profile. Support review is required." :\n          nameserverFallback ? "The domain is registered. NameSilo used its default nameservers; review your DNS settings." :\n          outcome.needsReview ? "The domain is registered. Supplier price reconciliation is pending support review." : "Domain registration completed."});
    } catch (error) {
      const uncertain = ["NAMESILO_TIMEOUT","NAMESILO_BAD_RESPONSE","NAMESILO_NETWORK_ERROR"].includes(error.code) || Number(error.status||0)>=500;
      if (uncertain) {
        await pool.query(
          "UPDATE vf_orders SET status='processing',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,JSON.stringify({status:"unknown",message:"Registration outcome requires NameSilo reconciliation before retry."})]
        );
        await pool.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'fulfilment_unknown','NameSilo registration outcome is being reconciled. Do not submit another purchase for this domain.',$2::jsonb)",
          [orderId,JSON.stringify({domain,code:error.code||"NAMESILO_UNKNOWN"})]
        );
        return sendJson(res,202,{ok:true,orderId,orderNumber,domain,status:"processing",message:"Payment received. Registration confirmation is pending; do not retry this purchase."});
      }
      const refundClient = await pool.connect();
      try {
        await refundClient.query("BEGIN");
        const refund = await postWalletTransaction(refundClient,{
          userId:user.id,amountMinor:tax.totalUsdMinor,type:"refund",
          referenceType:"order_refund",referenceId:orderId,
          description:"Refund: domain registration failed",
          metadata:{orderId,reason:error.code||"NAMESILO_REGISTRATION_FAILED"}
        });
        await refundClient.query("UPDATE vf_orders SET status='failed',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{fulfilment}',$2::jsonb,true),updated_at=NOW() WHERE id=$1",
          [orderId,JSON.stringify({status:"failed",message:"NameSilo rejected the registration."})]);
        await refundClient.query(
          "INSERT INTO vf_order_events (order_id,event_type,message,details) VALUES ($1,'wallet_refund_credited','NameSilo rejected the registration. The amount has been returned to your VerifyFlow wallet.',$2::jsonb)",
          [orderId,JSON.stringify({refunded:refund.applied,amountMinor:tax.totalUsdMinor,currency:"USD"})]
        );
        await refundClient.query("COMMIT");
      } catch (refundError) { await refundClient.query("ROLLBACK").catch(()=>{}); throw refundError; }
      finally { refundClient.release(); }
      return sendJson(res,502,{ok:false,error:"NameSilo could not register this domain. The wallet refund has been processed.",orderNumber});
    }
  } catch (error) {
    console.error("[domains/purchase]",error.code||error.message);
    return sendJson(res,503,{ok:false,error:"Domain registration could not be completed right now. Please check your orders before retrying."});
  }
};
