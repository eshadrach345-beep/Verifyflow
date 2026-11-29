"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { getDatabaseUrl } = require("../lib/auth");
const { REQUIRED_MIGRATIONS, REQUIRED_TABLES, buildLaunchChecks } = require("../lib/launch-readiness");

function makeEnv(overrides = {}) {
  return {
    VERIFYFLOW_ADMIN_EMAILS: "owner@example.com",
    WEBSITE_BUILDER_AI_API_KEY: "builder-secret-present",
    WEBSITE_BUILDER_AI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai",
    WEBSITE_BUILDER_AI_MODEL: "gemini-3.1-flash-lite",
    SQUAD_SECRET_KEY: "squad-secret-present",
    SQUAD_API_BASE_URL: "https://sandbox-api-d.squadco.com",
    SQUAD_WEBHOOK_URL: "https://verifyflow.us.ci/api/payments/squad-webhook",
    NOWPAYMENTS_API_KEY: "nowpayments-key-present",
    NOWPAYMENTS_IPN_SECRET: "nowpayments-ipn-secret-present",
    TELEGRAM_BOT_TOKEN: "telegram-bot-token-present",
    TELEGRAM_ADMIN_CHAT_ID: "telegram-chat-id-present",
    VERIFYFLOW_TELEGRAM_TEST_CONFIRMED: "true",
    VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
    NAMESILO_API_KEY: "namesilo-key-present",
    PROXYCHEAP_API_KEY: "proxy-key-present",
    PROXYCHEAP_API_SECRET: "proxy-secret-present",
    PROXYCHEAP_WEBHOOK_SECRET: "proxy-webhook-secret-present",
    PROXYCHEAP_FULFILMENT_ENABLED: "true",
    PROXYCHEAP_AUTOBUY_CONFIRMED: "true",
    JUSTANOTHERPANEL_API_KEY: "jap-key-present",
    JUSTANOTHERPANEL_FULFILMENT_ENABLED: "true",
    JUSTANOTHERPANEL_AUTOBUY_CONFIRMED: "true",
    VERIFYFLOW_SQUAD_WEBHOOK_CONFIRMED: "true",
    VERIFYFLOW_LEGAL_BUSINESS_NAME: "Example Trading Ltd",
    VERIFYFLOW_BUSINESS_ADDRESS: "Business address supplied by owner",
    VERIFYFLOW_SUPPORT_EMAIL: "support@example.com",
    VERIFYFLOW_POLICIES_REVIEWED: "true",
    VERIFYFLOW_VAT_ENABLED: "true",
    VERIFYFLOW_VAT_REGISTERED: "true",
    VERIFYFLOW_VAT_COUNTRY: "NG",
    VERIFYFLOW_VAT_RATE: "0.075",
    VERIFYFLOW_TAX_ID: "TIN-TEST-123",
    VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER: "BN-TEST-123",
    VERIFYFLOW_TAX_SETUP_CONFIRMED: "true",
    VERIFYFLOW_REFUND_PROCESS_CONFIRMED: "true",
    ...overrides
  };
}
function readyDatabase() {
  return { connected: true, tables: REQUIRED_TABLES.slice(), migrations: REQUIRED_MIGRATIONS.slice() };
}
function get(checks, id) { return checks.find(item => item.id === id); }

const complete = buildLaunchChecks(makeEnv(), readyDatabase());
const squadUsdFlagOff = buildLaunchChecks(makeEnv({ SQUAD_INTERNATIONAL_ENABLED: "false" }), readyDatabase());
assert.equal(get(squadUsdFlagOff, "usd_checkout").required, false);
assert.match(get(squadUsdFlagOff, "usd_checkout").message, /USD.*every billing country/i);

