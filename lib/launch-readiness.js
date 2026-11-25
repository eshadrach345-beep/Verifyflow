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
  "024_allow_wallet_refund_reversals"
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
  "vf_proxycheap_webhook_events"
];

function isTrue(value) {
  return String(value || "").trim().toLowerCase() === "true";
}

function hasValue(env, name) {
  return typeof env[name] === "string" && env[name].trim().length > 0;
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
    "Confirm SUPABASE_POSTGRES_URL (or SUPABASE_DATABASE_URL) is set on the VerifyFlow Vercel project and that the database allows connections."
  ));

  const schemaReady = dbConnected && missingMigrations.length === 0 && missingTables.length === 0;
  checks.push(makeCheck(
    "schema",
    "Database migrations",
    schemaReady ? "ready" : "needs_action",
    schemaReady
      ? "All required customer, payment and fulfilment tables were found."
      : "Database schema is incomplete. Missing migrations: " + (missingMigrations.join(", ") || "none") +
        ". Missing tables: " + (missingTables.join(", ") || "none") + ".",
    "Run npm run db:migrate against the VerifyFlow Supabase connection, then refresh this report."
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

  const squadConfigured = hasValue(env, "SQUAD_SECRET_KEY") && hasValue(env, "SQUAD_API_BASE_URL");
  checks.push(makeCheck(
    "squad_credentials",
    "Squad payment credentials",
    squadConfigured ? "review" : "needs_action",
    squadConfigured
      ? "Squad server credentials and API endpoint are present. Complete a sandbox initiation and server-side verification test."
      : "Squad secret key or API base URL is missing.",
    "Configure SQUAD_SECRET_KEY and SQUAD_API_BASE_URL in Vercel. Keep SQUAD_ENVIRONMENT=sandbox until a successful end-to-end test."
  ));
  const squadWebhookConfigured = hasValue(env, "SQUAD_WEBHOOK_URL");
  checks.push(makeCheck(
    "squad_webhook",
    "Squad payment webhook",
    squadWebhookConfigured ? "review" : "needs_action",
    squadWebhookConfigured
      ? "A Squad webhook URL is configured. Confirm the exact URL in the Squad dashboard and send a signed sandbox event."
      : "Squad webhook URL is missing.",
    "Set the Squad dashboard webhook to https://verifyflow.us.ci/api/payments/squad-webhook and test a successful signed sandbox notification."
  ));

  const usdEnabled = isTrue(env.SQUAD_INTERNATIONAL_ENABLED);
  checks.push(makeCheck(
    "usd_checkout",
    "International USD checkout",
    usdEnabled ? "review" : "needs_action",
    usdEnabled
      ? "The USD checkout feature flag is enabled; merchant-account eligibility still needs confirmation with Squad."
      : "USD international card checkout is still disabled.",
    "Confirm USD international collection with Squad first. Only then set SQUAD_INTERNATIONAL_ENABLED=true."
  ));

  const ngnRateRaw = String(env.VERIFYFLOW_USD_NGN_RATE || "").trim();
  const ngnRate = Number(ngnRateRaw);
  const ngnRateValid = /^[0-9]+(?:\.[0-9]{1,4})?$/.test(ngnRateRaw) &&
    Number.isFinite(ngnRate) && ngnRate >= 1 && ngnRate <= 100000;
  checks.push(makeCheck(
    "ngn_exchange_rate",
    "USD/NGN checkout and OTP pricing rate",
    ngnRateValid ? "review" : "needs_action",
    ngnRateValid
      ? "A valid USD/NGN rate is configured. Confirm it is maintained against the rate basis used by your business before accepting NGN payments."
      : "The USD/NGN rate is missing or invalid. Nigerian checkout cannot be priced safely, and the OTP minimum-profit calculation is using its emergency fallback.",
    "Set VERIFYFLOW_USD_NGN_RATE to your approved, regularly maintained USD-to-NGN rate in Vercel Production and Preview. Do not use a stale test rate for live payments."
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

  const cloudzyConfigured = hasValue(env, "CLOUDZY_TOKEN") && (hasValue(env, "CLOUDZY_API_BASE_URL") || hasValue(env, "CLOUDZY_URL"));
  checks.push(makeCheck(
    "cloudzy_api",
    "Cloudzy RDP API",
    cloudzyConfigured ? "review" : "needs_action",
    cloudzyConfigured
      ? "Cloudzy API credentials and base URL are present. Verify the live plan catalogue, Windows templates, billing quote and a paid test order before launch."
      : "Cloudzy API credentials or base URL are missing.",
    "Set CLOUDZY_API_TOKEN and CLOUDZY_API_BASE_URL in Vercel. Keep the token server-side and grant only the scopes required by VerifyFlow."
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

  const walletFundingReady = isTrue(env.VERIFYFLOW_LIVE_ORDERS_ENABLED) &&
    hasValue(env.SQUAD_SECRET_KEY) && hasValue(env.SQUAD_API_BASE_URL) &&
    hasValue(env.SQUAD_WEBHOOK_URL) && isTrue(env.VERIFYFLOW_SQUAD_WEBHOOK_CONFIRMED);
  checks.push(makeCheck(
    "wallet_funding",
    "Customer wallet funding and domain checkout",
    walletFundingReady ? "review" : "needs_action",
    walletFundingReady
      ? "The wallet funding prerequisites and live-order gate are present. Complete a real low-value payment and webhook reconciliation before enabling domain purchases."
      : "Domain registration is wallet-funded, but wallet deposits or the global order gate are not ready. Customers must not be shown a payable domain checkout until this path is verified.",
    "Configure and test the approved payment credentials and signed webhook in the correct Vercel environment. Confirm wallet credit is applied exactly once before enabling the global order gate."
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
    "Proxy-Cheap signed webhook",
    proxycheapWebhookConfigured ? "review" : "needs_action",
    proxycheapWebhookConfigured
      ? "The webhook signing secret is present. Configure the endpoint and four supported events in Proxy-Cheap, then send a signed test event."
      : "Proxy-Cheap webhook signing secret is missing.",
    "Set PROXYCHEAP_WEBHOOK_SECRET in Vercel Production, then configure https://verifyflow.us.ci/api/webhooks/proxycheap for maintenance_window.created, maintenance_window.cancelled, status.changed and bandwidth.added."
  ));

  const bitcallConfigured = hasValue(env, "BITCALL_KEY_ID") && hasValue(env, "BITCALL_API_SECRET");
  checks.push(makeCheck(
    "bitcall_key", "Bitcall OTP and eSIM connection",
    bitcallConfigured ? "review" : "needs_action",
    bitcallConfigured
      ? "Bitcall API credentials are present. Verify OTP pools, eSIM plans, account funding and purchase responses with a controlled test."
      : "Bitcall API credentials are missing.",
    "Configure BITCALL_KEY_ID and BITCALL_API_SECRET in Vercel. Keep both server-side and verify the account and available funds."
  ));
  const bitcallAutoBuy = isTrue(env.BITCALL_FULFILMENT_ENABLED) && isTrue(env.BITCALL_AUTOBUY_CONFIRMED);
  checks.push(makeCheck(
    "bitcall_autobuy", "Bitcall OTP and eSIM auto-fulfilment",
    bitcallAutoBuy ? "review" : "needs_action",
    bitcallAutoBuy
      ? "Bitcall purchase switches are enabled. Complete a controlled paid test for OTP and eSIM, including code/profile delivery."
      : "Bitcall automatic purchasing is disabled, which is the safe default.",
    "After verifying supplier funding, API responses, customer delivery and spending limits, set BITCALL_FULFILMENT_ENABLED=true and BITCALL_AUTOBUY_CONFIRMED=true."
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
    "Configure https://verifyflow.us.ci/api/payments/squad-webhook in Squad and set VERIFYFLOW_SQUAD_WEBHOOK_CONFIRMED=true only after a successful signed test."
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

  checks.push(makeCheck(
    "tax",
    "Tax and invoicing",
    isTrue(env.VERIFYFLOW_TAX_SETUP_CONFIRMED) ? "review" : "needs_action",
    isTrue(env.VERIFYFLOW_TAX_SETUP_CONFIRMED)
      ? "Tax setup is marked confirmed. Keep evidence of the applicable tax and invoicing treatment."
      : "Tax collection and invoicing arrangements have not been confirmed.",
    "Confirm registration, VAT/sales-tax treatment, invoice requirements and the checkout disclosure for every country you plan to serve before setting VERIFYFLOW_TAX_SETUP_CONFIRMED=true."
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
