"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migrationPath = path.join(__dirname, "..", "db", "migrations", "029_dynadot_domain_product_types.sql");
const sql = fs.readFileSync(migrationPath, "utf8");

for (const productType of [
  "sms_otp", "long_term_number", "dedicated_number", "esim",
  "mobile_proxy", "smm_service", "hlr_lookup", "rdp_server", "business_email", "manual_service",
  "domain_registration", "domain_transfer", "domain_renewal"
]) {
  assert.match(sql, new RegExp("'" + productType + "'"), "migration must preserve/allow " + productType);
}
assert.match(sql, /ALTER TABLE public\.vf_orders/i);
assert.match(sql, /DROP CONSTRAINT IF EXISTS vf_orders_product_type_check/i);
assert.match(sql, /ADD CONSTRAINT vf_orders_product_type_check/i);
assert.match(sql, /ALTER TABLE public\.vf_dynadot_webhook_events ENABLE ROW LEVEL SECURITY/i);
console.log("Dynadot database migration checks passed.");

const securitySql = fs.readFileSync(path.join(__dirname, "..", "db", "migrations", "030_restrict_public_role_privileges.sql"), "utf8");
for (const statement of [
  /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated/i,
  /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated/i,
  /REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated/i,
  /REVOKE CREATE ON SCHEMA public FROM anon, authenticated/i,
  /ALTER DEFAULT PRIVILEGES FOR ROLE postgres/i,
  /ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin/i
]) assert.match(securitySql, statement, "security migration must revoke direct and future public-role grants");
console.log("Database public-role privilege checks passed.");
