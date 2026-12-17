"use strict";

const { randomBytes, randomUUID } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { getSquadConfig, initiateSquadPayment } = require("../../lib/squad");
const { createInvoice } = require("../../lib/nowpayments");
const fivesim = require("../../lib/fivesim");
const herosms = require("../../lib/herosms");
const voidmob = require("../../lib/voidmob");
const { getCheckoutAmount } = require("../../lib/checkout-currency");
const { calculateSmmOrderPrice } = require("../../lib/smm-pricing");
const { applySquadMinimum } = require("../../lib/squad-minimum");
const { calculateVat } = require("../../lib/vat");
const { normalizeCountryName } = require("../../lib/countries");
const { ensureWalletAccount, postWalletTransaction } = require("../../lib/wallet");
const { enqueuePaidOrder, processFulfilmentForOrder } = require("../../lib/fulfilment");
const { notifySupplierOrder } = require("../../lib/telegram");
const { queueOrderEmail } = require("../../lib/customer-emails");
const { openCatalogProductToken } = require("../../lib/catalog-token");
const { getRdpCatalog, getCloudzyApp, validateCloudzyAppParameters, quotePlan: quoteCloudzyPlan, BILLING_CYCLES } = require("../../lib/cloudzy");
const { liveRateFor, syncSmmPrices } = require("../../lib/smm-price-sync");
const { keepAlive } = require("../../lib/memo-cache");
const proxycheap = require("../../lib/proxycheap");
const businessEmail = require("../../lib/business-email");
const { getManualService, validateServiceDetails, validateManualServerOptions } = require("../../lib/manual-services");
const { referralForCustomer, priceReferredCheckout, upliftCents, UPLIFT_PERCENT } = require("../../lib/referrals");

function validCheckoutKey(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{20,80}$/.test(value);
}

function normalizeBillingCountry(value) {
  return normalizeCountryName(value);
}

