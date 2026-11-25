"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");

const home = fs.readFileSync("index.html", "utf8");
const dashboard = fs.readFileSync("dashboard.html", "utf8");
const checkout = fs.readFileSync("dashboard-checkout.js", "utf8");
const styles = fs.readFileSync("styles.css", "utf8");
const premium = fs.readFileSync("premium.css", "utf8");
const robots = fs.readFileSync("robots.txt", "utf8");
const sitemap = fs.readFileSync("sitemap.xml", "utf8");
const admin = fs.readFileSync("admin.html", "utf8");
const adminSmm = fs.readFileSync("admin-smm-products.js", "utf8");
const ordersApi = fs.readFileSync("api-handlers/orders.js", "utf8");
const accessApi = fs.readFileSync("api-handlers/admin/access.js", "utf8");
const smmAdminApi = fs.readFileSync("api-handlers/admin/smm-products.js", "utf8");
const smmSupplier = fs.readFileSync("lib/smm-service.js", "utf8");
const orderCreate = fs.readFileSync("api-handlers/orders/create.js", "utf8");
const migration = fs.readFileSync("db/migrations/006_smm_product_manager.sql", "utf8");
const walletMigration = fs.readFileSync("db/migrations/008_wallet_ledger.sql", "utf8");
const walletLibrary = fs.readFileSync("lib/wallet.js", "utf8");
const walletApi = fs.readFileSync("api-handlers/wallet/index.js", "utf8");
const walletDepositApi = fs.readFileSync("api-handlers/wallet/deposit.js", "utf8");
const walletAccount = fs.readFileSync("wallet-account.js", "utf8");
const paymentService = fs.readFileSync("lib/squad-payment-service.js", "utf8");
const paymentWebhook = fs.readFileSync("api-handlers/payments/squad-webhook.js", "utf8");
const fulfilment = fs.readFileSync("lib/fulfilment.js", "utf8");
const proxyCatalog = fs.readFileSync("api-handlers/catalog.js", "utf8");

const hostingPage = fs.readFileSync("hosting.html", "utf8");
const publicProxyQuote = fs.readFileSync("api-handlers/proxies/quote.js", "utf8");
const accountPage = fs.readFileSync("account.html", "utf8");

const categories = ["sms", "rentals", "dedicated", "esim", "hlr", "webphone", "marketing", "hosting"];
assert.ok(dashboard.includes('data-catalog-tab="rdp"') && dashboard.includes("RDP &amp; VPS · Manual quote"),
  "Dashboard must expose an RDP/VPS manual-quote category");
assert.ok(checkout.includes("RDP and VPS services are arranged manually by VerifyFlow") &&
  !checkout.includes("api/cloudzy") && !checkout.includes("rdp_server"),
  "RDP/VPS checkout must be manual-only with no automated supplier route");
assert.ok(accountPage.includes("data-rdp-autorenew") && accountPage.includes("Next renewal"),
  "Historical RDP order records and account details must remain available");

// The homepage category links must land on the live catalogue filter.
for (const category of categories) {
  assert.ok(dashboard.includes('data-menu-category="' + category + '"') ||
    dashboard.includes('data-nav-category="' + category + '"'),
    "Dashboard home must expose the " + category + " catalogue category");
  assert.ok(dashboard.includes('data-catalog-tab="' + category + '"'),
    "Dashboard must expose the " + category + " category tab");
}
assert.ok(dashboard.includes('data-catalog-tab="all"'), "Dashboard must expose All products");
assert.ok(dashboard.includes('id="smm-platform-filter"') && dashboard.includes('id="smm-subcategory-filter"'), "Social Media catalogue must expose platform and service-type filters");
assert.ok(dashboard.includes('active!=="marketing"||category!=="marketing"'), "SMM filters must not hide products when customers return to All products");
assert.ok(dashboard.includes("const dedupeProducts=") && dashboard.includes("priceOf(item)<previous.price"),
  "The customer catalogue must remove duplicate listings while retaining the cheapest retail price");
assert.ok(dashboard.includes('data-vf-card-open') && checkout.includes('event.target.closest("[data-vf-card-open]")'),
  "Every product card must have a working Choose options action");
assert.ok(dashboard.includes('const unavailable=/^(?:OUT OF STOCK|ORDERS PAUSED)$/i.test(String(tag));') &&
  dashboard.includes('disabled aria-disabled="true"'),
  "Out-of-stock and paused products must disable their checkout action");
assert.ok(dashboard.includes('id="vf-category-backdrop"') && dashboard.includes('role="dialog"') &&
  dashboard.includes('aria-modal="true"') && dashboard.includes('document.body.classList.add("vf-category-open")'),
  "Dashboard All products navigation must open a real accessible off-canvas side drawer");
assert.ok(checkout.includes("Preparing secure options for this service") && checkout.includes("openBuyDialog"),
  "A card selected while checkout controls are loading must retry until options are ready");
