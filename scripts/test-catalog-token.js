"use strict";

const assert = require("node:assert/strict");

process.env.DATABASE_URL = "postgres://verifyflow-test:secret@example.invalid/verifyflow";
const { sealCatalogProductToken, openCatalogProductToken } = require("../lib/catalog-token");

const source = {
  provider: "bitcall",
  productType: "sms_otp",
  productId: "ALPHA-GB-whatsapp",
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

const other = sealCatalogProductToken({ ...source, productId: "BRAVO-GB-telegram", productName: "Telegram" });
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
console.log("Catalogue token tests passed (authenticated encryption, tamper rejection and provider/type validation).");
