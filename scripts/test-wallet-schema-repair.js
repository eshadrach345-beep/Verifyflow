"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");

const migration = fs.readFileSync("db/migrations/009_wallet_smm_schema_repair.sql", "utf8");
const currentSchema = fs.readFileSync("db/migrations/023_restore_current_rdp_wallet_schema.sql", "utf8");
const refundReversal = fs.readFileSync("db/migrations/024_allow_wallet_refund_reversals.sql", "utf8");
const walletPaymentProvider = fs.readFileSync("db/migrations/026_wallet_payment_provider.sql", "utf8");
const retireMonnify = fs.readFileSync("db/migrations/032_retire_monnify_payment_provider.sql", "utf8");
const readiness = fs.readFileSync("lib/launch-readiness.js", "utf8");
const wallet = fs.readFileSync("lib/wallet.js", "utf8");
const walletApi = fs.readFileSync("api-handlers/wallet/index.js", "utf8");
const depositApi = fs.readFileSync("api-handlers/wallet/deposit.js", "utf8");
const smmApi = fs.readFileSync("api-handlers/admin/smm-products.js", "utf8");
const checkout = fs.readFileSync("dashboard-checkout.js", "utf8");
const account = fs.readFileSync("account.html", "utf8");

const migrationFiles = fs.readdirSync("db/migrations").filter(name => /^\d+_[a-z0-9_]+\.sql$/i.test(name));
for (const file of migrationFiles) {
  const sql = fs.readFileSync("db/migrations/" + file, "utf8");
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT)\s*;/im, file + " must use the migration runner transaction");
}

assert.match(migration, /ALTER COLUMN supplier_service_id TYPE TEXT/);
assert.match(migration, /vf_smm_products_one_active_supplier_service_uidx/);
assert.match(migration, /ORDER BY retail_rate_minor_per_1000 DESC/);
assert.match(migration, /vf_wallet_accounts_user_id_repair_uidx/);
assert.match(migration, /vf_wallet_transactions_reference_repair_uidx/);
assert.match(migration, /vf_wallet_topups_payment_reference_repair_uidx/);
assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS vf_wallet_topups"));
assert.ok(readiness.includes('"009_wallet_smm_schema_repair"'));
assert.ok(readiness.includes('"vf_wallet_topups"'));
assert.ok(wallet.includes("ON CONFLICT (user_id) DO NOTHING"));
assert.ok(wallet.includes("ON CONFLICT (user_id, reference_type, reference_id) DO NOTHING"));
assert.ok(walletApi.includes('"42P01"') && walletApi.includes('"42P10"'));
assert.ok(depositApi.includes("validateWalletFundingAmount") && depositApi.includes("initiateFlutterwavePayment") && depositApi.includes("createInvoice"));
assert.ok(depositApi.includes("No wallet balance has been added"));
assert.ok(smmApi.includes("service_id TEXT"));
assert.ok(smmApi.includes("ON CONFLICT (provider, supplier_service_id) WHERE is_active = TRUE"));
assert.ok(checkout.includes("selectProduct") && checkout.includes("tryOpenRequestedProduct"));
assert.ok(account.includes("accountReturnTo") && account.includes("window.location.replace(accountReturnTo)"));

assert.ok(refundReversal.includes("balance_minor >= 0"));
assert.match(walletPaymentProvider, /DROP CONSTRAINT IF EXISTS vf_payments_provider_check/);
assert.ok(walletPaymentProvider.includes("CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'wallet'))"));
assert.ok(readiness.includes('"026_wallet_payment_provider"'), "wallet payment provider migration must remain launch-required");
assert.ok(retireMonnify.includes("vf_payments WHERE provider = 'monnify'"));
assert.ok(retireMonnify.includes("vf_wallet_topups WHERE provider = 'monnify'"));
assert.ok(retireMonnify.includes("vf_payment_webhook_events WHERE provider = 'monnify'"));
assert.ok(retireMonnify.includes("CHECK (provider IN ('squad', 'nowpayments', 'wallet'))"));
assert.ok(retireMonnify.includes("ALTER COLUMN provider DROP DEFAULT"));
assert.ok(readiness.includes('"032_retire_monnify_payment_provider"'), "Monnify retirement migration must remain launch-required");
assert.ok(refundReversal.includes("DROP CONSTRAINT"));
assert.ok(currentSchema.includes("CREATE TABLE IF NOT EXISTS vf_cloudzy_servers"));
assert.ok(currentSchema.includes("vf_cloudzy_servers_renewal_due_idx"));
assert.ok(currentSchema.includes("SQLSTATE 42P01"));
assert.ok(currentSchema.includes("'cloudzy','proxycheap'"));
assert.ok(currentSchema.includes("CHECK (provider IN ('monnify','squad','nowpayments'))"));
assert.ok(currentSchema.includes("'subscription_renewal'"));
assert.ok(!currentSchema.includes("BEGIN;") && !currentSchema.includes("COMMIT;"));

console.log("VerifyFlow wallet and SMM schema repair tests passed.");