assert.ok(dashboard.includes("www.google.com/s2/favicons"), "Recognised services must use real service-logo images");
assert.ok(dashboard.includes("categoryLogoFor") && dashboard.includes("data-fallback"), "Every catalogue card must have an illustrated image fallback");
assert.ok(dashboard.includes("catalog-brand-logo"), "Product cards must render image assets rather than text-only icons");
assert.ok(dashboard.includes('params.get("search")'), "Dashboard must hydrate search from the URL");

// The root route is now the customer dashboard, so validate its accessible category drawer.
assert.ok(home.includes('id="vf-category-toggle"') && home.includes('aria-controls="vf-category-menu"'),
  "Dashboard home must expose the category drawer trigger");
assert.ok(home.includes('id="vf-category-menu"') && home.includes('id="vf-category-backdrop"') &&
  home.includes('role="dialog"') && home.includes('aria-modal="true"'),
  "Dashboard category drawer must be an accessible modal panel");
for (const category of categories) {
  assert.ok(dashboard.includes('data-menu-category="' + category + '"') ||
    dashboard.includes('data-nav-category="' + category + '"'),
    "Dashboard category drawer must expose " + category);
}
assert.ok(home.includes('Social Media Boosters') && dashboard.includes('data-menu-category="marketing"'),
  "Dashboard home must expose the Social Media Boosters catalogue entry");
assert.ok(dashboard.includes('data-nav-category="marketing"'),
  "Dashboard top navigation must expose Social Media Boosters");
assert.ok(dashboard.includes("No Social Media Boosters are published yet."),
  "Dashboard must explain an empty SMM catalogue");
assert.ok(dashboard.includes("SMM product database migration may need to be applied"),
  "Dashboard must surface a clear SMM catalogue setup hint");
assert.ok(dashboard.includes('category==="marketing"') && dashboard.includes('pricePer1000Minor') && dashboard.includes('priceA-priceB'),
  "Social Media Boosters must sort by ascending customer retail price after every catalogue load");
assert.ok(adminSmm.includes("orderedProducts") && adminSmm.includes("retailRateMinorPer1000"),
  "Admin SMM product list must automatically sort imported products from cheapest to most expensive");

assert.ok(dashboard.includes('active==="all"?categoryKeys:[active]'),
  "Global search must query all catalogue categories");

// Search results need an explicit category and supplier-aware product key.
// Checkout resolves a card back to that exact category/product pair.
assert.ok(dashboard.includes('data-product-category="'), "Catalogue cards must carry their category");
assert.ok(dashboard.includes('data-product-key="'), "Catalogue cards must carry a stable product key");
assert.ok(checkout.includes('card.dataset.productCategory'), "Checkout must read the rendered card category");
assert.ok(checkout.includes('card.dataset.productKey'), "Checkout must resolve the rendered card product key");
assert.ok(dashboard.includes("return String(base);") && !dashboard.includes("item.provider||item.providerLabel"),
  "Customer catalogue selection keys must not expose supplier routing");
assert.ok(checkout.includes("card.dataset.productKey"), "Checkout must resolve opaque product selection tokens");
assert.ok(!checkout.includes("selected.provider") && !checkout.includes("selected.country"),
  "Customer checkout requests must not submit supplier routing details");
assert.ok(fs.readFileSync("api-handlers/catalog.js", "utf8").includes("sealCatalogProductToken"),
  "Public supplier catalogue IDs must be encrypted before they reach the customer");
assert.ok(fs.readFileSync("api-handlers/orders/create.js", "utf8").includes("openCatalogProductToken"),
  "Checkout must validate and resolve encrypted catalogue selections on the server");

assert.ok(orderCreate.includes('if (productType === "manual_service")') &&
  orderCreate.includes('selectedProvider = "manual"'),
  "Hosting and SSL checkout must create a manual fulfilment quote");
assert.ok(orderCreate.includes('if (productType === "business_email")') &&
  orderCreate.includes("businessEmail.quoteBusinessEmail") &&
  orderCreate.includes('selectedProvider = "openprovider"'),
  "Business Email checkout must quote through Openprovider");
assert.ok(orderCreate.includes('if (productType === "mobile_proxy")') &&
  orderCreate.includes("proxycheap.getPrice") &&
  orderCreate.includes("proxycheap.quotePrice"),
  "Mobile proxy checkout must retrieve and validate a current ProxyCheap retail quote");
assert.ok(orderCreate.includes('if (productType === "smm_service")') &&
  orderCreate.includes("provider = 'justanotherpanel'") &&
  orderCreate.includes("calculateSmmOrderPrice"),
  "Social services checkout must use only published JAP products and a server-calculated retail price");
