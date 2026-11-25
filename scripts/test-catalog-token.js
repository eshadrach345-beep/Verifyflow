"use strict";

const assert = require("node:assert/strict");

process.env.DATABASE_URL = "postgres://verifyflow-test:secret@example.invalid/verifyflow";
delete process.env.VERIFYFLOW_CATALOG_TOKEN_SECRET;
process.env.SUPABASE_JWT_SECRET = "";
const { sealCatalogProductToken, openCatalogProductToken } = require("../lib/catalog-token");

const legacyDatabaseToken = sealCatalogProductToken({
  provider: "fivesim", productType: "sms_otp", productId: "legacy", country: "us"
});
process.env.SUPABASE_JWT_SECRET = "supabase-stable-test-secret";
assert.deepEqual(openCatalogProductToken(legacyDatabaseToken), {
  provider: "fivesim", productType: "sms_otp", productId: "legacy", country: "us"
}, "Tokens issued with the old database-derived key must remain readable during migration");
const supabaseKeyToken = sealCatalogProductToken({
  provider: "fivesim", productType: "sms_otp", productId: "supabase", country: "us"
});
process.env.DATABASE_URL = "postgres://legacy-neon:rotated@example.invalid/verifyflow";
assert.deepEqual(openCatalogProductToken(supabaseKeyToken), {
  provider: "fivesim", productType: "sms_otp", productId: "supabase", country: "us"
}, "New catalogue tokens must remain stable when the abandoned Neon DATABASE_URL is removed or rotated");

const source = {
  provider: "fivesim",
  productType: "sms_otp",
  productId: "whatsapp",
  country: "gb",
  countryCode: "GB_1"
};
const fivesimSource = { provider: "fivesim", productType: "sms_otp", productId: "whatsapp", country: "us", countryCode: "US_1", productName: "WhatsApp" };
const fivesimToken = sealCatalogProductToken(fivesimSource);
assert.deepEqual(openCatalogProductToken(fivesimToken), fivesimSource);

const proxySource = { provider: "proxycheap", productType: "mobile_proxy", productId: "rotating-mobile", planId: "basic", productName: "Rotating Mobile Proxy" };
const proxyToken = sealCatalogProductToken(proxySource);
assert.deepEqual(openCatalogProductToken(proxyToken), proxySource);

const token = sealCatalogProductToken(source);
assert.match(token, /^vf1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
assert.equal(token.includes(source.productId), false);
assert.equal(token.toLowerCase().includes(source.provider), false);
assert.deepEqual(openCatalogProductToken(token), source);

const other = sealCatalogProductToken({ ...source, productId: "telegram", productName: "Telegram" });
assert.deepEqual(openCatalogProductToken(other), {
  provider: "fivesim", productType: "sms_otp", productId: "telegram", country: "gb", countryCode: "GB_1", productName: "Telegram"
});
assert.notEqual(token, sealCatalogProductToken(source), "Tokens should use fresh IVs");

const tamperedParts = token.split(".");
tamperedParts[3] = (tamperedParts[3][0] === "A" ? "B" : "A") + tamperedParts[3].slice(1);
const tamperedToken = tamperedParts.join(".");
for (const invalid of [
  tamperedToken,
  "plan_supplier_internal_987",
  "vf2.bad.bad.bad",
  "vf1.bad.bad.bad"
]) {
  assert.throws(() => openCatalogProductToken(invalid), error => error.code === "INVALID_CATALOG_SELECTION");
}
assert.throws(() => sealCatalogProductToken({ ...source, provider: "bitcall" }), error => error.code === "INVALID_CATALOG_SELECTION", "retired Bitcall tokens must not be issued");
assert.throws(
  () => sealCatalogProductToken({ ...source, provider: "unknown" }),
  error => error.code === "INVALID_CATALOG_SELECTION"
);
console.log("Catalogue token tests passed (authenticated encryption, Supabase key priority, legacy-key compatibility, tamper rejection and provider/type validation).");
