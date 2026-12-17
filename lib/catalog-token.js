"use strict";

const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");

const VERSION = "vf1";
const ALLOWED_PROVIDERS = new Set(["cloudzy", "proxycheap", "fivesim", "voidmob", "herosms"]);
const ALLOWED_TYPES = new Set(["sms_otp", "long_term_number", "mobile_proxy", "dedicated_number", "rdp_server"]);

function tokenKeys() {
  const secrets = [
    process.env.VERIFYFLOW_CATALOG_TOKEN_SECRET,
    process.env.SUPABASE_JWT_SECRET,
    process.env.SUPABASE_DATABASE_URL,
    process.env.SUPABASE_POSTGRES_URL_NON_POOLING,
    process.env.SUPABASE_POSTGRES_URL,
    process.env.DATABASE_URL
  ].map(value => String(value || "").trim()).filter(Boolean);
  const unique = [...new Set(secrets)];
  if (!unique.length) {
    const error = new Error("Catalogue token signing is not configured.");
    error.code = "CATALOG_TOKEN_SECRET_MISSING";
    throw error;
  }
  return unique.map(secret => createHash("sha256")
    .update("verifyflow/catalog-token/v1\0")
    .update(secret)
    .digest());
}

function validateSelection(selection) {
  if (!selection || typeof selection !== "object" ||
      selection.v !== 1 ||
      !ALLOWED_PROVIDERS.has(String(selection.provider || "")) ||
      !ALLOWED_TYPES.has(String(selection.productType || "")) ||
      typeof selection.productId !== "string" ||
      !selection.productId.trim() ||
      selection.productId.length > 160 ||
      (selection.provider !== "proxycheap" && !/^[a-z]{2}$/.test(String(selection.country || ""))) ||
      (selection.provider === "proxycheap" && selection.country !== undefined && !/^[a-z]{2}$/.test(String(selection.country || ""))) ||
      (selection.countryId !== undefined && (!Number.isSafeInteger(Number(selection.countryId)) || Number(selection.countryId) < 0)) ||
      (selection.countryCode !== undefined && (typeof selection.countryCode !== "string" || !/^[A-Z]{2}_[A-Za-z0-9_-]{1,16}$/.test(selection.countryCode))) ||
      (selection.productName !== undefined && (typeof selection.productName !== "string" || selection.productName.length > 180)) ||
      (selection.providerCountry !== undefined && (typeof selection.providerCountry !== "string" || !/^[a-z0-9-]{2,80}$/.test(selection.providerCountry))) ||
      (selection.operator !== undefined && (typeof selection.operator !== "string" || !/^[a-z0-9._-]{1,120}$/.test(selection.operator))) ||
      (selection.planId !== undefined && (typeof selection.planId !== "string" || !/^[A-Za-z0-9._-]{1,120}$/.test(selection.planId)))) {
    const error = new Error("Refresh the catalogue and choose a valid product.");
    error.code = "INVALID_CATALOG_SELECTION";
    error.status = 400;
    throw error;
  }
  return {
    provider: selection.provider,
    productType: selection.productType,
    productId: selection.productId,
    ...(selection.country ? { country: selection.country } : {}),
    ...(selection.countryId !== undefined ? { countryId: Number(selection.countryId) } : {}),
    ...(selection.countryCode !== undefined ? { countryCode: selection.countryCode } : {}),
    ...(selection.productName !== undefined ? { productName: selection.productName } : {}),
    ...(selection.providerCountry !== undefined ? { providerCountry: selection.providerCountry } : {}),
    ...(selection.operator !== undefined ? { operator: selection.operator } : {}),
    ...(selection.planId !== undefined ? { planId: selection.planId } : {})
  };
}

function sealCatalogProductToken(input) {
  const selection = validateSelection({ ...input, v: 1 });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKeys()[0], iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify({ v: 1, ...selection }), "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url")
  ].join(".");
}

function openCatalogProductToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    const error = new Error("Refresh the catalogue and choose a valid product.");
    error.code = "INVALID_CATALOG_SELECTION";
    error.status = 400;
    throw error;
  }
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length || ciphertext.length > 2048) {
      throw new Error("Invalid token shape");
    }
    for (const key of tokenKeys()) {
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAuthTag(tag);
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
        return validateSelection(JSON.parse(plaintext));
      } catch {}
    }
    throw new Error("Catalogue token authentication failed.");
  } catch {
    const error = new Error("This product selection is no longer valid. Refresh the catalogue and try again.");
    error.code = "INVALID_CATALOG_SELECTION";
    error.status = 400;
    throw error;
  }
}

module.exports = { sealCatalogProductToken, openCatalogProductToken };
