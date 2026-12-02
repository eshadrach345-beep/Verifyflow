"use strict";

const REQUIRED_MIGRATIONS = [
  "001_customer_accounts",
  "002_monnify_payments",
  "003_fulfilment_jobs",
  "004_checkout_idempotency",
  "005_auth_rate_limits",
  "006_smm_product_manager",
  "008_wallet_ledger",
  "009_wallet_smm_schema_repair",
  "010_smm_categories",
  "011_squad_payment_provider",
  "015_retire_peakerr_catalogue",
  "017_cloudzy_rdp",
  "018_cloudzy_renewal_lifecycle",
  "019_restore_approved_supplier_funding",
  "021_proxycheap_mobile_proxies",
  "022_proxycheap_webhook_events",
  "023_restore_current_rdp_wallet_schema",
  "024_allow_wallet_refund_reversals",
  "025_business_email",
  "026_manual_hosting_ssl_checkout",
  "026_wallet_payment_provider",
  "031_prelaunch_index_maintenance",
  "032_retire_monnify_payment_provider",
  "033_business_email_domain_order_index",
  "034_revoke_public_internal_data_grants",
  "035_website_builder",
  "036_vat_invoices_and_builder_usage_index"
];

const REQUIRED_TABLES = [
  "vf_users",
  "vf_customer_profiles",
  "vf_sessions",
  "vf_email_verification_tokens",
  "vf_password_reset_tokens",
  "vf_orders",
  "vf_order_events",
  "vf_payments",
  "vf_payment_webhook_events",
  "vf_fulfilment_jobs",
  "vf_auth_rate_limits",
  "vf_smm_products",
  "vf_wallet_accounts",
  "vf_wallet_transactions",
  "vf_wallet_topups",
  "vf_cloudzy_servers",
  "vf_proxycheap_webhook_events",
  "vf_business_email_subscriptions",
  "vf_business_email_mailboxes",
  "vf_website_builder_projects",
  "vf_website_builder_credit_accounts",
  "vf_website_builder_subscriptions",
  "vf_website_builder_usage",
  "vf_tax_invoices"
];

function isTrue(value) {
  return String(value || "").trim().toLowerCase() === "true";
}

function hasValue(env, name) {
  return typeof env[name] === "string" && env[name].trim().length > 0;
}

function isVerifyFlowWebmailUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && url.hostname.toLowerCase() === "mail.verifyflow.us.ci" &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