const activeSupplierSwitches = orderCreate.slice(
  orderCreate.indexOf("const fulfilmentSwitches = {"),
  orderCreate.indexOf("if (!Object.hasOwn(fulfilmentSwitches")
);
assert.ok(activeSupplierSwitches.includes("justanotherpanel:") &&
  activeSupplierSwitches.includes("proxycheap:") &&
  activeSupplierSwitches.includes("openprovider:") &&
  activeSupplierSwitches.includes("manual:") &&
  !/cloudzy|bitcall|fivesim|voidmob|namesilo|resellerspanel/i.test(activeSupplierSwitches),
  "Checkout must expose exactly the four approved integrations plus manual fulfilment");
assert.ok(!/cloudzy|bitcall|fivesim|voidmob|namesilo|resellerspanel/i.test(orderCreate),
  "Customer order handler must not call or select retired suppliers");
assert.ok(orderCreate.includes("four approved supplier integrations") &&
  orderCreate.includes("SMS verification") === false,
  "Unsupported non-approved services must fail closed before payment");

assert.ok(checkout.includes('visibleRows(category)'), "Checkout must search within the card's original category");

assert.ok(dashboard.includes('id="catalog-country"') && dashboard.includes("populateCountryOptions(data.countries)"),
  "Country selector must be populated from the supported country catalogue");
assert.ok(dashboard.includes('id="catalog-service-filter"') && dashboard.includes("updateCategoryFilters()"),
  "Each connectivity category must expose a category-specific service dropdown");
assert.ok(dashboard.includes('id="catalog-country-filter"') && dashboard.includes("countryMatches"),
  "eSIM, proxy and dedicated-number categories must expose country/coverage filtering");
assert.ok(dashboard.includes('catalog-icon-no-tile') && dashboard.includes("background:transparent!important") &&
  dashboard.includes(".catalog-compact .catalog-art-icon"),
  "Service logos must render without a white tile, frame, padding or shadow");
assert.ok(dashboard.includes('"whatsapp","telegram","gmail"') &&
  dashboard.includes('const orderedRows=category==="sms"') &&
  dashboard.includes('Number(a.priceCents||0)-Number(b.priceCents||0)||smsPopularity(a)-smsPopularity(b)') &&
  dashboard.includes(': category==="rentals"') &&
  dashboard.includes('[...rows].sort((a,b)=>smsPopularity(a)-smsPopularity(b)'),
  "OTP must sort by lowest price first with popularity as a tie-breaker; rentals retain popularity ordering");
assert.ok(checkout.includes("data-rental-selected-price") && dashboard.includes("Choose your rental period"), "Rental product cards must explain period selection");
assert.ok(checkout.includes("data-rental-selected-price") && checkout.includes("updateRentalPrice"),
  "Rental card price must update immediately when its period is changed");
assert.ok(dashboard.includes("Receive an SMS code on a temporary number") &&
  dashboard.includes("Digital mobile data for an unlocked, eSIM-compatible device") &&
  dashboard.includes("Pay per GB. Choose your data allowance and validity") &&
  dashboard.includes("Private number for ongoing SMS and verification") &&
  dashboard.includes("Keep the same number for a selected period") &&
  dashboard.includes("Order this service for a public profile or post"),
  "All catalogue product families must have concise, useful customer-facing descriptions");
assert.ok(dashboard.includes("Unlimited traffic") && dashboard.includes('"Unlimited traffic · "') &&
  dashboard.includes("pricePerDayCents"),
  "Dedicated proxy terms must show unlimited traffic, the selected term and an effective daily rate");
assert.ok(dashboard.includes("groupProxyPlanRows") && dashboard.includes("pricePerGbCents") && dashboard.includes("durationOptions"), "Shared mobile proxy cards must show per-GB pricing and actual supplier duration tiers");
assert.ok(dashboard.includes('"per GB · "') && dashboard.includes('data-proxy-metered="true"') &&
  checkout.includes('"PER GB · "') && checkout.includes('Choose data package') &&
  premium.includes('data-proxy-metered="true"] .catalog-price-row strong::after'),
  "Shared mobile proxies must present per-GB prices, volume choices and live package totals");
assert.ok(dashboard.includes('replace(/\\b\\d+(?:\\.\\d+)?\\s*(?:gb|gigabytes?)\\b/g," ")') &&
  dashboard.includes("pricePerDayCents") && dashboard.includes('discountUnit=shared?"per GB":"per day"'),
  "Shared volume tiers and dedicated daily/weekly/monthly plans must group separately with accurate discount units");
assert.ok(dashboard.includes('if(new Set(values).size!==values.length)') && !dashboard.includes('if(variants.length<2||new Set(values).size!==values.length)'), "Single-plan proxy groups must still expose their GB/validity selector");
assert.ok(checkout.includes("proxyOptions.length > 0"), "Proxy package and validity selector must remain visible even when only one supplier plan exists");
assert.ok(dashboard.includes(".catalog-compact.catalog-proxies .catalog-art-icon") && dashboard.includes(".catalog-compact.catalog-proxies .catalog-brand-logo"), "Mobile proxy logo must stay compact in the icon-first storefront");
assert.ok(checkout.includes("data-proxy-duration") && checkout.includes("Choose rental period") &&
  checkout.includes("Save " + "' + esc(option.discountPercent) + (shared ? '% per GB' : '% per day')") &&
  checkout.includes("pricePerDayCents"),
  "Proxy selector must show volume discounts for shared packages and per-day savings for dedicated rental durations");