assert.equal(complete.some(item => item.required && item.status === "needs_action"), true);
assert.equal(get(complete, "database").status, "ready");
assert.equal(get(complete, "website_builder_ai").status, "review");
const missingWebsiteBuilderAi = buildLaunchChecks(makeEnv({
  WEBSITE_BUILDER_AI_API_KEY: undefined,
  WEBSITE_BUILDER_AI_BASE_URL: "http://example.com",
  WEBSITE_BUILDER_AI_MODEL: undefined
}), readyDatabase());
assert.equal(get(missingWebsiteBuilderAi, "website_builder_ai").status, "needs_action");
assert.equal(get(complete, "squad_credentials").status, "review");
assert.equal(get(complete, "squad_api_endpoint").status, "review");
const keyOnlySquad = buildLaunchChecks(makeEnv({ SQUAD_API_BASE_URL: undefined }), readyDatabase());
assert.equal(get(keyOnlySquad, "squad_credentials").status, "review", "a configured Squad secret must not be reported missing when its endpoint check is separate");
assert.equal(get(keyOnlySquad, "squad_api_endpoint").status, "needs_action");
assert.equal(get(complete, "squad_webhook").status, "review");
assert.equal(get(complete, "nowpayments_credentials").status, "review");
assert.equal(get(complete, "telegram_notifications").status, "ready");
const telegramNotYetTested = buildLaunchChecks(makeEnv({ VERIFYFLOW_TELEGRAM_TEST_CONFIRMED: "false" }), readyDatabase());
assert.equal(get(telegramNotYetTested, "telegram_notifications").status, "review");
assert.equal(get(complete, "schema").status, "ready");
assert.ok(REQUIRED_MIGRATIONS.includes("010_smm_categories"));
assert.ok(REQUIRED_MIGRATIONS.includes("011_squad_payment_provider"));
assert.ok(REQUIRED_MIGRATIONS.includes("018_cloudzy_renewal_lifecycle"));
assert.ok(REQUIRED_MIGRATIONS.includes("019_restore_approved_supplier_funding"));
assert.ok(REQUIRED_MIGRATIONS.includes("021_proxycheap_mobile_proxies"));
assert.ok(REQUIRED_MIGRATIONS.includes("022_proxycheap_webhook_events"));
assert.ok(REQUIRED_MIGRATIONS.includes("023_restore_current_rdp_wallet_schema"));
assert.ok(REQUIRED_MIGRATIONS.includes("026_wallet_payment_provider"));
assert.ok(REQUIRED_MIGRATIONS.includes("026_manual_hosting_ssl_checkout"));
assert.ok(REQUIRED_MIGRATIONS.includes("025_business_email"));
assert.ok(REQUIRED_MIGRATIONS.includes("031_prelaunch_index_maintenance"));
assert.ok(REQUIRED_MIGRATIONS.includes("034_revoke_public_internal_data_grants"));
assert.ok(REQUIRED_MIGRATIONS.includes("035_website_builder"));
assert.ok(REQUIRED_MIGRATIONS.includes("036_vat_invoices_and_builder_usage_index"));
assert.ok(REQUIRED_TABLES.includes("vf_website_builder_projects"));
assert.ok(REQUIRED_TABLES.includes("vf_website_builder_credit_accounts"));
assert.ok(REQUIRED_TABLES.includes("vf_website_builder_subscriptions"));
assert.ok(REQUIRED_TABLES.includes("vf_website_builder_usage"));
assert.ok(REQUIRED_TABLES.includes("vf_tax_invoices"));
assert.equal(get(complete, "tax").status, "review");
const taxIdentifiersMissing = buildLaunchChecks(makeEnv({
  VERIFYFLOW_TAX_ID: undefined,
  VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER: undefined
}), readyDatabase());
assert.equal(get(taxIdentifiersMissing, "tax").status, "needs_action");
assert.match(get(taxIdentifiersMissing, "tax").message, /tax invoice identity details are incomplete/i);
const missingBuilderSchema = buildLaunchChecks(makeEnv(), {
  connected: true,
  migrations: REQUIRED_MIGRATIONS.filter(item => !["035_website_builder","036_vat_invoices_and_builder_usage_index"].includes(item)),
  tables: REQUIRED_TABLES.filter(item => !["vf_website_builder_usage","vf_tax_invoices"].includes(item))
});
assert.equal(get(missingBuilderSchema, "schema").status, "needs_action");
assert.match(get(missingBuilderSchema, "schema").message, /035_website_builder/);
assert.match(get(missingBuilderSchema, "schema").message, /vf_website_builder_usage/);
assert.match(get(missingBuilderSchema, "schema").message, /036_vat_invoices_and_builder_usage_index/);
assert.match(get(missingBuilderSchema, "schema").message, /vf_tax_invoices/);
assert.ok(REQUIRED_TABLES.includes("vf_business_email_subscriptions"));
assert.ok(REQUIRED_TABLES.includes("vf_business_email_mailboxes"));
assert.equal(get(complete, "namesilo_api").status, "review");
assert.ok(REQUIRED_TABLES.includes("vf_proxycheap_webhook_events"));
assert.equal(get(complete, "cloudzy_api"), undefined, "Cloudzy readiness checks are omitted when the service is not approved");
assert.equal(get(complete, "business_email").status, "optional", "Business Email is optional until branded webmail SSL is approved");
assert.equal(get(complete, "business_email").required, false);
const businessEmailReady = buildLaunchChecks(makeEnv({
  VERIFYFLOW_BUSINESS_EMAIL_ENABLED: "true",
  OPENPROVIDER_API_URL: "https://api.openprovider.eu/v1",
  OPENPROVIDER_USERNAME: "provider-user",
  OPENPROVIDER_PASSWORD: "provider-password",
  OPENPROVIDER_RESELLER_HANDLE: "RESELLER",
  OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "700",
  NAMESILO_API_KEY: "namesilo-key",
  BUSINESS_EMAIL_ENCRYPTION_KEY: "business-email-encryption-key-that-is-long-enough",
  NEXT_PUBLIC_WEBMAIL_URL: "https://mail.verifyflow.us.ci"
}), readyDatabase());
assert.equal(get(businessEmailReady, "business_email").status, "review");
const businessEmailWrongHost = buildLaunchChecks(makeEnv({
  VERIFYFLOW_BUSINESS_EMAIL_ENABLED: "true",
  OPENPROVIDER_API_URL: "https://api.openprovider.eu/v1",
  OPENPROVIDER_USERNAME: "provider-user",
  OPENPROVIDER_PASSWORD: "provider-password",
  OPENPROVIDER_RESELLER_HANDLE: "RESELLER",
  OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR: "700",
  NAMESILO_API_KEY: "namesilo-key",
  SUPABASE_JWT_SECRET: "supabase-secret-that-is-long-enough",
  NEXT_PUBLIC_WEBMAIL_URL: "https://verifyflow.us.ci"
}), readyDatabase());
assert.equal(get(businessEmailWrongHost, "business_email").status, "needs_action");
assert.equal(get(complete, "ngn_exchange_rate").status, "needs_action");
assert.equal(get(complete, "usd_checkout").required, false,
  "USD-only customer checkout must not be gated by SQUAD_INTERNATIONAL_ENABLED");
