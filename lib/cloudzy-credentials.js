"use strict";

const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");

function encryptionKey() {
  const secret = String(process.env.CLOUDZY_CREDENTIALS_ENCRYPTION_KEY || process.env.DATABASE_URL || "").trim();
  if (!secret) {
    const error = new Error("RDP credential encryption is not configured.");
    error.code = "CLOUDZY_CREDENTIAL_ENCRYPTION_NOT_CONFIGURED";
    throw error;
  }
  return createHash("sha256").update("verifyflow/cloudzy/rdp-credentials/v1\0").update(secret).digest();
}

function encryptPassword(password) {
  const value = String(password || "");
  if (!value) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64")
  };
}

function decryptPassword(record) {
  if (!record?.password_ciphertext || !record?.password_iv || !record?.password_auth_tag) return null;
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(record.password_iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.password_auth_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.password_ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}

module.exports = { encryptPassword, decryptPassword };
