"use strict";

const assert = require("node:assert/strict");
const businessEmail = require("../lib/business-email");

process.env.SUPABASE_JWT_SECRET = "business-email-test-secret-with-enough-entropy";
const encrypted = businessEmail.encryptPassword("Strong!Mailbox2026");
assert.notEqual(encrypted.ciphertext, "Strong!Mailbox2026");
assert.equal(businessEmail.decryptPassword({
  password_ciphertext: encrypted.ciphertext,
  password_iv: encrypted.iv,
  password_auth_tag: encrypted.authTag
}), "Strong!Mailbox2026");

process.env.OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR = "799";
assert.equal(businessEmail.pricePerMailboxMinor(), 799);
process.env.OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR = "0";
assert.equal(businessEmail.pricePerMailboxMinor(), null);
delete process.env.OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR;
assert.equal(businessEmail.pricePerMailboxMinor(), null);

const valid = businessEmail.normalizeMailboxSelections([{
  prefix: "sales", displayName: "Sales Team", password: "Strong!Mailbox2026"
}, {
  prefix: "support", displayName: "Support Team", password: "Different!Password42"
}]);
assert.equal(valid.length, 2);
assert.equal(valid[0].prefix, "sales");
assert.equal(valid[1].prefix, "support");

assert.throws(() => businessEmail.normalizeMailboxSelections([
  { prefix: "info", displayName: "Info", password: "Strong!Mailbox2026" },
  { prefix: "INFO", displayName: "Other", password: "Different!Password42" }
]), error => error.code === "BUSINESS_EMAIL_DUPLICATE_PREFIX");

assert.throws(() => businessEmail.normalizeMailboxSelections([
  { prefix: "info", displayName: "Info", password: "weak" }
]), error => error.code === "BUSINESS_EMAIL_WEAK_PASSWORD");

console.log("Business Email validation and encrypted credential tests passed.");