assert.match(get(complete, "usd_checkout").message, /every billing country.*USD/i);
assert.match(get(complete, "ngn_exchange_rate").label, /supplier-pricing reference/i);
assert.match(get(complete, "ngn_exchange_rate").message, /customer checkout remains USD/i);

assert.equal(get(complete, "fivesim_api").status, "needs_action");
assert.equal(get(complete, "fivesim_autobuy").status, "needs_action");
assert.equal(get(complete, "manual_fulfilment").status, "needs_action");
const configuredOperations = buildLaunchChecks(makeEnv({
  FIVESIM_API_KEY: "fivesim-key-present",
  FIVESIM_FULFILMENT_ENABLED: "true",
  FIVESIM_AUTOBUY_CONFIRMED: "true",
  VERIFYFLOW_MANUAL_FULFILMENT_ENABLED: "true"
}), readyDatabase());
assert.equal(get(configuredOperations, "fivesim_api").status, "review");
assert.equal(get(configuredOperations, "fivesim_autobuy").status, "review");
assert.equal(get(configuredOperations, "manual_fulfilment").status, "review");

const configuredCloudzyAndRate = buildLaunchChecks(makeEnv({
  VERIFYFLOW_CLOUDZY_ENABLED: "true",
  CLOUDZY_TOKEN: "cloudzy-token-present",
  CLOUDZY_API_BASE_URL: "https://dash.cloudzy.com/api",
  VERIFYFLOW_USD_NGN_RATE: "1450.25"
}), readyDatabase());
assert.equal(get(configuredCloudzyAndRate, "cloudzy_api").status, "review");
const cloudzyDefaultEndpoint = buildLaunchChecks(makeEnv({ VERIFYFLOW_CLOUDZY_ENABLED: "true", CLOUDZY_TOKEN: "cloudzy-token-present" }), readyDatabase());
assert.equal(get(cloudzyDefaultEndpoint, "cloudzy_api").status, "review",
  "Cloudzy default API endpoint must not be treated as a missing required environment variable");
assert.match(get(cloudzyDefaultEndpoint, "cloudzy_api").action, /CLOUDZY_TOKEN/);
assert.doesNotMatch(get(cloudzyDefaultEndpoint, "cloudzy_api").action, /CLOUDZY_API_TOKEN/);
assert.equal(get(configuredCloudzyAndRate, "ngn_exchange_rate").status, "review");
assert.equal(get(complete, "cloudzy_renewal_cron"), undefined, "Cloudzy renewal checks are omitted when the service is not approved");
const cronReady = buildLaunchChecks(makeEnv({ VERIFYFLOW_CLOUDZY_ENABLED: "true", CRON_SECRET: "cron-secret-present" }), readyDatabase());
assert.equal(get(cronReady, "cloudzy_renewal_cron").status, "review");
assert.equal(get(complete, "email_security").status, "needs_action");
assert.equal(get(complete, "proxycheap_api").status, "review");
assert.equal(get(complete, "proxycheap_autobuy").status, "review");
assert.equal(get(complete, "proxycheap_webhook").status, "review");
assert.equal(get(complete, "justanotherpanel").required, false);
assert.equal(get(complete, "justanotherpanel_autobuy").status, "review");

