"use strict";

const assert = require("node:assert/strict");
const businessEmail = require("../lib/business-email");
const domainTools = require("../lib/business-email-domain");

process.env.BUSINESS_EMAIL_ENCRYPTION_KEY = "business-email-domain-test-secret-with-enough-entropy";

async function main() {
  assert.equal(domainTools.normalizeDomain(" HTTPS://Example.COM/path "), "example.com");
  assert.deepEqual(domainTools.splitDomain("mybusiness.com.ng"), {
    name: "mybusiness", extension: "com.ng"
  });
  assert.deepEqual(domainTools.splitDomain("shop.example.co.uk"), {
    name: "shop.example", extension: "co.uk"
  });
  assert.equal(domainTools.normalizeDomain("bücher.de"), "xn--bcher-kva.de");
  assert.throws(() => domainTools.normalizeDomain("not a domain"),
    error => error.code === "BUSINESS_EMAIL_INVALID_DOMAIN");
  const longDomain = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(57), "com"].join(".");
  assert.throws(() => domainTools.createVerificationChallenge({ userId: "customer-1", domain: longDomain, key: businessEmail.domainVerificationKey() }),
    error => error.code === "BUSINESS_EMAIL_DOMAIN_TOO_LONG_FOR_VERIFICATION");

  const key = businessEmail.domainVerificationKey();
  const now = 1_700_000_000_000;
  const challenge = domainTools.createVerificationChallenge({
    userId: "customer-1",
    domain: "Example.com",
    key,
    now
  });
  assert.equal(challenge.domain, "example.com");
  assert.equal(challenge.recordName, "_verifyflow-business-email.example.com");
  assert.equal(challenge.recordType, "TXT");
  assert.ok(challenge.recordValue.startsWith("verifyflow-verification="));
  assert.ok(challenge.token.length < 255, "DNS verification TXT payload should fit within one DNS TXT character-string");
  assert.equal(domainTools.validateVerificationToken({
    userId: "customer-1", domain: "example.com", token: challenge.token, key, now
  }), true);
  assert.equal(domainTools.validateVerificationToken({
    userId: "customer-2", domain: "example.com", token: challenge.token, key, now
  }), false, "a challenge must be bound to the signed-in customer");
  assert.equal(domainTools.validateVerificationToken({
    userId: "customer-1", domain: "other.example", token: challenge.token, key, now
  }), false, "a challenge must be bound to one domain");
  assert.equal(domainTools.validateVerificationToken({
    userId: "customer-1", domain: "example.com", token: challenge.token, key, now: now + 60 * 60 * 1000
  }), false, "expired verification challenges must be rejected");
  assert.equal(domainTools.validateVerificationToken({
    userId: "customer-1", domain: "example.com", token: challenge.token + "tampered", key, now
  }), false, "tampered verification challenges must be rejected");

  assert.equal(await domainTools.verifyDomainDns({
    userId: "customer-1",
    domain: "example.com",
    token: challenge.token,
    key,
    now,
    lookupTxt: async hostname => {
      assert.equal(hostname, "_verifyflow-business-email.example.com");
      return [["verifyflow-verification=", challenge.token]];
    }
  }), true);

  await assert.rejects(
    domainTools.verifyDomainDns({
      userId: "customer-1",
      domain: "example.com",
      token: challenge.token,
      key,
      now,
      lookupTxt: async () => [["unrelated-record"]]
    }),
    error => error.code === "BUSINESS_EMAIL_DOMAIN_NOT_VERIFIED"
  );

  const records = domainTools.buildDnsRecords([
    { host: "selector._domainkey", type: "TXT", value: "v=DKIM1; k=rsa; p=test" }
  ]);
  assert.ok(records.some(record => record.type === "MX" && record.value === "mail.op-email.eu"));
  assert.ok(records.some(record => record.type === "TXT" && record.value === "v=spf1 mx a -all"));
  assert.ok(records.some(record => record.host === "selector._domainkey" && record.type === "TXT"));

  console.log("External Business Email domain validation and DNS instruction tests passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