assert.ok(dashboard.includes('plan=>String(Number(plan.dataGb))+"|"+String(Number(plan.durationDays))') &&
  dashboard.includes("shortest term for this data allowance") &&
  checkout.includes("option.discountBasis"),
  "Shared proxy options must retain every real GB-and-duration combination and explain the correct discount comparison");
assert.ok(accountPage.includes('welcomeToastTimer=window.setTimeout') &&
  accountPage.includes('},5000);') && accountPage.includes('toast.hidden=true;'),
  "Account welcome notification must be a temporary five-second popup, not a persistent page banner");
assert.ok(admin.includes('id="smm-select-all-top"') && adminSmm.includes('selectAllTop?.addEventListener("click", async () => { if (!catalogueLoaded) await load(true); selectAllServices(); })'),
  "Admin top-level Select All must select all services from the currently active supplier");
assert.ok(checkout.includes("activateServiceCard"), "Full service-card clicks must open the configured product options");
assert.ok(checkout.includes("selectProduct") && checkout.includes("returnUrl.searchParams.set(\"selectProduct\""), "Signed-out product selection must be preserved through login");
assert.ok(checkout.includes("tryOpenRequestedProduct") && accountPage.includes("accountReturnTo") && accountPage.includes("window.location.replace(accountReturnTo)"), "Successful sign-in must return to the selected product and reopen checkout");
assert.ok(dashboard.includes("Pay per GB. Choose your data allowance") && dashboard.includes("Keep the same number for a selected period") && dashboard.includes("Order this service for a public profile or post"), "Storefront product descriptions must be concise");
assert.ok(checkout.includes("window.location.assign(data.checkoutUrl)"), "Successful Squad checkout preparation must redirect to the hosted payment page");

assert.ok(checkout.includes("selectProduct") && checkout.includes("returnUrl.searchParams.set(\"selectProduct\""),
  "A signed-out customer must return to the exact product they selected after sign-in");
assert.ok(dashboard.includes("const requestedCountry=params.get(\"country\")") &&
  dashboard.includes("countryInput.value=requestedCountry.toLowerCase()"),
  "The selected product country must also be restored after sign-in");
assert.ok(checkout.includes("tryOpenRequestedProduct") && accountPage.includes("accountReturnTo") &&
  accountPage.includes("window.location.replace(accountReturnTo)"),
  "After sign-in the selected product must reopen its checkout options");
assert.ok(dashboard.includes("Pay per GB. Choose your data allowance") &&
  dashboard.includes("Keep the same number for a selected period") &&
  dashboard.includes("Order this service for a public profile or post"),
  "Catalogue descriptions must be short and useful instead of tall repeated paragraphs");
const squadMigration = fs.readFileSync("db/migrations/011_squad_payment_provider.sql", "utf8");
assert.ok(walletDepositApi.includes("SQUAD_CONFIG_MISSING") &&
  walletApi.includes("42P10") && fs.readFileSync("lib/launch-readiness.js", "utf8").includes("vf_wallet_topups") &&
  squadMigration.includes("provider IN ('monnify','squad')"),
  "Wallet funding must expose Squad setup errors and migration 011 must retain historical payment-provider attribution");
assert.ok(dashboard.includes('data-catalog-tab="proxies"'), "Mobile proxy category must be visible so customers can browse Proxy-Cheap offers.");
assert.ok(walletMigration.includes("CREATE TABLE IF NOT EXISTS vf_wallet_accounts") &&
  walletMigration.includes("CREATE TABLE IF NOT EXISTS vf_wallet_transactions") &&
  walletMigration.includes("CREATE TABLE IF NOT EXISTS vf_wallet_topups"),
  "Wallet migration must create balance, immutable ledger and historical top-up records");
assert.ok(walletLibrary.includes("ON CONFLICT (user_id, reference_type, reference_id) DO NOTHING") &&
  walletLibrary.includes("refundFailedOrder"),
  "Wallet ledger must be idempotent and expose failed-order refunds");
assert.ok(walletApi.includes("getSessionUser") && walletApi.includes("vf_wallet_transactions"),
  "Wallet balance and history must be restricted to the signed-in customer");
assert.ok(walletDepositApi.includes("getCheckoutAmount") && walletDepositApi.includes("initiateSquadPayment"),
  "Wallet deposits must use configured currency conversion and Squad hosted checkout");
assert.ok(walletAccount.includes("/api/wallet/deposit") && walletAccount.includes("amountUsdCents"),
  "Account wallet panel must fund the wallet through the protected deposit API");
