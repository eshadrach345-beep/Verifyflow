"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = file => fs.readFileSync(file, "utf8");

const orderCreate = read("api-handlers/orders/create.js");
const walletDeposit = read("api-handlers/wallet/deposit.js");
const fulfilment = read("lib/fulfilment.js");
const smm = read("lib/smm-service.js");
const catalogue = read("api-handlers/catalog.js");
const smmCatalog = read("lib/smm-catalog.js");
const adminSmm = read("admin-smm-products.js");
const adminHtml = read("admin.html");
const checkout = read("dashboard-checkout.js");
const dashboard = read("dashboard.html");
const refresh = read("api-handlers/orders/refresh.js");
const proxyQuote = read("api-handlers/proxies/quote.js");
const apiRoutes = read("api/index.js");
const adminSuppliers = read("api-handlers/admin/suppliers.js");
const adminFulfilment = read("api-handlers/admin/fulfilment.js");
const adminFulfilmentUi = read("admin-fulfilment.js");

const telegram = read("lib/telegram.js");
const dynadot = read("lib/dynadot.js");
const businessEmail = read("lib/business-email.js");
const securityMigration = read("db/migrations/030_restrict_public_role_privileges.sql");

assert.ok(orderCreate.includes('productType === "manual_service"') && orderCreate.includes('selectedProvider = "manual"'),
  "Hosting and SSL orders must use manual fulfilment");
assert.ok(orderCreate.includes('productType === "business_email"') && orderCreate.includes("businessEmail.quoteBusinessEmail") &&
  orderCreate.includes('selectedProvider = "openprovider"'), "Business Email must quote through Openprovider");
assert.ok(orderCreate.includes('productType === "mobile_proxy"') && orderCreate.includes("proxycheap.getPrice") &&
  orderCreate.includes("proxycheap.quotePrice"), "Mobile proxies must use a server-side ProxyCheap retail quote");
assert.ok(orderCreate.includes('productType === "smm_service"') && orderCreate.includes("provider = 'justanotherpanel'") &&
  orderCreate.includes("calculateSmmOrderPrice"), "Social/marketing checkout must use published JAP products and server pricing");
assert.ok(orderCreate.includes("RDP and VPS services are handled manually") &&
  orderCreate.includes('productType === "rdp_server"') && !orderCreate.includes("cloudzy"),
  "RDP/VPS orders must be rejected for manual support, with no automated Cloudzy checkout");
assert.ok(/four approved supplier integrations/i.test(orderCreate),
  "Products unsupported by the four suppliers must fail closed before payment");
assert.doesNotMatch(orderCreate, /cloudzy|bitcall|fivesim|voidmob|namesilo|resellerspanel/i,
  "New checkout must not select or call a retired supplier");
const switches = orderCreate.slice(orderCreate.indexOf("const fulfilmentSwitches = {"),
  orderCreate.indexOf("if (!Object.hasOwn(fulfilmentSwitches"));
for (const provider of ["justanotherpanel:", "proxycheap:", "openprovider:", "manual:"]) assert.ok(switches.includes(provider));
assert.doesNotMatch(switches, /cloudzy|bitcall|fivesim|voidmob|namesilo|resellerspanel/i);

assert.ok(catalogue.includes("SMS verification, including Telegram, WhatsApp and Facebook codes") &&
  catalogue.includes("Not yet supported by the four approved supplier integrations"),
  "Telegram and other SMS activations must remain explicitly unsupported until an approved supplier is verified");
assert.doesNotMatch(catalogue, /fivesim|voidmob|cloudzy|bitcall|namesilo/i,
  "The public catalogue must not query or expose retired suppliers");
assert.ok(catalogue.includes("proxycheap.quotePrice") && catalogue.includes("VerifyFlow Mobile Proxy"),
  "Only customer-safe, retail-priced mobile proxy packages may be listed");
assert.ok(smmCatalog.includes("justanotherpanel") && smm.includes('action: "add"') && smm.includes('action: "status"'),
  "JAP social/marketing ordering and status polling must remain available");
assert.ok(dashboard.includes("RDP &amp; VPS · Manual quote") && dashboard.includes("eSIM · Not yet supported") &&
  dashboard.includes("HLR · Not yet supported") && dashboard.includes("WebPhone · Not yet supported"),
  "Unsupported products and manual server categories must be labelled clearly");
assert.ok(!dashboard.includes("/api/proxies/catalog") && !apiRoutes.includes('"proxies/catalog"'),
  "The raw ProxyCheap service/plan ID catalogue must not be exposed to customers");