async function createWalletOrder({ user, checkoutKey, productType, selectedProvider, quote, tax, sandboxMode, billingCountry }) {
  const pool = getPool();
  const client = await pool.connect();
  let orderId = null;
  let orderNumber = null;
  let existingOrder = false;
  try {
    await client.query("BEGIN");
    const existing = await client.query(
      "SELECT o.id, o.order_number, o.status, o.metadata, p.status AS payment_status " +
      "FROM vf_orders o LEFT JOIN LATERAL (" +
      "SELECT status FROM vf_payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1" +
      ") p ON TRUE WHERE o.user_id = $1 AND o.checkout_key = $2 LIMIT 1 FOR UPDATE OF o",
      [user.id, checkoutKey]
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (row.status === "paid" && row.metadata?.checkout?.paymentMethod === "wallet") {
        await client.query("COMMIT");
        return { ok: true, walletPaid: true, reused: true, orderNumber: row.order_number };
      }
      await client.query("ROLLBACK");
      const error = new Error("This checkout has already been started. Refresh your account orders.");
      error.code = "CHECKOUT_ALREADY_EXISTS";
      throw error;
    }

    await ensureWalletAccount(client, user.id);
    const wallet = await client.query(
      "SELECT balance_minor FROM vf_wallet_accounts WHERE user_id = $1 FOR UPDATE",
      [user.id]
    );
    const balanceMinor = Number(wallet.rows[0]?.balance_minor || 0);
    if (balanceMinor < tax.totalUsdMinor) {
      await client.query("ROLLBACK");
      const error = new Error("Your wallet balance is too low. Add funds to your wallet before checkout.");
      error.code = "WALLET_INSUFFICIENT_FUNDS";
      error.status = 402;
      throw error;
    }

    orderId = randomUUID();
    orderNumber = "VF-" + randomBytes(6).toString("hex").toUpperCase();
    const walletReference = "VFWPAY_" + randomBytes(12).toString("hex").toUpperCase();
    const orderIdempotencyKey = "vf-order-" + orderId.replace(/-/g, "");
    const metadata = {
      platform: quote.productSnapshot?.platform || productType,
      ...(sandboxMode ? { sandboxTest: true, noFulfilment: true } : {}),
      ...(quote.referral && !sandboxMode ? { referral: quote.referral } : {}),
      checkout: {
        billingCountry,
        productSnapshot: quote.productSnapshot,
        supplierInput: quote.supplierInput,
        supplierPriceCents: quote.supplierPriceCents,
        retailPriceCents: quote.salePriceCents,
        retailTotalCents: tax.totalUsdMinor,
        vatRate: tax.rate,
        vatAmountMinor: tax.vatMinor,
        taxCountry: tax.taxCountry,
        taxStatus: tax.taxStatus,
        exportServiceConfirmed: tax.exportServiceConfirmed,
        vatCurrency: "USD",
        retailCurrency: "USD",
        paymentAmountMinor: tax.totalUsdMinor,
        currency: "USD",
        paymentMethod: "wallet",
        walletPaid: true,
        checkoutCreatedAt: new Date().toISOString()
      }
    };
    await client.query(
      "INSERT INTO vf_orders (id, user_id, order_number, provider, product_type, product_name, status, currency, subtotal_minor, total_minor, idempotency_key, checkout_key, metadata) " +
      "VALUES ($1, $2, $3, $4, $5, $6, 'paid', 'USD', $7, $8, $9, $10, $11::jsonb)",
      [orderId, user.id, orderNumber, quote.provider || selectedProvider, productType, quote.productName,
        quote.salePriceCents, tax.totalUsdMinor, orderIdempotencyKey, checkoutKey, JSON.stringify(metadata)]
    );
    const invoiceSequenceResult = await client.query(
      "SELECT nextval('vf_tax_invoice_number_seq') AS sequence"
    );
    const invoiceSequence = Number(invoiceSequenceResult.rows[0]?.sequence);
    if (!Number.isSafeInteger(invoiceSequence) || invoiceSequence <= 0) {
      throw Object.assign(new Error("A sequential tax invoice number could not be allocated."), { code: "TAX_INVOICE_NUMBER_FAILED" });
    }
    const issuedAt = new Date();
    const invoiceNumber = "VF-" + issuedAt.getUTCFullYear() + "-" + String(invoiceSequence).padStart(8, "0");
    await client.query(
      "INSERT INTO vf_tax_invoices (order_id,user_id,invoice_number,supplier_name,supplier_address,supplier_tax_id,supplier_registration_number,customer_name,customer_email,billing_country,tax_country,tax_treatment,currency,subtotal_minor,vat_rate,vat_minor,total_minor,export_service_confirmed,issued_at) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'NG',$11,'USD',$12,$13,$14,$15,$16,$17)",
      [orderId,user.id,invoiceNumber,tax.invoiceDetails.supplierName,tax.invoiceDetails.supplierAddress,
       tax.invoiceDetails.supplierTaxId,tax.invoiceDetails.supplierRegistrationNumber,
       String(user.full_name || user.email || "Customer"),String(user.email || ""),billingCountry,tax.taxStatus,
       quote.salePriceCents,tax.rate,tax.vatMinor,tax.totalUsdMinor,tax.exportServiceConfirmed,issuedAt]
    );
    if (productType === "business_email") {
      await businessEmail.persistCheckoutSelection(client, { userId: user.id, orderId, quote });
    }
    await client.query(
      "INSERT INTO vf_payments (order_id, payment_reference, currency, amount_minor, status, provider, verified_at) " +
      "VALUES ($1, $2, 'USD', $3, 'paid', 'wallet', NOW())",
      [orderId, walletReference, tax.totalUsdMinor]
    );
    await postWalletTransaction(client, {
      userId: user.id,
      amountMinor: -tax.totalUsdMinor,
      type: "purchase",
      referenceType: "wallet_order",
      referenceId: orderId,
      description: "Purchase: " + quote.productName,
      metadata: { orderId, orderNumber, paymentReference: walletReference, subtotalMinor: quote.salePriceCents, vatMinor: tax.vatMinor, vatRate: tax.rate }
    });
    await enqueuePaidOrder(client, orderId);
    await client.query(
      "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'wallet_payment_confirmed', 'Order paid from VerifyFlow wallet balance.', $2::jsonb)",
      [orderId, JSON.stringify({ walletAmountMinor: tax.totalUsdMinor, subtotalMinor: quote.salePriceCents, vatMinor: tax.vatMinor, vatRate: tax.rate, currency: "USD" })]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  if (!sandboxMode) queueOrderEmail(orderId, "confirmed");
  if (!sandboxMode && selectedProvider === "manual") {
    try { await notifySupplierOrder(orderId, "manual_required"); }
    catch (error) { console.error("[orders/create/manual-telegram]", error.code || error.message); }
  }
  let fulfilment = null;
  if (!sandboxMode) {
    try { fulfilment = await processFulfilmentForOrder(orderId); }
    catch (error) { console.error("[orders/create/wallet-fulfilment]", error.code || error.message); }
  }
  if (fulfilment?.supplierBusy) {
    return { ok: true, walletPaid: true, orderNumber, orderId, refunded: true, retryAfterMinutes: 5, message: fulfilment.customerMessage };
  }
  return { ok: true, walletPaid: true, orderNumber, orderId };
}

// deps.apiUser: an order placed through the reseller API (/api/v2), already authenticated by API key.
module.exports = async function handler(req, res, deps = {}) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  // Preview deployments share production database credentials. Block every checkout there.
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Product checkout is available only on the live VerifyFlow website." });

  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Please submit a valid order." }); }

  if (String(body.productType || "") === "rdp_server" && process.env.VERIFYFLOW_CLOUDZY_ENABLED !== "true") {
    return sendJson(res, 410, { ok: false, error: "Cloud server and RDP services are not currently offered." });
  }
  if (String(body.productType || "") === "esim") {
    return sendJson(res, 410, { ok: false, error: "eSIM is coming soon. This product cannot be purchased yet." });
  }
  if (String(body.productType || "") === "hlr_lookup") {
    return sendJson(res, 410, { ok: false, error: "HLR lookup is coming soon. This product cannot be purchased yet." });
  }

  const checkoutKey = String(body.checkoutKey || "");
  const billingCountry = normalizeBillingCountry(body.billingCountry);
  if (!billingCountry) {
    return sendJson(res, 400, { ok: false, error: "Enter a valid country for your billing address before continuing." });
  }
  if (!validCheckoutKey(checkoutKey)) {
    return sendJson(res, 400, { ok: false, error: "Refresh the product and try checkout again." });
  }

  const traceStartedAt = Date.now();
  const traceCheckout = stage => console.info("[checkout-trace]", JSON.stringify({
    stage, elapsedMs: Date.now() - traceStartedAt
  }));

  try {
    traceCheckout("request_received");
    const user = deps.apiUser || await getSessionUser(req);
    traceCheckout("session_verified");
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in before placing an order." });

    // Product orders are wallet-only. Squad and Crypto are used to fund the wallet, not to pay individual orders.
    const paymentMethod = String(body.paymentMethod || "wallet").toLowerCase();
    if (paymentMethod !== "wallet") {
      return sendJson(res, 400, { ok: false, error: "VerifyFlow orders must be paid from your wallet. Add funds to your wallet before checkout." });
    }
    const config = { environment: "LIVE" };
    if (process.env.VERCEL_ENV === "production" && config.environment !== "LIVE") {
      return sendJson(res, 503, { ok: false, error: "Live payments are not available until the production payment gateway is approved and configured." });
    }
    if (process.env.VERCEL_ENV === "production" && process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") {
      return sendJson(res, 503, { ok: false, error: "Customer orders are temporarily locked while VerifyFlow completes its live payment and supplier verification." });
    }
    if (process.env.VERCEL_ENV === "production" && process.env.VERIFYFLOW_POLICIES_REVIEWED !== "true") {
      return sendJson(res, 503, { ok: false, error: "Product checkout is paused until the Terms, Privacy Policy and Acceptable Use Policy are reviewed and approved for EMPLA and its customer markets." });
    }
    const productType = String(body.productType || "");
    let selectedProvider = String(body.provider || "").toLowerCase();
    let quote;
    // Referred customers see the referral price list. Exact "shown price" checks accept either list
    // for them; the amount charged is settled by priceReferredCheckout below.
    const referral = await referralForCustomer(getPool(), user.id);
    const shownPriceMatches = (shown, base) => shown === base ||
      Boolean(referral && referral.referrerUserId && Number.isSafeInteger(shown) && shown >= base && shown <= upliftCents(base) + 10);

    if (productType === "manual_service") {
      const service = getManualService(String(body.productId || ""));
      if (service.orderingEnabled !== true) {
        return sendJson(res, 503, { ok: false, error: "VerifyFlow-managed hosting, VPS and RDP checkout is not enabled. Please try again after manual fulfilment readiness is confirmed." });
      }
      const serverOptions = service.serverFamily ? validateManualServerOptions(service, body.serverOptions) : null;
      const serviceDetails = serverOptions
        ? validateServiceDetails(serverOptions.summary)
        : validateServiceDetails(body.serviceDetails);
      selectedProvider = "manual";
      const serverPlatform = service.serverFamily === "linux" ? "VerifyFlow Linux VPS" :
        service.serverFamily === "windows" ? "VerifyFlow Windows RDP" : "VerifyFlow Hosting & SSL";
      quote = {
        provider: "manual",
        productName: service.name,
        salePriceCents: service.retailPriceCents,
        supplierPriceCents: service.supplierPriceCents,
        supplierCurrency: "USD",
        supplierInput: {
          serviceId: service.id,
          serviceName: service.name,
          category: service.category,
          billingPeriod: service.billingPeriod,
          serviceDetails,
          ...(serverOptions ? { serverOptions: serverOptions.selection } : {})
        },
        productSnapshot: {
          platform: serverPlatform,
          serviceId: service.id,
          serviceName: service.name,
          category: service.category,
          billingPeriod: service.billingPeriod,
          billingLabel: service.billingLabel,
          supplierPriceCents: service.supplierPriceCents,
          retailPriceCents: service.retailPriceCents,
          ...(serverOptions ? { serverOptions: serverOptions.selection } : {})
        }
      };
    } else if (productType === "business_email") {
      if (!businessEmail.manualCheckoutConfigured()) {
        return sendJson(res, 503, { ok: false, error: "Business Email checkout is temporarily unavailable because secure mailbox setup or pricing is not configured." });
      }
      quote = await businessEmail.quoteBusinessEmail({
        userId: user.id,
        domain: body.domain,
        mailboxes: body.mailboxes
      });
      // Keep Openprovider as the primary provider. The worker attempts automatic
      // provisioning when its configuration is ready; otherwise the paid order
      // remains in the Business Email admin queue for manual fulfilment.
      selectedProvider = "openprovider";
      const expectedPriceCents = Number(body.expectedPriceCents);
      if (!Number.isSafeInteger(expectedPriceCents) || !shownPriceMatches(expectedPriceCents, quote.salePriceCents)) {
        return sendJson(res, 409, { ok: false, error: "The Business Email price has changed. Refresh the page and review the updated total." });
      }
    } else if (productType === "rdp_server") {
      const selection = openCatalogProductToken(String(body.productId || ""));
      if (selection.provider !== "cloudzy" || selection.productType !== "rdp_server") {
        return sendJson(res, 400, { ok: false, error: "Choose a valid Cloudzy VPS plan from the catalogue." });
      }
      const region = String(body.region || "").trim();
      const osTemplateId = String(body.osTemplateId || "").trim();
      const billingCycle = String(body.billingCycle || "monthly").trim().toLowerCase();
      const applicationName = String(body.applicationName || "").trim();
      const catalog = await getRdpCatalog();
      const plan = catalog.plans.find(item => item.id === selection.productId);
      const selectedRegion = catalog.regions.find(item => item.id === region);
      const selectedOs = plan?.osTemplates.find(item => item.id === osTemplateId);
      const selectedCycle = plan?.billingCycles?.find(item => item.billingCycle === billingCycle);
      const renewalMigrations = await getPool().query(
        "SELECT version FROM vf_schema_migrations WHERE version = ANY($1::text[])",
        [["017_cloudzy_rdp", "018_cloudzy_renewal_lifecycle"]]
      );
      if (renewalMigrations.rowCount !== 2) {
        return sendJson(res, 503, { ok: false, error: "Cloudzy VPS ordering is not ready yet. Please try again later." });
      }
      if (!plan || !selectedRegion || !selectedOs || !BILLING_CYCLES.has(billingCycle) || !selectedCycle || selectedCycle.available !== true) {
        return sendJson(res, 409, { ok: false, error: "Choose a Cloudzy plan, region, operating system and billing cycle that are currently available." });
      }
      if (plan.inStock === false) return sendJson(res, 409, { ok: false, error: "This Cloudzy plan is currently out of stock. Choose another plan." });
      let application = null;
      let applicationParams = {};
      if (applicationName) {
        application = catalog.apps.find(item => item.name === applicationName || item.id === applicationName);
        if (!application) return sendJson(res, 409, { ok: false, error: "That Cloudzy application is no longer listed. Refresh the application catalogue." });
        if (application.minRamMb > plan.memoryMb || application.minVcpu > plan.cpuCores ||
            (application.supportedOsIds.length && !application.supportedOsIds.includes(osTemplateId))) {
          return sendJson(res, 409, { ok: false, error: "This application is not compatible with the selected plan or operating system." });
        }
        const details = await getCloudzyApp(application.id || application.name);
        if (details.enabled === false) return sendJson(res, 409, { ok: false, error: "That Cloudzy application is currently disabled." });
        try {
          applicationParams = validateCloudzyAppParameters(details, body.applicationParams || {});
        } catch (error) {
          if (error.status === 400) return sendJson(res, 400, { ok: false, error: error.message });
          throw error;
        }
      } else if (body.applicationParams && Object.keys(body.applicationParams).length) {
        return sendJson(res, 400, { ok: false, error: "Choose a Cloudzy application before submitting its settings." });
      }
      const cloudzyQuote = await quoteCloudzyPlan({ planId: plan.id, region, billingCycle });
      const supplierPriceCents = Number(cloudzyQuote.grandTotalCents);
      const supplierCurrency = String(cloudzyQuote.currency || "USD").toUpperCase();
      if (!Number.isSafeInteger(supplierPriceCents) || supplierPriceCents <= 0 || supplierCurrency !== "USD") {
        return sendJson(res, 503, { ok: false, error: "Cloudzy could not confirm the final USD price for this VPS configuration." });
      }
      // Keep the order-time quote identical to the public Cloudzy quote endpoint.
      // VerifyFlow's existing Cloudzy margin is 80% on supplier cost.
      const salePriceCents = Math.ceil(supplierPriceCents * 1.80 - 1e-9);
      const expectedPriceCents = Number(body.expectedPriceCents);
      if (!Number.isSafeInteger(expectedPriceCents) || !shownPriceMatches(expectedPriceCents, salePriceCents)) {
        return sendJson(res, 409, { ok: false, error: "The Cloudzy VPS price has changed. Please refresh the quote before paying." });
      }
      selectedProvider = "cloudzy";
      quote = {
        provider: "cloudzy",
        productName: "Cloudzy VPS · " + plan.name + (application ? " · " + application.displayName : ""),
        salePriceCents,
        supplierPriceCents,
        supplierCurrency,
        supplierInput: {
          planId: plan.id, region, osTemplateId, billingCycle,
          applicationName: application?.name || "", applicationId: application?.id || "",
          applicationParams, osTemplateFamily: String(selectedOs.family || "").toLowerCase(),
          retailPriceCents: salePriceCents
        },
        productSnapshot: {
          platform: "Cloudzy VPS",
          planId: plan.id, planName: plan.name, region, regionName: selectedRegion.name,
          osTemplateId, osTemplateName: selectedOs.name, osTemplateFamily: String(selectedOs.family || "").toLowerCase(), billingCycle,
          applicationName: application?.name || null, applicationId: application?.id || null,
          applicationDisplayName: application?.displayName || null,
          applicationCategory: application?.category || null,
          cpuCores: plan.cpuCores, memoryMb: plan.memoryMb, diskGb: plan.diskGb,
          bandwidthTb: plan.bandwidthTb, cloudzyQuote
        }
      };
    } else if (productType === "mobile_proxy") {
      if (process.env.VERCEL_ENV === "production" && (
        process.env.SQUAD_ENVIRONMENT !== "LIVE" ||
        process.env.PROXYCHEAP_FULFILMENT_ENABLED !== "true" ||
        process.env.PROXYCHEAP_AUTOBUY_CONFIRMED !== "true" ||
        !process.env.PROXYCHEAP_API_KEY || !process.env.PROXYCHEAP_API_SECRET
      )) {
        return sendJson(res, 503, { ok: false, error: "Proxy checkout is temporarily unavailable until live Proxy-Cheap fulfilment is fully configured." });
      }
      const selection = openCatalogProductToken(String(body.productId || ""));
      if (selection.provider !== "proxycheap" || selection.productType !== "mobile_proxy") {
        return sendJson(res, 400, { ok: false, error: "Choose a valid Proxy-Cheap proxy plan." });
      }
      selectedProvider = "proxycheap";
      const serviceId = proxycheap.safeId(selection.productId, "service ID");
      const proxyMigration = await getPool().query(
        "SELECT version FROM vf_schema_migrations WHERE version = $1",
        ["021_proxycheap_mobile_proxies"]
      );
      if (proxyMigration.rowCount !== 1) {
        return sendJson(res, 503, { ok: false, error: "Proxy ordering is waiting for a database update. Please try again shortly." });
      }
      const proxyConfig = proxycheap.buildProxyConfig(selection.productId, body.proxyConfig || {}, selection.planId);
      await proxycheap.getSetup(serviceId, selection.planId);
      const supplierQuote = await proxycheap.getPrice(serviceId, proxyConfig);
      const priced = proxycheap.quotePrice(supplierQuote);
      const expectedPriceCents = Number(body.expectedPriceCents);
      if (!Number.isSafeInteger(expectedPriceCents) || !shownPriceMatches(expectedPriceCents, priced.salePriceCents)) {
        return sendJson(res, 409, { ok: false, error: "The proxy price has changed. Request a fresh quote before paying." });
      }
      quote = {
        provider: "proxycheap",
        productName: selection.productName || (proxyConfig.traffic ? "Rotating Proxy · " + proxyConfig.traffic + " GB" : "Static Proxy · " + proxyConfig.quantity + " IP · " + proxyConfig.period.value + " month(s)"),
        salePriceCents: priced.salePriceCents,
        supplierPriceCents: priced.supplierPriceCents,
        supplierCurrency: "USD",
        supplierInput: { serviceId, config: proxyConfig },
        productSnapshot: {
          platform: "Proxy-Cheap Proxy",
          serviceId,
          serviceName: selection.productName || "Rotating Mobile Proxy",
          planId: selection.planId || null,
          trafficGb: proxyConfig.traffic || null, quantity: proxyConfig.quantity || null, period: proxyConfig.period || null,
          supplier: "proxycheap"
        }
      };
    } else if (productType === "smm_service") {
      const productId = String(body.productId || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId)) {
        return sendJson(res, 400, { ok: false, error: "Choose a valid social media product from the catalogue." });
      }
      const productResult = await getPool().query(
        "SELECT id, provider, supplier_service_id, platform, product_name, description, min_quantity, max_quantity, retail_rate_minor_per_1000, supplier_rate, supplier_currency " +
        "FROM vf_smm_products WHERE id = $1 AND is_active = TRUE AND provider = 'justanotherpanel' LIMIT 1",
        [productId]
      );
      if (!productResult.rowCount) return sendJson(res, 404, { ok: false, error: "That social media product is no longer available." });
      const product = productResult.rows[0];
      selectedProvider = String(product.provider);
      const quantity = Number(body.quantity);
      if (!Number.isSafeInteger(quantity) || quantity < Number(product.min_quantity) || quantity > Number(product.max_quantity)) {
        return sendJson(res, 400, { ok: false, error: "Choose a quantity within the supplier's limits." });
      }
      let target;
      try {
        target = new URL(String(body.targetUrl || "").trim());
        if (!["https:", "http:"].includes(target.protocol) || target.username || target.password) throw new Error("invalid");
      } catch {
        return sendJson(res, 400, { ok: false, error: "Enter a valid public profile or content URL." });
      }
      let supplierRate = product.supplier_rate == null ? null : Number(product.supplier_rate);
      // Price from the supplier's live rate, so a supplier price change never slips through.
      const live = await liveRateFor(product.supplier_service_id);
      if (live.status === "gone") {
        await getPool().query("UPDATE vf_smm_products SET is_active = FALSE, updated_at = NOW() WHERE id = $1", [product.id]).catch(() => {});
        return sendJson(res, 404, { ok: false, error: "That social media product is no longer available from the supplier. Refresh the catalogue." });
      }
      if (live.status === "live" && !(Math.abs(live.rate - supplierRate) < 1e-9)) {
        supplierRate = live.rate;
        keepAlive(syncSmmPrices({ pool: getPool() }).catch(() => {}));
      }
      if (live.status === "live" && ((live.min && quantity < live.min) || (live.max && quantity > live.max))) {
        return sendJson(res, 400, { ok: false, error: "The supplier now accepts " + live.min + " to " + live.max + " for this service. Adjust the quantity and try again." });
      }
      const smmPrice = calculateSmmOrderPrice({
        supplierRate,
        supplierCurrency: product.supplier_currency,
        quantity,
        usdNgnRate: process.env.VERIFYFLOW_USD_NGN_RATE
      });
      if (!smmPrice) {
        return sendJson(res, 503, { ok: false, error: "The supplier price for this service could not be verified. Please contact support." });
      }
      const supplierPriceCents = smmPrice.supplierPriceCents;
      // Reseller API orders get the reseller discount (never below the supplier's cost).
      const salePriceCents = deps.apiUser
        ? require("../../lib/reseller-api").resellerPriceCents(smmPrice.salePriceCents, supplierPriceCents)
        : smmPrice.salePriceCents;
      // Never charge more than the price the customer was shown; a lower live price is passed on.
      const shownSmmCents = Number(body.expectedPriceCents);
      if (body.expectedPriceCents != null && Number.isSafeInteger(shownSmmCents) && shownSmmCents > 0 && salePriceCents > shownSmmCents && !referral) {
        const usd = cents => "$" + (cents / 100).toFixed(2);
        return sendJson(res, 409, {
          ok: false, code: "PRICE_CHANGED", priceCents: salePriceCents,
          error: "The supplier's price changed: this order is now " + usd(salePriceCents) + " instead of " + usd(shownSmmCents) + ". Review the new price and tap pay again."
        });
      }
      const productName = String(product.platform) + " " + String(product.product_name);
      quote = {
        provider: selectedProvider, productName, salePriceCents, supplierPriceCents,
        supplierCurrency: "USD",
        supplierInput: {
          serviceId: String(product.supplier_service_id),
          supplierRate,
          supplierRateCurrency: String(product.supplier_currency || "").toUpperCase(),
          link: target.toString(),
          quantity
        },
        productSnapshot: {
          productId: String(product.id), platform: String(product.platform),
          productName: String(product.product_name), supplierServiceId: String(product.supplier_service_id),
          supplier: selectedProvider, quantity, targetUrl: target.toString(),
          supplierRate: supplierRate,
          supplierRateCurrency: String(product.supplier_currency || "").toUpperCase(),
          retailRateMinorPer1000: smmPrice.retailRateMinorPer1000,
          minQuantity: Number(product.min_quantity), maxQuantity: Number(product.max_quantity)
        }
      };
    } else {
      // The customer only submits an encrypted catalogue selection. Supplier
      // identity, raw inventory IDs and country routing are resolved server-side.
      const selection = openCatalogProductToken(String(body.productId || ""));
      if (selection.productType !== productType) {
        return sendJson(res, 400, { ok: false, error: "That product selection does not match the selected service. Refresh the catalogue." });
      }
      selectedProvider = selection.provider;
      if (selection.provider === "bitcall") {
        return sendJson(res, 409, { ok: false, error: "This supplier has been retired. Refresh the catalogue and select an available VerifyFlow product." });
      }
      const input = {
        productId: selection.productId,
        country: selection.country,
        countryId: selection.countryId,
        countryCode: selection.countryCode,
        providerCountry: selection.providerCountry,
        operator: selection.operator,
        productName: selection.productName,
        durationDays: Number(body.durationDays),
        provider: selection.provider,
        verificationType: String(body.verificationType || "sms").toLowerCase()
      };
      quote = selection.provider === "fivesim" && productType === "sms_otp"
        ? await fivesim.quoteOtpProduct(selection.productId, selection.country, selection.providerCountry, selection.operator)
        : selection.provider === "herosms" && productType === "sms_otp"
          ? await herosms.quoteOtpProduct(selection.productId, selection.country, selection.countryId)
        : selection.provider === "voidmob" && productType === "long_term_number"
          ? await voidmob.quoteLongTermNumber(selection.productId, body.durationDays)
          : selection.provider === "voidmob" && productType === "dedicated_number"
            ? await voidmob.quoteDedicatedNumber(selection.country)
            : null;
      if (!quote) return sendJson(res, 400, { ok: false, error: "That supplier is no longer supported. Refresh the catalogue and choose an available product." });
      // Never charge more than the price the customer was shown. A lower live
      // price is passed on; a higher one is shown for the customer to confirm.
      const shownPriceCents = Number(body.expectedPriceCents);
      if (body.expectedPriceCents != null && Number.isSafeInteger(shownPriceCents) && shownPriceCents > 0 &&
          quote.salePriceCents > shownPriceCents) {
        const usd = cents => "$" + (cents / 100).toFixed(2);
        return sendJson(res, 409, {
          ok: false, code: "PRICE_CHANGED", priceCents: quote.salePriceCents,
          error: "The price changed from " + usd(shownPriceCents) + " to " + usd(quote.salePriceCents) + " since you opened this product. Review the new price and tap pay again."
        });
      }
    }
    traceCheckout("supplier_quote_ready");

    const fulfilmentSwitches = {
      fivesim: Boolean(process.env.FIVESIM_API_KEY) && process.env.FIVESIM_FULFILMENT_ENABLED === "true" && process.env.FIVESIM_AUTOBUY_CONFIRMED === "true",
      herosms: Boolean(process.env.HEROSMS_API_KEY) && process.env.HEROSMS_FULFILMENT_ENABLED === "true" && process.env.HEROSMS_AUTOBUY_CONFIRMED === "true",
      voidmob: Boolean(process.env.VOIDMOB_API_KEY) && process.env.VOIDMOB_FULFILMENT_ENABLED === "true" && process.env.VOIDMOB_AUTOBUY_CONFIRMED === "true",
      justanotherpanel: process.env.JUSTANOTHERPANEL_FULFILMENT_ENABLED === "true" && process.env.JUSTANOTHERPANEL_AUTOBUY_CONFIRMED === "true",
      cloudzy: process.env.CLOUDZY_FULFILMENT_ENABLED === "true" && process.env.CLOUDZY_AUTOBUY_CONFIRMED === "true" && process.env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED === "true" && Boolean(process.env.CRON_SECRET),
      proxycheap: Boolean(process.env.PROXYCHEAP_API_KEY && process.env.PROXYCHEAP_API_SECRET) && process.env.PROXYCHEAP_FULFILMENT_ENABLED === "true" && process.env.PROXYCHEAP_AUTOBUY_CONFIRMED === "true",
      openprovider: productType === "business_email" && businessEmail.fulfilmentConfigured(),
      manual: process.env.VERIFYFLOW_MANUAL_FULFILMENT_ENABLED === "true"
    };
    if (!Object.hasOwn(fulfilmentSwitches, selectedProvider)) {
      return sendJson(res, 400, { ok: false, error: "Choose a supported supplier." });
    }
    const businessEmailManualFallback = productType === "business_email" &&
      businessEmail.manualCheckoutConfigured();
    if (String(config.environment || "").toUpperCase() === "LIVE" &&
        (process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true" ||
          (!fulfilmentSwitches[selectedProvider] && !businessEmailManualFallback))) {
      return sendJson(res, 503, {
        ok: false,
        error: "Live customer orders are still locked until payments, supplier auto-buy and fulfilment launch checks are complete."
      });
    }

    if (!Number.isSafeInteger(quote.salePriceCents) || quote.salePriceCents <= 0 ||
        (productType !== "smm_service" && productType !== "business_email" && (!Number.isSafeInteger(quote.supplierPriceCents) || quote.supplierPriceCents <= 0))) {
      return sendJson(res, 503, { ok: false, error: "A current price could not be confirmed for this product." });
    }

    // Referred customers pay the referral price list (normal price + 5%), which funds the
    // referrer's commission. Never more than the price the customer was shown.
    if (referral && referral.referrerUserId) {
      const shownPrice = body.expectedPriceCents != null ? Number(body.expectedPriceCents) : null;
      const priced = priceReferredCheckout(quote.salePriceCents, shownPrice);
      if (priced.priceChanged) {
        const usd = cents => "$" + (cents / 100).toFixed(2);
        return sendJson(res, 409, {
          ok: false, code: "PRICE_CHANGED", priceCents: priced.priceCents,
          error: "The price changed to " + usd(priced.priceCents) + " since you opened this product. Review the new price and tap pay again."
        });
      }
      if (priced.commissionCents > 0) {
        quote.referral = {
          code: referral.code, referrerUserId: referral.referrerUserId, percent: UPLIFT_PERCENT,
          orderValueCents: priced.orderValueCents, commissionCents: priced.commissionCents
        };
      }
      quote.salePriceCents = priced.chargedCents;
    }
    traceCheckout("referral_pricing_ready");

    const exportServiceConfirmed = body.exportServiceConfirmed === true;
    const tax = calculateVat(quote.salePriceCents, billingCountry, exportServiceConfirmed);
    if (productType === "rdp_server") {
      // Current renewal worker only supports monthly billing. Non-monthly Cloudzy
      // terms are prepaid for their selected cycle and never enter monthly renewal.
      quote.supplierInput.renewalPriceCents =
        String(quote.supplierInput.billingCycle || "monthly").toLowerCase() === "monthly"
          ? tax.totalUsdMinor : null;
    }

    if (paymentMethod === "wallet") {
      const walletProviderMigration = await getPool().query(
        "SELECT version FROM vf_schema_migrations WHERE version = $1",
        ["026_wallet_payment_provider"]
      );
      if (walletProviderMigration.rowCount !== 1) {
        return sendJson(res, 503, { ok: false, error: "Wallet checkout is waiting for a database update. Please try again shortly." });
      }
      try {
        const result = await createWalletOrder({
          user, checkoutKey, productType, selectedProvider, quote, tax,
          billingCountry,
          sandboxMode: String(config.environment || "").toUpperCase() !== "LIVE"
        });
        return sendJson(res, 200, result);
      } catch (error) {
        if (error.code === "WALLET_INSUFFICIENT_FUNDS") return sendJson(res, 402, { ok: false, error: error.message });
        if (error.code === "CHECKOUT_ALREADY_EXISTS") return sendJson(res, 409, { ok: false, error: error.message });
        throw error;
      }
    }

    const checkoutAmount = paymentMethod === "nowpayments"
      ? { currency: "USD", amountMinor: tax.totalUsdMinor, usdNgnRate: null }
      : getCheckoutAmount(tax.totalUsdMinor, billingCountry);
    const paymentCurrency = checkoutAmount.currency;
    // Squad minimum applies only to Squad; crypto invoices are priced in USD.
    const minimumCharge = paymentMethod === "squad" ? applySquadMinimum(checkoutAmount.amountMinor, paymentCurrency) : { amountMinor: checkoutAmount.amountMinor, walletSurplusMinor: 0 };
    const paymentAmountMinor = minimumCharge.amountMinor;
    const walletSurplusMinor = minimumCharge.walletSurplusMinor;
    const subtotalCheckoutAmount = paymentMethod === "nowpayments"
      ? { currency: "USD", amountMinor: quote.salePriceCents }
      : getCheckoutAmount(quote.salePriceCents, billingCountry);
    const subtotalPaymentMinor = subtotalCheckoutAmount.amountMinor;
    const vatPaymentMinor = paymentAmountMinor - subtotalPaymentMinor - walletSurplusMinor;

    const pool = getPool();
    const existing = await pool.query(
      "SELECT o.id, o.order_number, o.status, p.payment_reference, p.checkout_url, p.status AS payment_status, p.amount_minor, p.currency " +
      "FROM vf_orders o LEFT JOIN LATERAL (SELECT payment_reference, checkout_url, status, amount_minor, currency FROM vf_payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
      "WHERE o.user_id = $1 AND o.checkout_key = $2 LIMIT 1",
      [user.id, checkoutKey]
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (row.checkout_url && row.payment_status !== "paid") {
        return sendJson(res, 200, {
          ok: true, checkoutUrl: row.checkout_url, paymentReference: row.payment_reference,
          orderNumber: row.order_number, amountMinor: Number(row.amount_minor), currency: String(row.currency || paymentCurrency), reused: true
        });
      }
      return sendJson(res, 409, {
        ok: false,
        error: row.payment_status === "paid"
          ? "This checkout has already been paid. View your order in your account."
          : "This checkout is already being processed. Refresh your account orders."
      });
    }

    const orderId = randomUUID();
    const orderSuffix = randomBytes(6).toString("hex").toUpperCase();
    const orderNumber = "VF-" + orderSuffix;
    const paymentReference = "VF_" + randomBytes(12).toString("hex").toUpperCase();
    const orderIdempotencyKey = "vf-order-" + orderId.replace(/-/g, "");
    // Sandbox orders exercise the payment flow but can never create a live supplier job.
    const sandboxMode = String(config.environment || "").toUpperCase() !== "LIVE";
    const metadata = {
      platform: quote.productSnapshot?.platform || productType,
      ...(sandboxMode ? { sandboxTest: true, noFulfilment: true } : {}),
      ...(quote.referral && !sandboxMode ? { referral: quote.referral } : {}),
      checkout: {
        billingCountry,
        productSnapshot: quote.productSnapshot,
        supplierInput: quote.supplierInput,
        supplierPriceCents: quote.supplierPriceCents,
        retailPriceCents: quote.salePriceCents,
        retailTotalCents: tax.totalUsdMinor,
        vatRate: tax.rate,
        vatAmountMinor: tax.vatMinor,
        vatCurrency: "USD",
        vatPaymentMinor,
        subtotalPaymentMinor,
        retailCurrency: "USD",
        paymentAmountMinor,
        walletSurplusMinor,
        currency: paymentCurrency,
        usdNgnRate: checkoutAmount.usdNgnRate,
        checkoutCreatedAt: new Date().toISOString()
      }
    };

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO vf_orders (id, user_id, order_number, provider, product_type, product_name, status, currency, subtotal_minor, total_minor, idempotency_key, checkout_key, metadata) " +
        "VALUES ($1, $2, $3, $4, $5, $6, 'awaiting_payment', $7, $8, $9, $10, $11, $12::jsonb)",
        [orderId, user.id, orderNumber, quote.provider || selectedProvider, productType, quote.productName, paymentCurrency, subtotalPaymentMinor, paymentAmountMinor,
          orderIdempotencyKey, checkoutKey, JSON.stringify(metadata)]
      );
      await client.query(
        "INSERT INTO vf_payments (order_id, payment_reference, currency, amount_minor, status, provider) " +
        "VALUES ($1, $2, $3, $4, 'initiated', $5)",
        [orderId, paymentReference, paymentCurrency, paymentAmountMinor, paymentMethod]
      );
      if (productType === "business_email") {
        await businessEmail.persistCheckoutSelection(client, { userId: user.id, orderId, quote });
      }
      await client.query("COMMIT");
      traceCheckout("order_and_payment_rows_committed");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      if (error.code === "23505") {
        return sendJson(res, 409, { ok: false, error: "This checkout has already been started. Refresh your account orders." });
      }
      throw error;
    } finally {
      client.release();
    }

    try {
      let checkoutUrl = "";
      let providerResponse = {};
      let transactionReference = null;
      if (paymentMethod === "squad") {
        const initialized = await initiateSquadPayment({
          email: user.email, customerName: user.full_name,
          amountMinor: paymentAmountMinor, currency: paymentCurrency,
          reference: paymentReference,
          callbackUrl: require("../../lib/public-url").publicAppUrl() +
            "/payment-return.html?paymentReference=" + encodeURIComponent(paymentReference),
          metadata: { type: "product_order", orderId, orderNumber, userId: user.id }
        });
        traceCheckout("squad_session_ready");
        checkoutUrl = initialized.checkoutUrl;
        providerResponse = initialized.raw;
      } else if (paymentMethod === "nowpayments") {
        const base = require("../../lib/public-url").publicAppUrl();
        const initialized = await createInvoice({
          amountMinor: paymentAmountMinor, orderId: paymentReference,
          description: "VerifyFlow order " + orderNumber,
          successUrl: base + "/payment-return.html?paymentReference=" + encodeURIComponent(paymentReference),
          cancelUrl: base + "/account.html?panel=orders"
        });
        checkoutUrl = initialized.invoiceUrl;
        transactionReference = initialized.invoiceId;
        providerResponse = initialized.raw;
        traceCheckout("nowpayments_invoice_ready");
      }
      await pool.query(
        "UPDATE vf_payments SET checkout_url = $2, transaction_reference = $3, status = 'pending', provider_response = $4::jsonb, updated_at = NOW() WHERE payment_reference = $1",
        [paymentReference, checkoutUrl, transactionReference, JSON.stringify(providerResponse)]
      );
      await pool.query(
        "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'checkout_created', $2, $3::jsonb)",
        [orderId, "Secure " + paymentCurrency + " " + (paymentMethod === "nowpayments" ? "NOWPayments crypto" : "Squad") + " checkout was created.", JSON.stringify({ paymentReference, amountMinor: paymentAmountMinor, subtotalMinor: subtotalPaymentMinor, vatMinor: vatPaymentMinor, walletSurplusMinor, vatRate: tax.rate, currency: paymentCurrency, retailUsdMinor: quote.salePriceCents, retailUsdTotalMinor: tax.totalUsdMinor, vatUsdMinor: tax.vatMinor, usdNgnRate: checkoutAmount.usdNgnRate })]
      );
      traceCheckout("checkout_response_ready");
      return sendJson(res, 200, {
        ok: true, checkoutUrl, paymentReference,
        orderNumber, productName: quote.productName, amountMinor: paymentAmountMinor, currency: paymentCurrency,
        usdAmountMinor: quote.salePriceCents, vatRate: tax.rate, vatAmountUsdMinor: tax.vatMinor, totalUsdAmountMinor: tax.totalUsdMinor, subtotalAmountMinor: subtotalPaymentMinor, vatAmountMinor: vatPaymentMinor, walletCreditMinor: walletSurplusMinor, usdNgnRate: checkoutAmount.usdNgnRate,
        provider: paymentMethod,
        note: "Payment is verified against the amount and currency received from the selected gateway before supplier fulfilment begins."
      });
    } catch (error) {
      await pool.query(
        "UPDATE vf_payments SET status = 'failed', provider_status = 'INITIALIZATION_FAILED', updated_at = NOW() WHERE payment_reference = $1",
        [paymentReference]
      ).catch(() => {});
      await pool.query(
        "UPDATE vf_orders SET status = 'failed', updated_at = NOW() WHERE id = $1 AND status = 'awaiting_payment'",
        [orderId]
      ).catch(() => {});
      await pool.query(
        "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'checkout_failed', 'The selected payment gateway could not initialize the checkout session.', $2::jsonb)",
        [orderId, JSON.stringify({ paymentMethod, code: error.code || "PAYMENT_INITIALIZATION_FAILED", providerCode: error.providerCode || null, providerStatus: error.status || error.httpStatus || null, providerMessage: error.providerMessage || null })]
      ).catch(() => {});
      console.error("[orders/create/" + paymentMethod + "]", JSON.stringify({
        code: error.code || "PAYMENT_INITIALIZATION_FAILED",
        providerCode: error.providerCode || null,
        providerStatus: error.status || error.httpStatus || null,
        providerMessage: String(error.providerMessage || error.message || "No provider message").slice(0, 240),
        amountMinor: paymentAmountMinor,
        currency: paymentCurrency
      }));
      return sendJson(res, 502, { ok: false, error: "Secure checkout could not be started. No supplier order was placed." });
    }
  } catch (error) {
    console.error("[orders/create]", error.code || error.message);
    const status = error.status === 400 ? 400 : error.status === 403 ? 403 : error.status === 404 ? 404 : error.status === 409 ? 409 :
      ["VAT_SETUP_INCOMPLETE","VAT_INVOICE_CONFIGURATION_REQUIRED","TAX_INVOICE_NUMBER_FAILED"].includes(error.code) ? 503 :
      ["VAT_COUNTRY_REQUIRED","EXPORT_SERVICE_DECLARATION_REQUIRED"].includes(error.code) ? 400 :
      error.code === "SUPPLIER_NOT_CONFIGURED" ? 503 :
      error.code === "COUNTRY_UNAVAILABLE" || error.code === "INVALID_DURATION" ? 400 : 503;
    const messages = {
      COUNTRY_UNAVAILABLE: "This service is not currently available in the selected country.",
      PRODUCT_UNAVAILABLE: "That product is currently unavailable. Please refresh the catalogue.",
      PRODUCT_NOT_FOUND: "That product could not be found. Please refresh the catalogue.",
      INVALID_DURATION: "Choose one of the available rental periods.",
      FIVESIM_PRODUCT_UNAVAILABLE: "That number is sold out right now. Refresh the catalogue or choose another service.",
      VOIDMOB_RENTAL_UNAVAILABLE: "That rental period is no longer available. Refresh the catalogue and choose another option.",
      VOIDMOB_DEDICATED_UNAVAILABLE: "Dedicated numbers are currently out of stock for that country.",
      VOIDMOB_DURATION_INVALID: "Choose a 3, 7, 14 or 30 day rental.",
      SQUAD_CONFIG_MISSING: "Squad checkout is not fully configured yet.",
      CHECKOUT_BILLING_COUNTRY_REQUIRED: "Choose a billing country before continuing to USD checkout.",
      VAT_SETUP_INCOMPLETE: "Nigerian VAT settings are incomplete. Checkout is paused until the registered business tax details are configured.",
      VAT_INVOICE_CONFIGURATION_REQUIRED: "Checkout is paused until the business TIN and registration number are configured for compliant invoicing.",
      VAT_COUNTRY_REQUIRED: "Choose your billing country so VerifyFlow can calculate the correct tax.",
      EXPORT_SERVICE_DECLARATION_REQUIRED: "Confirm that you are a non-resident person outside Nigeria and the service is supplied to you outside Nigeria, not to a Nigerian permanent establishment, to apply the Nigerian exported-service VAT treatment.",
      TAX_INVOICE_NUMBER_FAILED: "A tax invoice could not be created. No wallet payment was taken.",
      SUPPLIER_NOT_CONFIGURED: "The supplier catalogue is temporarily unavailable.",
      SUPPLIER_PRICE_INVALID: "A current product price could not be confirmed.",
      INVALID_PRODUCT: "Please select a valid product from the catalogue.",
      INVALID_CATALOG_SELECTION: "That product selection is no longer valid. Refresh the catalogue and try again.",
      OPENPROVIDER_PRICING_NOT_CONFIGURED: "Business Email pricing is being configured. Please try again later.",
      MANUAL_SERVICE_NOT_FOUND: "Choose a valid VerifyFlow hosting or SSL product.",
      MANUAL_SERVICE_DETAILS_INVALID: "Enter the domain name and setup details before checkout.",
      BUSINESS_EMAIL_DOMAIN_NOT_OWNED: "Choose a domain that is registered in your VerifyFlow account.",
      BUSINESS_EMAIL_MAILBOX_EXISTS: "One or more selected mailbox addresses already exist for this domain. Choose different prefixes.",
      BUSINESS_EMAIL_WEAK_PASSWORD: "Each mailbox needs a strong password of at least 12 characters.",
      BUSINESS_EMAIL_DUPLICATE_PREFIX: "Each mailbox must have a different address prefix.",
      BUSINESS_EMAIL_INVALID_PREFIX: "One of the mailbox address prefixes is invalid.",
      BUSINESS_EMAIL_ENCRYPTION_NOT_CONFIGURED: "Secure mailbox storage is not ready yet. Please try again later."
    };
    return sendJson(res, status, { ok: false, error: messages[error.code] || "We couldn't prepare this order. Please refresh the catalogue and try again." });
  }
};