assert.ok(accountPage.includes('id="panel-wallet"') && accountPage.includes('data-panel="wallet"'),
  "Customer account must expose a wallet panel");
assert.ok(accountPage.includes('id="account-welcome-toast"') && accountPage.includes('showWelcomeToast(user)') && accountPage.includes('5000);'), "Account welcome message must appear as a five-second popup");
assert.ok(paymentService.includes("verifyAndApplySquadPayment") &&
  paymentService.includes("postWalletTransaction") &&
  paymentWebhook.includes("verifyAndApplySquadPayment"),
  "Wallet top-ups and product orders must be credited only after server-side Squad verification");
assert.ok(orderCreate.includes('paymentMethod === "wallet"') &&
  orderCreate.includes('if (paymentMethod !== "wallet")') &&
  orderCreate.includes("createWalletOrder") &&
  checkout.includes('value="wallet" checked') &&
  !checkout.includes('value="squad"') &&
  !checkout.includes('value="nowpayments"'),
  "Every product checkout must use the wallet; direct Squad and Crypto order payments must be unavailable");
assert.ok(walletDepositApi.includes("walletAmountMinor<500") &&
  accountPage.includes('id="wallet-fund-amount" type="number" min="5"'),
  "Wallet top-ups must enforce the $5 minimum in the API and account form");
assert.ok(orderCreate.includes('await businessEmail.persistCheckoutSelection(client, { userId: user.id, orderId, quote });'),
  "Wallet-paid Business Email orders must persist mailbox selections before fulfilment");
const walletPaymentMigration = fs.readFileSync("db/migrations/026_wallet_payment_provider.sql", "utf8");
assert.ok(walletPaymentMigration.includes("vf_payments_provider_check") &&
  walletPaymentMigration.includes("'wallet'") && walletPaymentMigration.includes("'nowpayments'"),
  "The database must permit wallet as a verified order payment provider");
const migrationHook = fs.readFileSync("scripts/run-production-migrations.js", "utf8");
const vercelConfig = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
assert.ok(migrationHook.includes('process.env.VERCEL_ENV !== "production"') &&
  vercelConfig.installCommand === "npm install && node scripts/run-production-migrations.js",
  "Only Production deployment builds may apply pending Supabase migrations");
assert.ok(fulfilment.includes("refundFailedOrder") &&
  fulfilment.includes("wallet_refund_credited") &&
  fulfilment.includes('failedStatuses.includes(status)'),
  "Confirmed failed or refunded supplier orders across service types must be returned to the wallet");


assert.ok(!dashboard.includes('String(x.provider||"Supplier").toUpperCase()'), "Customer dashboard must not display supplier names");
assert.ok(!dashboard.includes('String(x.provider||"supplier").toUpperCase()'), "Customer dashboard price labels must not display supplier names");
assert.ok(!dashboard.includes("supplierCoverage"), "Public dashboard must not read supplier connection metadata");
assert.ok(!home.includes("connected suppliers"), "Homepage must not expose supplier relationships");
assert.ok(ordersApi.includes("supplier_order_id") === false, "Customer order API must not return supplier order identifiers");
assert.ok(ordersApi.includes("product_snapshot") === false, "Customer order API must not return internal supplier product snapshots");
assert.ok(accessApi.includes("VERIFYFLOW_ADMIN_EMAILS"), "Admin access must be checked on the server");
assert.ok(admin.includes("/api/admin/access"), "Admin page must check authorization before showing its interface");

assert.ok(admin.includes("Social Media Boosters — Product Manager"), "Admin must expose SMM product management");
assert.ok(admin.includes('id="smm-product-form"'), "Admin must contain the product publishing form");
assert.ok(admin.includes('class="admin-workspace-nav"') && admin.includes('href="#smm-products-manager"'), "Admin must provide direct navigation to product management");
assert.ok(admin.includes("＋ Add or edit products"), "Admin must surface a prominent add/edit products action");
assert.ok(admin.indexOf('id="smm-products-manager"') < admin.indexOf('id="launch-readiness"'), "Product manager must appear before the long launch-readiness report");
assert.ok(admin.includes('id="orders-panel"') && admin.includes('id="supplier-connections-panel"') && admin.includes('id="supplier-connections-content"') && admin.includes('id="customer-support-inbox"'), "Admin workspace navigation targets must exist");
assert.ok(admin.includes('id="fulfilment-queue-panel"') && admin.includes('id="fulfilment-queue-body"'), "Admin fulfilment section and table body IDs must be distinct");
assert.ok(admin.includes('/admin.css') && admin.includes('admin-stat-orders'), "Admin must load its own readable stylesheet and order overview");
assert.ok(adminSmm.includes('fetch("/api/admin/smm-products"'), "Admin must save products through the protected API");
assert.ok(adminSmm.includes("Save and publish product"), "Admin must provide an explicit publish action");
assert.ok(adminSmm.includes("Database setup required"), "Admin must disable publishing until the SMM product table exists");
assert.ok(admin.includes("smm-select-all") && admin.includes("smm-select-visible") && admin.includes("smm-service-list"), "Admin must support selecting the full or filtered supplier catalogue");
assert.ok(admin.includes('id="smm-select-all-top"') && adminSmm.includes('selectAllTop?.addEventListener("click", async () => { if (!catalogueLoaded) await load(true); selectAllServices(); })'),
  "Admin must expose a visible top-level Select All control that selects the currently chosen supplier catalogue");