function isHttpsEndpoint(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function makeCheck(id, label, status, message, action, required = true) {
  return { id, label, status, message, action, required };
}

function buildLaunchChecks(env = process.env, database = {}) {
  const checks = [];
  const migrations = new Set(database.migrations || []);
  const tables = new Set(database.tables || []);
  const missingMigrations = REQUIRED_MIGRATIONS.filter(value => !migrations.has(value));
  const missingTables = REQUIRED_TABLES.filter(value => !tables.has(value));
  const dbConnected = database.connected === true;

  checks.push(makeCheck(
    "database",
    "Database connection",
    dbConnected ? "ready" : "needs_action",
    dbConnected ? "VerifyFlow connected to PostgreSQL during this check." : "The application could not confirm a database connection.",
    "Confirm a Supabase PostgreSQL connection URL is set on the VerifyFlow Vercel project (SUPABASE_DATABASE_URL or SUPABASE_POSTGRES_URL_NON_POOLING) and that the database allows connections."
  ));

  const schemaReady = dbConnected && missingMigrations.length === 0 && missingTables.length === 0;
  checks.push(makeCheck(
    "schema",
    "Database migrations",
    schemaReady ? "ready" : "needs_action",
    schemaReady
      ? "All required customer, payment, fulfilment and Website Builder tables were found."
      : "Database schema is incomplete. Missing migrations: " + (missingMigrations.join(", ") || "none") +
        ". Missing tables: " + (missingTables.join(", ") || "none") + ".",
    "Run npm run db:migrate against the VerifyFlow Supabase connection, then refresh this report."
  ));

  const websiteBuilderAiConfigured =
    hasValue(env, "WEBSITE_BUILDER_AI_API_KEY") &&
    isHttpsEndpoint(env.WEBSITE_BUILDER_AI_BASE_URL) &&
    hasValue(env, "WEBSITE_BUILDER_AI_MODEL");
  checks.push(makeCheck(
    "website_builder_ai",
    "AI Website Builder provider",
    websiteBuilderAiConfigured ? "review" : "needs_action",
    websiteBuilderAiConfigured
      ? "The server-side AI key, HTTPS endpoint and model are configured. A successful complete build has been confirmed in Preview; verify generation against the Production deployment after release."
      : "The AI Website Builder requires a server-side API key, a valid HTTPS base URL and a model name.",
    "Set WEBSITE_BUILDER_AI_API_KEY, WEBSITE_BUILDER_AI_BASE_URL and WEBSITE_BUILDER_AI_MODEL in Vercel Preview and Production. Never expose the API key to browser code."
  ));

  const adminConfigured = String(env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").some(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()));
  checks.push(makeCheck(
    "admin",
    "Admin access",
    adminConfigured ? "ready" : "needs_action",
    adminConfigured ? "At least one syntactically valid admin email is allowlisted." : "No valid admin email is configured.",
    "Set VERIFYFLOW_ADMIN_EMAILS to the exact email address used by your VerifyFlow admin account."
  ));

  const emailConfigured = hasValue(env, "RESEND_API_KEY") && hasValue(env, "VERIFYFLOW_EMAIL_FROM");
  checks.push(makeCheck(
    "email_security",
    "Email verification and account recovery",
    emailConfigured ? "review" : "needs_action",
    emailConfigured
      ? "Email API and sender variables are present. This check does not prove the sender domain is verified or that messages reach customer inboxes."
      : "Transactional email is not configured. New registrations remain unavailable until the sending credentials and sender address are added.",
    "Configure a Resend API key and a sender address on a domain you control, verify the domain with the provider, then test verification, resend and password-reset emails."
  ));

  const telegramConfigured = hasValue(env, "TELEGRAM_BOT_TOKEN") && hasValue(env, "TELEGRAM_ADMIN_CHAT_ID");
  const telegramTestConfirmed = isTrue(env.VERIFYFLOW_TELEGRAM_TEST_CONFIRMED);
  checks.push(makeCheck(
    "telegram_notifications",
    "Admin Telegram notifications",
    !telegramConfigured ? "needs_action" : telegramTestConfirmed ? "ready" : "review",
    !telegramConfigured
      ? "Telegram bot token or admin chat ID is missing; operational payment and supplier alerts cannot be delivered to the admin chat."
      : telegramTestConfirmed
        ? "The owner confirmed that the production Telegram test message arrived in the configured admin chat. Wallet deposit, supplier funding, failure and manual-fulfilment alert paths are wired to this connection."
        : "Telegram bot token and admin chat ID are configured. Send a test notification and confirm it arrives in the admin chat.",
    "Set TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_ID in Vercel Production, run the Admin Telegram test, and set VERIFYFLOW_TELEGRAM_TEST_CONFIRMED=true only after the message is received."
  ));

  const squadSecretConfigured = hasValue(env, "SQUAD_SECRET_KEY");
  checks.push(makeCheck(
    "squad_credentials",
    "Squad payment secret",
    squadSecretConfigured ? "review" : "needs_action",
    squadSecretConfigured
      ? "The Squad secret is configured. Its value is intentionally not inspected or returned by this report."
      : "The Squad secret is not available to this deployment.",
    "Keep the existing Squad secret unchanged. Only add or replace it when the owner or Squad explicitly requests a credential rotation."
  ));
  const squadEndpointConfigured = hasValue(env, "SQUAD_API_BASE_URL");
  checks.push(makeCheck(
    "squad_api_endpoint",
    "Squad API endpoint",
    squadEndpointConfigured ? "review" : "needs_action",
    squadEndpointConfigured
      ? "A Squad API endpoint is configured. Verify that it matches the selected sandbox or live environment."
      : "The Squad API endpoint is not configured in this deployment.",
    "Set SQUAD_API_BASE_URL to the endpoint assigned by Squad for the selected environment. Do not change the existing Squad secret."
  ));
  const nowpaymentsConfigured = hasValue(env, "NOWPAYMENTS_API_KEY") && hasValue(env, "NOWPAYMENTS_IPN_SECRET");
  checks.push(makeCheck(
    "nowpayments_credentials",
    "NOWPayments API and IPN credentials",
    nowpaymentsConfigured ? "review" : "needs_action",
    nowpaymentsConfigured
      ? "NOWPayments API and IPN secrets are configured. Confirm the IPN URL and verify a signed test payment before launch."
      : "NOWPayments API key or IPN secret is missing; crypto checkout and webhook verification cannot be relied on.",
    "Set NOWPAYMENTS_API_KEY and NOWPAYMENTS_IPN_SECRET in Vercel Production. Keep both server-side and test a signed sandbox IPN before accepting crypto payments."
  ));

  const squadWebhookConfigured = hasValue(env, "SQUAD_WEBHOOK_URL");
  checks.push(makeCheck(
    "squad_webhook",
    "Squad payment webhook",
    squadWebhookConfigured ? "review" : "needs_action",
    squadWebhookConfigured
      ? "A Squad webhook URL is configured. Confirm the exact URL in the Squad dashboard and send a signed sandbox event."
      : "Squad webhook URL is missing.",
    "Set the Squad dashboard webhook to https://www.verifyflow.live/api/payments/squad-webhook and test a successful signed sandbox notification."
  ));

  checks.push(makeCheck(
    "usd_checkout",
    "Squad customer checkout currency",
    "review",
    "VerifyFlow submits and verifies USD payment amounts for every billing country. Customer checkout does not convert USD prices to NGN.",
    "Keep Squad customer checkout and payment verification in USD. SQUAD_INTERNATIONAL_ENABLED no longer controls country-based currency conversion.",
    false
  ));

  const ngnRateRaw = String(env.VERIFYFLOW_USD_NGN_RATE || "").trim();
  const ngnRate = Number(ngnRateRaw);
  const ngnRateValid = /^[0-9]+(?:\.[0-9]{1,4})?$/.test(ngnRateRaw) &&
    Number.isFinite(ngnRate) && ngnRate >= 1 && ngnRate <= 100000;
  checks.push(makeCheck(
    "ngn_exchange_rate",
    "USD/NGN supplier-pricing reference",
    ngnRateValid ? "review" : "needs_action",
    ngnRateValid
      ? "A supplier-pricing reference is configured. It is used only for internal NGN-denominated supplier costs and minimum-profit calculations; customer checkout remains USD."
      : "The supplier-pricing reference is missing or invalid. Some supplier-priced OTP or social services may be unavailable; customer checkout remains USD.",
    "Set VERIFYFLOW_USD_NGN_RATE only as the internal supplier-cost and profit reference for services that need NGN conversion. It must not be used to convert customer checkout amounts."
  ));

  const environment = String(env.SQUAD_ENVIRONMENT || "sandbox").trim().toUpperCase();
  const liveApproved = environment === "LIVE" &&
    isTrue(env.SQUAD_LIVE_ENABLED) &&
    isTrue(env.SQUAD_PRODUCT_APPROVAL_CONFIRMED);
  checks.push(makeCheck(
    "squad_live",
    "Squad live approval",
    liveApproved ? "review" : "needs_action",
    liveApproved
      ? "Live-mode flags are set. Confirm merchant approval and production credentials directly with Squad."
      : "Payments are not in fully approved LIVE mode (current environment: " + environment + ").",
    "Keep SANDBOX during testing. Switch to LIVE only after Squad has approved the business and product categories and supplied live credentials."
  ));

  if (isTrue(env.VERIFYFLOW_CLOUDZY_ENABLED)) {
  const cloudzyConfigured = hasValue(env, "CLOUDZY_TOKEN");
  checks.push(makeCheck(
    "cloudzy_api",
    "Cloudzy RDP API",
    cloudzyConfigured ? "review" : "needs_action",
    cloudzyConfigured
      ? "Cloudzy API token is present. Verify the live plan catalogue, Windows templates, billing quote and a paid test order before launch."
      : "Cloudzy API token is missing.",
    "Set CLOUDZY_TOKEN in Vercel. The API base URL defaults to Cloudzy; only override it when Cloudzy supplies a different endpoint. Keep the token server-side and grant only the scopes required by VerifyFlow."
  ));
  const cloudzyFulfilment = isTrue(env.CLOUDZY_FULFILMENT_ENABLED) && isTrue(env.CLOUDZY_AUTOBUY_CONFIRMED);
  checks.push(makeCheck(
    "cloudzy_fulfilment",
    "Cloudzy automatic RDP provisioning",
    cloudzyFulfilment ? "review" : "needs_action",
    cloudzyFulfilment
      ? "Cloudzy provisioning switches are enabled. Confirm a paid test order, balance controls and encrypted credential delivery before accepting live RDP orders."
      : "RDP plans can be listed, but paid orders will not create billable Cloudzy servers until both provisioning switches are enabled.",
    "After verifying the Cloudzy account balance, plan quote, payment callback and customer credential delivery, set CLOUDZY_FULFILMENT_ENABLED=true and CLOUDZY_AUTOBUY_CONFIRMED=true."
  ));


  const cloudzyRenewals = isTrue(env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED);
  checks.push(makeCheck(
    "cloudzy_renewals",
    "Cloudzy RDP renewal and cancellation safeguards",
    cloudzyRenewals ? "review" : "needs_action",
    cloudzyRenewals
      ? "Renewal and cancellation operations are marked confirmed. Verify customer billing and server shutdown before Cloudzy renewal."
      : "Recurring Cloudzy servers can continue billing VerifyFlow after the customer payment period. RDP purchases remain paused until renewal and cancellation handling is implemented and tested.",
    "Implement and test renewals, cancellations, insufficient-wallet handling and server termination before the Cloudzy renewal deadline. Only then set CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED=true."
  ));

  const renewalCronReady = hasValue(env, "CRON_SECRET") && migrations.has("018_cloudzy_renewal_lifecycle");
  checks.push(makeCheck(
    "cloudzy_renewal_cron",
    "Cloudzy renewal scheduler",
    renewalCronReady ? "review" : "needs_action",
    renewalCronReady
      ? "The daily Cloudzy renewal scheduler secret and database migration are configured. Verify the scheduled function has run successfully before enabling customer auto-renew."
      : "Cloudzy automatic renewals cannot run safely until the CRON_SECRET is configured and migration 018 is applied.",
    "Add a strong CRON_SECRET to Vercel Production and Preview environments, apply npm run db:migrate, and verify the daily /api/cron/cloudzy-renewals job."
  ));
  }
  if (isTrue(env.VERIFYFLOW_BUSINESS_EMAIL_ENABLED)) {
    const businessEmailConfigured =
      hasValue(env, "OPENPROVIDER_API_URL") &&
      hasValue(env, "OPENPROVIDER_USERNAME") &&
      hasValue(env, "OPENPROVIDER_PASSWORD") &&
      hasValue(env, "OPENPROVIDER_RESELLER_HANDLE") &&
      hasValue(env, "OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR") &&
      hasValue(env, "NAMESILO_API_KEY") &&
      hasValue(env, "BUSINESS_EMAIL_ENCRYPTION_KEY") &&
      isVerifyFlowWebmailUrl(env.NEXT_PUBLIC_WEBMAIL_URL);
    checks.push(makeCheck(
      "business_email",
      "Business Email and branded webmail",
      businessEmailConfigured ? "review" : "needs_action",
      businessEmailConfigured
        ? "Openprovider credentials and the branded HTTPS webmail hostname are configured. Confirm Openprovider SSL, DNS, mailbox provisioning and a controlled test order."
        : "Business Email is enabled but its Openprovider credentials, price, encryption or branded HTTPS webmail URL are incomplete.",
      "Enable API access for the Openprovider contact person, add the reseller username/password/handle and dedicated BUSINESS_EMAIL_ENCRYPTION_KEY, confirm NameSilo DNS access and branded HTTPS webmail, then complete a controlled mailbox login and mail-delivery test before enabling checkout."
    ));
  } else {
    checks.push(makeCheck(
      "business_email",
      "Business Email and branded webmail",
      "optional",
      "Business Email checkout remains safely disabled until Openprovider API credentials, mailbox provisioning, branded webmail login and mail delivery are verified.",
      "Add the Openprovider API credentials and dedicated encryption key, complete a controlled mailbox login/send/receive test, then enable VERIFYFLOW_BUSINESS_EMAIL_ENABLED=true.",
      false
    ));
  }

  const liveOrdersEnabled = isTrue(env.VERIFYFLOW_LIVE_ORDERS_ENABLED);
  checks.push(makeCheck(
    "live_orders",
    "Live order gate",
    liveOrdersEnabled ? "review" : "needs_action",
    liveOrdersEnabled
      ? "The live-order gate is enabled. Run final payment and fulfilment tests before accepting customers."
      : "Live customer orders are safely locked.",
    "Set VERIFYFLOW_LIVE_ORDERS_ENABLED=true only after every required launch check is complete."
  ));

  const namesiloConfigured = hasValue(env, "NAMESILO_API_KEY");
  checks.push(makeCheck(
    "namesilo_api",
    "NameSilo domain registrar API",
    namesiloConfigured ? "review" : "needs_action",
    namesiloConfigured
      ? "The NameSilo API key is present. The read-only catalogue and availability checks have been exercised; confirm registration, transfer and renewal with a controlled paid test before launch."
      : "NameSilo API key is missing; domain registration, transfer, renewal and Business Email DNS automation cannot run.",
    "Set NAMESILO_API_KEY in Vercel Production and verify a read-only catalogue and availability lookup before enabling paid domain operations."
  ));

  const proxycheapConfigured = hasValue(env, "PROXYCHEAP_API_KEY") && hasValue(env, "PROXYCHEAP_API_SECRET");
  checks.push(makeCheck(
    "proxycheap_api",
    "Proxy-Cheap mobile proxy API",
    proxycheapConfigured ? "review" : "needs_action",
    proxycheapConfigured
      ? "Proxy-Cheap API key and secret are present. Verify the live catalogue, balance, quote and controlled supplier order."
      : "Proxy-Cheap API key or secret is missing.",
    "Set PROXYCHEAP_API_KEY and PROXYCHEAP_API_SECRET in Vercel Production. Keep both values server-side."
  ));
  const proxycheapAutoBuy = isTrue(env.PROXYCHEAP_FULFILMENT_ENABLED) && isTrue(env.PROXYCHEAP_AUTOBUY_CONFIRMED);
  checks.push(makeCheck(
    "proxycheap_autobuy",
    "Proxy-Cheap automatic mobile proxy fulfilment",
    proxycheapAutoBuy ? "review" : "needs_action",
    proxycheapAutoBuy
      ? "Proxy-Cheap purchase switches are enabled. Verify a paid test order, balance controls, supplier fulfilment and customer credential delivery."
      : "Mobile proxy catalogue and quotes may be available, but automatic supplier purchasing remains safely disabled until both switches are enabled.",
    "After verifying supplier funding, quote accuracy, payment callbacks, order idempotency and credential delivery, set PROXYCHEAP_FULFILMENT_ENABLED=true and PROXYCHEAP_AUTOBUY_CONFIRMED=true."
  ));
  const proxycheapWebhookConfigured = hasValue(env, "PROXYCHEAP_WEBHOOK_SECRET");
  checks.push(makeCheck(
    "proxycheap_webhook",
    "Proxy-Cheap status webhooks",
    proxycheapWebhookConfigured ? "review" : "optional",
    proxycheapWebhookConfigured
      ? "A webhook signing secret is present. Configure the endpoint and supported events to receive push updates; customer order refresh also reads the supplier order and proxy status directly."
      : "Optional status-update integration. Proxy purchases and customer status refresh use the authenticated REST API; webhooks add push updates for maintenance, status and bandwidth events.",
    "Optional: set PROXYCHEAP_WEBHOOK_SECRET in Vercel Production and configure https://www.verifyflow.live/api/webhooks/proxycheap for maintenance_window.created, maintenance_window.cancelled, status.changed and bandwidth.added.",
    false
  ));

  const fivesimConfigured = hasValue(env, "FIVESIM_API_KEY");
  checks.push(makeCheck(
    "fivesim_api",
    "FiveSIM OTP supplier connection",
    fivesimConfigured ? "review" : "needs_action",
    fivesimConfigured
      ? "The FiveSIM API key is present. Confirm account balance, current offer quotes and the supplier's activation lifecycle with a controlled test."
      : "The FiveSIM API key is missing.",
    "Configure FIVESIM_API_KEY in Vercel and verify the supplier account balance and catalogue using a controlled test."
  ));
  const fivesimAutoBuy = isTrue(env.FIVESIM_FULFILMENT_ENABLED) && isTrue(env.FIVESIM_AUTOBUY_CONFIRMED);
  checks.push(makeCheck(
    "fivesim_autobuy",
    "FiveSIM OTP automatic fulfilment",
    fivesimAutoBuy ? "review" : "needs_action",
    fivesimAutoBuy
      ? "FiveSIM purchase switches are enabled. Confirm paid test orders, code delivery, timeout handling and supplier reconciliation."
      : "FiveSIM offers may be visible, but automatic supplier purchasing is disabled until both fulfilment confirmations are set.",
    "After a successful controlled purchase and delivery test, set FIVESIM_FULFILMENT_ENABLED=true and FIVESIM_AUTOBUY_CONFIRMED=true."
  ));

  const webhookConfirmed = isTrue(env.VERIFYFLOW_SQUAD_WEBHOOK_CONFIRMED);
  checks.push(makeCheck(
    "webhook",
    "Squad webhook",
    webhookConfirmed ? "review" : "needs_action",
    webhookConfirmed
      ? "The webhook confirmation flag is set; verify the exact production URL in the Squad dashboard."
      : "The production webhook has not been marked as configured and tested.",
    "Configure https://www.verifyflow.live/api/payments/squad-webhook in Squad and set VERIFYFLOW_SQUAD_WEBHOOK_CONFIRMED=true only after a successful signed test."
  ));

  const businessName = hasValue(env, "VERIFYFLOW_LEGAL_BUSINESS_NAME");
  const businessAddress = hasValue(env, "VERIFYFLOW_BUSINESS_ADDRESS");
  checks.push(makeCheck(
    "business_identity",
    "Business identity",
    businessName && businessAddress ? "review" : "needs_action",
    businessName && businessAddress
      ? "Legal business name and business address variables are present. Check that they match the registered operating business."
      : "The legal business name or business address is missing.",
    "Set VERIFYFLOW_LEGAL_BUSINESS_NAME and VERIFYFLOW_BUSINESS_ADDRESS to the real operating-business details; do not use sample or invented details."
  ));

  checks.push(makeCheck(
    "support",
    "Website customer support chat",
    "ready",
    "The existing Help & Support chat is the customer support channel. The site owner has confirmed that incoming customer messages can be viewed and answered from the admin dashboard.",
    "Keep the admin support inbox monitored and respond to order, OTP and refund requests through the website chat."
  ));

  const manualFulfilmentEnabled = isTrue(env.VERIFYFLOW_MANUAL_FULFILMENT_ENABLED);
  checks.push(makeCheck(
    "manual_fulfilment",
    "Manual hosting and SSL fulfilment",
    manualFulfilmentEnabled ? "review" : "needs_action",
    manualFulfilmentEnabled
      ? "Manual-service order routing is enabled. Confirm the admin queue is monitored and the fulfilment SLA is achievable before accepting paid orders."
      : "Hosting and SSL products have published prices, but the manual fulfilment switch is not enabled. Paid orders must remain paused until the fulfilment queue and response process are ready.",
    "After verifying admin access, supplier procurement, customer updates and the promised fulfilment window, set VERIFYFLOW_MANUAL_FULFILMENT_ENABLED=true."
  ));

  checks.push(makeCheck(
    "policies",
    "Terms and privacy review",
    isTrue(env.VERIFYFLOW_POLICIES_REVIEWED) ? "review" : "needs_action",
    isTrue(env.VERIFYFLOW_POLICIES_REVIEWED)
      ? "The policy-review confirmation flag is set. Confirm the published documents contain the actual business details and lawful terms."
      : "The published policy pages are still templates and have not been marked as reviewed.",
    "Have the Terms, Privacy Policy and Acceptable Use Policy reviewed for the operating business and each target market before setting VERIFYFLOW_POLICIES_REVIEWED=true."
  ));

  const vatConfigReady =
    isTrue(env.VERIFYFLOW_VAT_ENABLED) &&
    isTrue(env.VERIFYFLOW_VAT_REGISTERED) &&
    String(env.VERIFYFLOW_VAT_COUNTRY || "").trim().toUpperCase() === "NG" &&
    String(env.VERIFYFLOW_VAT_RATE || "").trim() === "0.075" &&
    hasValue(env, "VERIFYFLOW_TAX_ID") &&
    hasValue(env, "VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER") &&
    businessName && businessAddress;
  checks.push(makeCheck(
    "tax",
    "Nigeria VAT and tax invoicing",
    vatConfigReady ? "review" : "needs_action",
    vatConfigReady
      ? (isTrue(env.VERIFYFLOW_TAX_SETUP_CONFIRMED)
        ? "Nigeria VAT is configured at 7.5%, the business tax identifiers are present and numbered tax invoices are enabled. Retain the registration and return records and confirm any destination-country tax obligations separately."
        : "Nigeria VAT is configured at 7.5% and tax invoice identifiers are present. The owner/accountant final review and destination-country tax assessment still need confirmation.")
      : "The 7.5% Nigeria VAT calculation or required tax invoice identity details are incomplete. Nigerian checkout remains safely blocked rather than omitting VAT.",
    "Set VERIFYFLOW_VAT_ENABLED=true, VERIFYFLOW_VAT_REGISTERED=true, VERIFYFLOW_VAT_COUNTRY=NG and VERIFYFLOW_VAT_RATE=0.075. Add the actual VERIFYFLOW_TAX_ID and VERIFYFLOW_BUSINESS_REGISTRATION_NUMBER, alongside the registered legal business name and address. Set VERIFYFLOW_TAX_SETUP_CONFIRMED=true only after an accountant has reviewed VAT timing, reporting and all customer-market obligations."
  ));

  checks.push(makeCheck(
    "refunds",
    "Refund operations",
    isTrue(env.VERIFYFLOW_REFUND_PROCESS_CONFIRMED) ? "review" : "needs_action",
    isTrue(env.VERIFYFLOW_REFUND_PROCESS_CONFIRMED)
      ? "Eligible orders confirmed as failed are credited to the customer's VerifyFlow USD wallet using the original USD retail amount. The order-linked wallet ledger prevents duplicate credits. Orders with pending, conflicting or unknown supplier/payment status require manual admin review; this is wallet credit, not an automatic refund to the original Squad payment method."
      : "The wallet-credit refund policy has not been confirmed. Eligible failed orders can be credited to the customer's VerifyFlow wallet; pending or uncertain cases require manual review.",
    "For an eligible order, first confirm the supplier outcome is terminally failed; credit the original USD retail amount to the customer's VerifyFlow wallet through the order-linked refund ledger; verify the credit appears once; then notify the customer through Help & Support. Do not credit pending, disputed or unknown outcomes until reviewed by an admin. Clearly disclose the wallet-credit policy in customer-facing terms and confirm it is permitted by applicable law and Squad's merchant terms. Set VERIFYFLOW_REFUND_PROCESS_CONFIRMED=true only after those disclosures and review steps are in place."
  ));

  for (const [id, label, envName, fulfilmentEnv, confirmEnv] of [
    ["justanotherpanel", "JustAnotherPanel supplier connection", "JUSTANOTHERPANEL_API_KEY", "JUSTANOTHERPANEL_FULFILMENT_ENABLED", "JUSTANOTHERPANEL_AUTOBUY_CONFIRMED"]
  ]) {
    const configured = hasValue(env, envName);
    checks.push(makeCheck(
      id,
      label,
      configured ? "review" : "optional",
      configured
        ? "The server-side supplier key is present. The Admin product manager can load services and publish owner-priced listings."
        : "Optional supplier connection. Add its server-side API key before choosing services from this provider.",
      "Use the protected Social Media Boosters product manager to load the supplier catalogue and create storefront listings.",
      false
    ));
    const autoBuyEnabled = isTrue(env[fulfilmentEnv]) && isTrue(env[confirmEnv]);
    checks.push(makeCheck(
      id + "_autobuy",
      label.replace(" connection", "") + " order fulfilment",
      autoBuyEnabled ? "review" : "optional",
      autoBuyEnabled
        ? "Supplier auto-buy switches are enabled. Confirm test orders, wallet funding, spend limits and reconciliation procedures before live sales."
        : "Supplier auto-buy is disabled by default. Products can be published, but paid orders will remain queued until both switches are deliberately enabled.",
      "After confirming supplier permissions, end-to-end order/status tests and spending controls, set " + fulfilmentEnv + "=true and " + confirmEnv + "=true.",
      false
    ));
  }

  return checks;
}

module.exports = {
  REQUIRED_MIGRATIONS,
  REQUIRED_TABLES,
  buildLaunchChecks
};