const incomplete = buildLaunchChecks({}, { connected: false, tables: [], migrations: [] });
assert.equal(get(incomplete, "database").status, "needs_action");
assert.equal(get(incomplete, "schema").status, "needs_action");
assert.equal(get(incomplete, "squad_credentials").status, "needs_action");
assert.equal(get(incomplete, "nowpayments_credentials").status, "needs_action");
assert.equal(get(incomplete, "telegram_notifications").status, "needs_action");
assert.equal(get(incomplete, "namesilo_api").status, "needs_action");
assert.equal(get(incomplete, "proxycheap_api").status, "needs_action");
assert.equal(get(incomplete, "proxycheap_autobuy").status, "needs_action");
assert.equal(get(incomplete, "proxycheap_webhook").status, "optional");
assert.equal(get(incomplete, "proxycheap_webhook").required, false,
  "Proxy-Cheap order refresh polls the supplier REST API, so webhooks are an optional push-update enhancement.");
assert.equal(get(incomplete, "justanotherpanel_autobuy").status, "optional");

const safeDefaults = buildLaunchChecks(makeEnv({
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "false",
}), readyDatabase());
assert.equal(get(safeDefaults, "live_orders").status, "needs_action");

const noSecretsReturned = JSON.stringify(complete);
const configuredNoSecretsReturned = JSON.stringify(configuredCloudzyAndRate);
assert.equal(noSecretsReturned.includes("jap-key-present"), false);
assert.equal(noSecretsReturned.includes("proxy-key-present"), false);
assert.equal(noSecretsReturned.includes("proxy-secret-present"), false);
assert.equal(noSecretsReturned.includes("proxy-webhook-secret-present"), false);
assert.equal(noSecretsReturned.includes("namesilo-key-present"), false);
assert.equal(noSecretsReturned.includes("squad-secret-present"), false);
assert.equal(noSecretsReturned.includes("builder-secret-present"), false);
assert.equal(noSecretsReturned.includes("nowpayments-key-present"), false);
assert.equal(noSecretsReturned.includes("nowpayments-ipn-secret-present"), false);
assert.equal(noSecretsReturned.includes("telegram-bot-token-present"), false);
assert.equal(noSecretsReturned.includes("telegram-chat-id-present"), false);
assert.equal(configuredNoSecretsReturned.includes("cloudzy-token-present"), false);
assert.equal(JSON.stringify(configuredOperations).includes("fivesim-key-present"), false);
const readinessSource = fs.readFileSync(path.join(__dirname, "../api-handlers/admin/readiness.js"), "utf8");
const websiteBuilderHandler = fs.readFileSync(path.join(__dirname, "../api-handlers/website-builder.js"), "utf8");
const snapshotStart = websiteBuilderHandler.indexOf("async function snapshot(userId) {");
const snapshotEnd = websiteBuilderHandler.indexOf("\nfunction aiConfig()", snapshotStart);
assert.ok(snapshotStart >= 0 && snapshotEnd > snapshotStart, "Website Builder snapshot handler must remain present.");
const snapshotSource = websiteBuilderHandler.slice(snapshotStart, snapshotEnd);
assert.doesNotMatch(snapshotSource, /Promise\.all\(/,
  "A single checked-out PostgreSQL client must not receive concurrent snapshot queries.");
assert.match(snapshotSource, /const credits = await db\.query/);
assert.match(snapshotSource, /const subs = await db\.query/);
assert.match(snapshotSource, /const projects = await db\.query/);
assert.match(snapshotSource, /const usage = await db\.query/);
assert.match(readinessSource, /getDatabaseUrl\(\)/,
  "Admin readiness must use the same database URL resolver as the API pool.");
assert.equal(
  getDatabaseUrl({
    SUPABASE_POSTGRES_URL_NON_POOLING: "postgresql://supabase.example/postgres",
    DATABASE_URL: "postgresql://legacy.example/postgres"
  }),
  "postgresql://supabase.example/postgres",
  "A Supabase connection must take precedence over a stale legacy DATABASE_URL."
);
assert.equal(
  getDatabaseUrl({
    SUPABASE_DATABASE_URL: "postgresql://supabase-db.example/postgres",
    SUPABASE_POSTGRES_URL_NON_POOLING: "postgresql://supabase-direct.example/postgres"
  }),
  "postgresql://supabase-db.example/postgres",
  "The explicit Supabase database URL must take precedence."
);

console.log("Launch readiness checks passed (database, migrations, active supplier gates and secret redaction).");
