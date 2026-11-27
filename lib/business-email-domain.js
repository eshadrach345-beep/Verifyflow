"use strict";

const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const { domainToASCII } = require("node:url");
const dns = require("node:dns").promises;

const MULTI_LABEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au", "id.au",
  "co.nz", "net.nz", "org.nz", "ac.nz", "govt.nz",
  "com.ng", "org.ng", "net.ng", "name.ng", "mobi.ng",
  "com.gh", "org.gh", "edu.gh", "com.ke", "co.ke", "org.ke", "co.ug",
  "co.za", "org.za", "net.za", "com.br", "com.cn", "net.cn", "org.cn",
  "com.sg", "com.my", "com.in", "co.in", "net.in", "org.in",
  "co.jp", "ne.jp", "or.jp", "com.hk", "com.tw", "com.pk", "com.bd",
  "com.eg", "com.sa", "com.ae", "com.mx", "com.ar", "com.tr", "com.ph",
  "com.vn", "com.pl", "com.ua", "com.co", "com.pe", "com.cl"
]);

function normalizeDomain(value) {
  const raw = String(value || "").trim().replace(/^https?:\/\//i, "").split(/[/?#]/, 1)[0].replace(/\.$/, "");
  const domain = domainToASCII(raw).toLowerCase();
  if (!domain || domain.length > 253 ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    const error = new Error("Enter a valid domain name, such as example.com.");
    error.code = "BUSINESS_EMAIL_INVALID_DOMAIN";
    error.status = 400;
    throw error;
  }
  return domain;
}

function splitDomain(value) {
  const domain = normalizeDomain(value);
  const labels = domain.split(".");
  const lastTwo = labels.slice(-2).join(".");
  const extension = MULTI_LABEL_SUFFIXES.has(lastTwo) ? lastTwo : labels[labels.length - 1];
  const name = domain.slice(0, -(extension.length + 1));
  if (!name) {
    const error = new Error("This domain extension could not be separated safely.");
    error.code = "BUSINESS_EMAIL_DOMAIN_EXTENSION_UNSUPPORTED";
    error.status = 400;
    throw error;
  }
  return { name, extension };
}

function verificationSignature({ userId, domain, encoded, key }) {
  return createHmac("sha256", key)
    .update("verifyflow-business-email-domain:v1\n")
    .update(String(userId))
    .update("\n")
    .update(String(domain))
    .update("\n")
    .update(String(encoded))
    .digest("base64url");
}

function createVerificationChallenge({ userId, domain, key, now = Date.now() }) {
  const normalizedDomain = normalizeDomain(domain);
  const recordName = "_verifyflow-business-email." + normalizedDomain;
  if (recordName.length > 253) {
    const error = new Error("This domain is too long for the DNS verification record.");
    error.code = "BUSINESS_EMAIL_DOMAIN_TOO_LONG_FOR_VERIFICATION";
    error.status = 400;
    throw error;
  }
  const issuedAt = Number(now);
  if (!userId || !Buffer.isBuffer(key) || key.length < 32 || !Number.isFinite(issuedAt)) {
    const error = new Error("Domain verification is not configured correctly.");
    error.code = "BUSINESS_EMAIL_VERIFICATION_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  const payload = {
    version: 1,
    issuedAt,
    expiresAt: issuedAt + 60 * 60 * 1000,
    nonce: randomBytes(12).toString("hex")
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = verificationSignature({ userId, domain: normalizedDomain, encoded, key });
  const token = encoded + "." + signature;
  return {
    domain: normalizedDomain,
    recordName,
    recordType: "TXT",
    recordValue: "verifyflow-verification=" + token,
    token,
    expiresAt: new Date(payload.expiresAt).toISOString()
  };
}

function validateVerificationToken({ userId, domain, token, key, now = Date.now() }) {
  const normalizedDomain = normalizeDomain(domain);
  const rawToken = String(token || "");
  const parts = rawToken.split(".");
  if (!userId || !Buffer.isBuffer(key) || key.length < 32 || parts.length !== 2 ||
      parts[0].length > 300 || parts[1].length > 100) return false;
  const expected = verificationSignature({
    userId, domain: normalizedDomain, encoded: parts[0], key
  });
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(parts[1]);
  if (expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const currentTime = Number(now);
    return payload?.version === 1 &&
      /^[a-f0-9]{24}$/.test(String(payload.nonce || "")) &&
      Number.isFinite(Number(payload.issuedAt)) &&
      Number.isFinite(Number(payload.expiresAt)) &&
      Number(payload.issuedAt) <= currentTime + 60 * 1000 &&
      Number(payload.expiresAt) > currentTime &&
      Number(payload.expiresAt) - Number(payload.issuedAt) === 60 * 60 * 1000;
  } catch { return false; }
}
async function verifyDomainDns({ userId, domain, token, key, now = Date.now(), lookupTxt = dns.resolveTxt }) {
  const normalizedDomain = normalizeDomain(domain);
  if (!validateVerificationToken({ userId, domain: normalizedDomain, token, key, now })) {
    const error = new Error("Generate a fresh domain verification record before continuing.");
    error.code = "BUSINESS_EMAIL_VERIFICATION_TOKEN_INVALID";
    error.status = 409;
    throw error;
  }
  let rows = [];
  try { rows = await lookupTxt("_verifyflow-business-email." + normalizedDomain); }
  catch { rows = []; }
  const values = Array.isArray(rows) ? rows.map(row => Array.isArray(row) ? row.join("") : String(row || "")) : [];
  if (!values.includes("verifyflow-verification=" + String(token))) {
    const error = new Error("The VerifyFlow TXT record was not found yet. Check the DNS host and value, wait for propagation, then verify again.");
    error.code = "BUSINESS_EMAIL_DOMAIN_NOT_VERIFIED";
    error.status = 409;
    throw error;
  }
  return true;
}

function buildDnsRecords(dkimRecords = []) {
  return [
    { host: "@", type: "MX", value: "mail.op-email.eu", priority: 10 },
    { host: "autodiscover", type: "CNAME", value: "mail.op-email.eu" },
    { host: "autoconfig", type: "CNAME", value: "mail.op-email.eu" },
    { host: "@", type: "TXT", value: "v=spf1 mx a -all", note: "If the domain already has an SPF record, merge the mx and a mechanisms into that record. Do not publish a second SPF record." },
    ...dkimRecords.map(record => ({
      host: String(record.host || "@"),
      type: String(record.type || "TXT").toUpperCase(),
      value: String(record.value || "")
    })).filter(record => record.value && ["TXT", "CNAME"].includes(record.type))
  ];
}

module.exports = {
  normalizeDomain,
  splitDomain,
  createVerificationChallenge,
  validateVerificationToken,
  verifyDomainDns,
  buildDnsRecords
};