assert.ok(proxyQuote.includes('productName: "VerifyFlow Mobile Proxy"') &&
  !proxyQuote.includes('provider: "proxycheap"') &&
  !proxyQuote.includes("supplierPriceCents: quote.supplierPriceCents"),
  "Proxy quotes must expose the VerifyFlow retail price, not supplier identity or raw supplier cost");

assert.ok(adminSuppliers.includes('provider: "dynadot"') && adminSuppliers.includes('provider: "openprovider"') &&
  adminSuppliers.includes('provider: "justanotherpanel"') && adminSuppliers.includes('provider: "proxycheap"'));
assert.doesNotMatch(adminSuppliers, /cloudzy|bitcall|namesilo|resellerspanel/i,
  "Admin supplier monitor must show only the four approved suppliers");
assert.ok(!apiRoutes.includes('"cloudzy/catalog"') && !apiRoutes.includes('"cloudzy/app"') &&
  !apiRoutes.includes('"cloudzy/quote"') && !apiRoutes.includes('"admin/webcall-config"') &&
  !apiRoutes.includes('"cron/cloudzy-renewals"'), "Retired supplier routes must not be registered");
assert.ok(adminFulfilment.includes('if (current.status === "unknown")') &&
  !adminFulfilment.includes("retry_unknown") && !adminFulfilment.includes('current.provider === "voidmob"'),
  "Unknown supplier outcomes must never be automatically retried");
assert.ok(adminFulfilmentUi.includes('new Set(["openprovider", "justanotherpanel", "proxycheap"])') &&
  adminFulfilmentUi.includes('"Retired supplier · manual review"') &&
  !adminFulfilmentUi.includes("retry_unknown") &&
  !adminFulfilmentUi.includes("supplierSnapshot.voidMob"),
  "Admin queue must show actions only for approved suppliers and keep retired orders review-only.");

assert.ok(fulfilment.includes("SUPPLIER_RETIRED") && fulfilment.includes("supplierRetired") &&
  fulfilment.includes("provisionProxyCheapMobile") && fulfilment.includes("placeSmmOrder") &&
  !/cloudzy\.(?:get|create|quote|place|renew)|fivesim\.|voidmob\./i.test(fulfilment),
  "Fulfilment must safely preserve retired orders without calling retired supplier APIs");

assert.ok(dynadot.includes("getDomainRecords") && dynadot.includes("addDomainRecords"),
  "Dynadot must manage domain DNS records");
assert.ok(businessEmail.includes("configureDynadotDns") && businessEmail.includes("provider='dynadot'") &&
  businessEmail.includes("BUSINESS_EMAIL_DNS_NOT_DYNADOT") && !businessEmail.includes("namesilo"),
  "Business Email DNS and domain ownership must depend on Dynadot, not NameSilo");
assert.ok(refresh.includes("refreshDynadotOrder") && refresh.includes("refreshLegacyRegistrarOrder") &&
  refresh.includes("no longer sends status requests"), "Historical registrar orders must remain visible without calls to retired registrars");
assert.ok(securityMigration.includes("REVOKE ALL PRIVILEGES ON ALL TABLES") &&
  securityMigration.includes("REVOKE ALL PRIVILEGES ON ALL SEQUENCES") &&
  securityMigration.includes("ALTER DEFAULT PRIVILEGES FOR ROLE postgres"),
  "The database security migration must revoke public-role grants and prevent future app-owned grants");

assert.ok(telegram.includes("TELEGRAM_BOT_TOKEN") && telegram.includes("TELEGRAM_ADMIN_CHAT_ID") &&
  telegram.includes("notifyWalletDeposit") && telegram.includes("notifySupplierOrder"),
  "The Telegram admin bot must remain enabled for wallet and supplier notifications");
for (const provider of ["dynadot", "openprovider", "justanotherpanel", "proxycheap"]) {
  assert.ok(telegram.includes(provider + ":"), "Telegram admin alerts must recognise " + provider);
}
assert.ok(orderCreate.includes("paymentAmountMinor") && orderCreate.includes("paymentCurrency") &&
  orderCreate.includes('const paymentMethod = String(body.paymentMethod || "wallet").toLowerCase();') &&
  orderCreate.includes('if (paymentMethod !== "wallet")'),
  "The existing verified wallet checkout protections must remain intact");
assert.ok(orderCreate.includes('process.env.VERCEL_ENV === "production" && process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true"') &&
  walletDeposit.includes('process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true"'),
  "Live wallet orders and deposits must remain behind explicit production configuration gates");
console.log("VerifyFlow routing audit passed (four approved suppliers, Telegram safety, manual hosting/VPS, retired-provider blocks, ProxyCheap privacy, Dynadot DNS and database hardening).");
