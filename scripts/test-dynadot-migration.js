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