assert.ok(!admin.includes('href="/premium.css"') && fs.readFileSync("admin.css", "utf8").includes("high-contrast light operations workspace"),
  "Admin must use its dedicated high-contrast workspace styles instead of the storefront dark theme");
assert.ok(admin.includes("smm-markup-percent"), "Admin must accept a percentage markup instead of a fixed retail price");
assert.ok(adminSmm.includes("action: \"bulk\"") && adminSmm.includes("selectedServices"), "Admin must bulk publish the selected supplier services");
assert.ok(smmAdminApi.includes("jsonb_to_recordset") && smmAdminApi.includes("markupPercent"), "Admin API must calculate and save bulk retail prices from percentage markup");
assert.ok(smmAdminApi.includes('body.action === "deduplicate"') && smmAdminApi.includes("ORDER BY retail_rate_minor_per_1000 DESC") && smmAdminApi.includes("r.duplicate_rank > 1"), "Duplicate cleanup must soft-hide lower-priced matching listings and keep the highest-priced version");
assert.ok(adminSmm.includes('JSON.stringify({ action: "deduplicate" })') && adminSmm.includes("highest-priced version"), "Admin product manager must run and report duplicate product cleanup");
assert.ok(smmAdminApi.includes("readProvider(provider)"), "Admin must validate chosen supplier service IDs");
assert.ok(smmAdminApi.includes("retail_rate_minor_per_1000"), "Admin must persist a retail rate per 1,000");
assert.ok(smmAdminApi.includes("productsTableReady"), "Admin must report whether the SMM product table is installed");
assert.ok(smmAdminApi.includes('["42P01", "42703"].includes(error.code)'), "Missing SMM table or category columns must be handled without hiding supplier catalogues");
assert.ok(smmAdminApi.includes("productsMessage"), "Admin must explain when the SMM database migration is missing");
assert.ok(smmSupplier.includes('action: "add"') && smmSupplier.includes('action: "status"'), "SMM supplier orders and status must be wired");
assert.ok(orderCreate.includes("FROM vf_smm_products WHERE id = $1 AND is_active = TRUE"), "Checkout must quote saved active product records");
assert.ok(orderCreate.includes("supplier_service_id"), "Checkout must use the owner-selected supplier service ID");
assert.ok(checkout.includes("data-smm-link") && checkout.includes("data-smm-quantity"), "Storefront SMM products must collect destination URL and quantity");
assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS vf_smm_products"), "Database migration must create the saved product table");
const retiredSupplierMigration = fs.readFileSync("db/migrations/015_retire_peakerr_catalogue.sql", "utf8");
assert.ok(retiredSupplierMigration.includes("DELETE FROM vf_smm_products WHERE provider = 'peakerr'") &&
  retiredSupplierMigration.includes("CHECK (provider = 'justanotherpanel')"),
  "Retired Peakerr listings must be removed and only JAP remain in the SMM product catalogue");

// The landing page needs indexable metadata and valid structured data.
assert.match(home, /<title>VerifyFlow[^<]+<\/title>/i);
assert.match(home, /<meta name="description" content="[^"]+"/i);
assert.match(home, /<link rel="canonical" href="https:\/\/verifyflow\.us\.ci\/">/i);
const jsonLd = home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
assert.ok(jsonLd, "Homepage must contain JSON-LD");
const structuredData = JSON.parse(jsonLd[1]);
assert.ok(structuredData["@graph"].some(node => node["@type"] === "WebSite"));
assert.ok(structuredData["@graph"].some(node => node["@type"] === "Organization"));

// The carousel and card layouts must remain responsive and compact on mobile.
assert.match(styles, /\.spotlight-slide\{min-height:286px\}/);
assert.match(styles, /\.marketplace-grid\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
assert.match(styles, /@media\(max-width:700px\)[\s\S]*?\.marketplace-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
assert.match(dashboard, /\.catalog-grid\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
assert.match(dashboard, /@media\(max-width:600px\)[\s\S]*?\.catalog-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);

assert.ok(robots.includes("Sitemap: https://verifyflow.us.ci/sitemap.xml"));
assert.ok(sitemap.includes("<loc>https://verifyflow.us.ci/</loc>"));
assert.ok(sitemap.includes("<loc>https://verifyflow.us.ci/dashboard.html</loc>"));

assert.ok(dashboard.includes("function compactProductCard(category,item)"), "Customer catalogue must render compact icon-led product rows");
assert.ok(dashboard.includes("function renderMarketingHierarchy(rows)"), "SMM catalogue must group services by platform and subcategory");
assert.ok(dashboard.includes('class="catalog-platform-group"') && dashboard.includes('class="catalog-service-group"'), "SMM platform and service groups must be expandable dropdowns");
assert.ok(dashboard.includes('x.description||""'), "SMM services must display their actual supplier description when available");
assert.ok(dashboard.includes('["airalo","airalo.com"]') && dashboard.includes('["holafly","holafly.com"]'), "eSIM provider logos must be mapped to provider brands");
assert.ok(dashboard.includes(".catalog-item.catalog-compact") && dashboard.includes(".catalog-platform-group>summary"), "Storefront must use compact icon-first styling and clear platform dropdown rows");


const domainsPage = fs.readFileSync("domains.js", "utf8");
assert.ok(dashboard.includes("Not yet supported") && domainsPage.includes("Not yet supported"), "Unsupported supplier services and unsupported domain extensions must be clearly labelled.");
const domainCatalog = fs.readFileSync("api-handlers/domains/catalog.js", "utf8");
const domainSearch = fs.readFileSync("api-handlers/domains/search.js", "utf8");
assert.ok(domainsPage.includes("VerifyFlow registration price:") && domainsPage.includes("checkout is temporarily paused") &&
  domainsPage.includes("data.retailPriceUsd"),
  "Domain search must show the VerifyFlow retail registration price and clearly explain when checkout is paused.");
assert.ok(domainsPage.includes("Not yet supported") && domainsPage.includes("registrationSupported") &&
  domainsPage.includes("transferSupported") && domainCatalog.includes("registrationSupportLabel") &&
  domainCatalog.includes("transferSupportLabel") && domainSearch.includes('status: "not_supported"') &&
  domainSearch.includes('domain.endsWith(suffix)'),
  "Unsupported domain registration and transfer extensions must be labelled and blocked before checkout.");
assert.ok(dashboard.includes('data-catalog-tab="hosting"') && dashboard.includes('data-nav-category="hosting"') &&
  dashboard.includes('data-menu-category="hosting"') && dashboard.includes("catalog-hosting"),
  "VerifyFlow hosting and SSL must be visible as a customer-selectable catalogue category.");
assert.ok(checkout.includes('type: "manual_service"') && checkout.includes("data-manual-service-details") &&
  orderCreate.includes('productType === "manual_service"') && fulfilment.includes('provider === "manual"'),
  "Paid hosting and SSL orders must use server-side quotes and the manual fulfilment queue.");
assert.ok(!dashboard.includes("Cloudzy") && !checkout.includes("Cloudzy") &&
  !checkout.includes("api/cloudzy") && !dashboard.includes("api/cloudzy") &&
  dashboard.includes("Request a server quote"),
  "RDP/VPS pages must not load Cloudzy listings or app selection; they must route to manual support.");
assert.ok(dashboard.includes("grid-template-columns:minmax(0,1fr)!important") &&
  dashboard.includes("catalog-item-detail{") && dashboard.includes("max-height:none!important"),
  "Mobile catalogue cards must show full product descriptions and selectable controls in a single readable column.");


assert.ok(hostingPage.includes("VerifyFlow Business Email") && hostingPage.includes('href="/business-email.html"') &&
  !hostingPage.includes("Titan Business Email") && !hostingPage.includes("Request on VerifyFlow"),
  "Published-price VerifyFlow Business Email must lead directly to its secure mailbox checkout, not a quote request.");
assert.ok(hostingPage.includes("Google Workspace supplier pricing") && hostingPage.includes("Request a quote") &&
  !hostingPage.includes("</p></button></article>"),
  "Only services without confirmed live pricing may remain enquiry-only, and hosting cards must have valid markup.");
const apiRoutes = fs.readFileSync("api/index.js", "utf8");
assert.ok(!dashboard.includes("/api/proxies/catalog") && !apiRoutes.includes('"proxies/catalog"'),
  "Raw ProxyCheap catalogue identifiers must not be exposed through a customer-facing route.");
assert.ok(!publicProxyQuote.includes('provider: "proxycheap"') &&
  !publicProxyQuote.includes("supplierPriceCents: quote.supplierPriceCents") &&
  publicProxyQuote.includes('productName: "VerifyFlow Mobile Proxy"'),
  "Proxy quotes must expose only the VerifyFlow retail price and generic product name.");
assert.ok(!publicProxyQuote.includes("Proxy-Cheap rejected") && !publicProxyQuote.includes("valid Proxy-Cheap"),
  "Customer-facing proxy quote errors must use VerifyFlow branding.");

console.log("VerifyFlow marketplace, SMM product manager, supplier order wiring and SEO checks passed.");

assert.ok(dashboard.includes('active==="marketing"?results:results.slice(0,renderedCount)') && dashboard.includes('loadMore.hidden=active==="marketing"'), "All SMM platforms and services must render together without pagination.");
assert.ok(dashboard.includes("all platforms shown") && dashboard.includes("renderMarketingHierarchy(visible)"), "All social platforms must be listed with expandable service groups.");
assert.ok(checkout.includes('class="vf-smm-live-total"') && checkout.includes('Math.ceil(Number(product.price) * quantity / 1000)'), "SMM quantity changes must show the calculated total before checkout.");
assert.ok(checkout.includes('if (category === "dedicated") return { type: "dedicated_number"') && checkout.includes('window.location.assign(data.checkoutUrl)'), "Dedicated-number cards must use the shared secure checkout redirect.");
assert.ok(orderCreate.includes('productType || "") === "esim"') && orderCreate.includes("eSIM is not yet supported") && orderCreate.includes("HLR lookup is not yet supported"), "eSIM and HLR must be blocked from new checkout as not yet supported.");
assert.ok(dashboard.includes('const categoryKeys=["sms","rentals","dedicated","esim","proxies","hlr","webphone","marketing","rdp","hosting"]') && dashboard.includes('if(active==="esim")') && dashboard.includes("eSIM · Not yet supported") && proxyCatalog.includes('esim: { ok: true, items: [], message: "eSIM services are " + notSupported }') && proxyCatalog.includes('const notSupported = "Not yet supported by the four approved supplier integrations."'), "eSIM must remain visible as Not yet supported with no purchasable listings.");
assert.ok(dashboard.includes('data-catalog-tab="hlr"') && dashboard.includes("HLR · Not yet supported") && dashboard.includes('data-catalog-tab="webphone"') && dashboard.includes("WebPhone · Not yet supported"), "HLR and WebPhone must be visible as not-yet-supported categories.");
assert.ok(orderCreate.includes('checkoutUrl, paymentReference') && !orderCreate.includes('checkoutUrl: provider.checkoutUrl, paymentReference'), "The shared checkout response must use the initialized URL for Squad checkout.");
assert.ok(orderCreate.includes("providerMessage") && orderCreate.includes("providerStatus"), "Payment failures must preserve safe provider diagnostics.");

const panelTheme = fs.readFileSync("panel-theme.css", "utf8");
const panelShell = fs.readFileSync("panel-shell.js", "utf8");
assert.ok(proxyCatalog.includes("SMS verification, including Telegram, WhatsApp and Facebook codes") &&
  proxyCatalog.includes("Not yet supported by the four approved supplier integrations") &&
  !proxyCatalog.includes("fivesim") && !proxyCatalog.includes("voidmob") &&
  !orderCreate.includes("fivesim.quoteOtpProduct") && !orderCreate.includes("voidmob.") &&
  dashboard.includes("RDP &amp; VPS · Manual quote"),
  "SMS services including Telegram must stay visibly unsupported until an approved supplier can fulfil them; retired SMS suppliers must not be called.");
for (const page of [home, dashboard, accountPage]) {
  assert.ok(page.includes('href="/panel-theme.css"'), "Customer pages must load the shared dark panel theme");
  assert.ok(page.includes('src="/panel-shell.js"'), "Customer pages must load the shared mobile panel navigation");
}
assert.ok(panelTheme.includes("--panel-bg:#272941") && panelTheme.includes("--panel-teal:#00b99a"),
  "The customer panel theme must match the supplied dark navy and teal reference");
assert.ok(panelShell.includes("Home") && panelShell.includes("eSIM") && panelShell.includes("OTP") &&
  panelShell.includes("Top up") && panelShell.includes("More services & account"),
  "The mobile panel must provide the five reference navigation destinations");
assert.ok(dashboard.includes('data-catalog-tab="proxies"') && dashboard.includes('const categoryKeys=["sms","rentals","dedicated","esim","proxies"'),
  "Mobile proxy products must be reachable from the customer catalogue category");
assert.ok(panelShell.includes('/dashboard.html?category=proxies#catalogue'),
  "Mobile More menu must link to the mobile proxy catalogue");
assert.ok(proxyCatalog.includes('proxies: { ok: true, items: proxyItems') && proxyCatalog.includes("proxycheap.quotePrice"),
  "The customer catalogue API must expose retail-priced mobile proxy packages");

assert.ok(panelTheme.includes("Bitcall mobile dashboard reference"), "Mobile dashboard must include the Bitcall reference layout");
assert.ok(panelTheme.includes(".account-page{min-height:calc(100dvh - 74px)"), "Account and wallet screens must use the same mobile panel theme");
assert.ok(panelShell.includes('href: "/dashboard.html"') && panelShell.includes('category === "esim"'), "Mobile bottom navigation must route to dashboard, eSIM and OTP sections");
assert.ok(home.includes('id="catalogue"') && home.includes('href="/panel-theme.css"'), "The main domain must render the Bitcall-style dashboard directly");
