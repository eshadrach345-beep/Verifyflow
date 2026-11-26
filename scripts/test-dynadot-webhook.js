"use strict";
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { verifySignature } = require("../api-handlers/webhooks/dynadot");

const key = "test-webhook-key";
const secret = "test-webhook-secret";
const pathAndQuery = "/api/webhooks/dynadot";
const rawBody = Buffer.from(JSON.stringify({
  event: "domain_status_changed",
  event_id: 12345,
  timestamp: 1700000000000,
  data: { domain: "example.test", status: "active" }
}));

function signatureFor(requestId, body = rawBody) {
  const message = [key, pathAndQuery, requestId || "", body.toString("utf8")].join("\n");
  return createHmac("sha256", secret).update(message, "utf8").digest("base64");
}

assert.equal(verifySignature({
  key, secret, pathAndQuery, requestId: "", rawBody, signature: signatureFor("")
}), true, "accepts a valid signature when X-Request-ID is absent");

const requestId = "550e8400-e29b-41d4-a716-446655440000";
assert.equal(verifySignature({
  key, secret, pathAndQuery, requestId, rawBody, signature: signatureFor(requestId)
}), true, "accepts a valid signature when X-Request-ID is present");

assert.equal(verifySignature({
  key, secret, pathAndQuery, requestId: "", rawBody, signature: "invalid"
}), false, "rejects an invalid signature");

assert.equal(verifySignature({
  key, secret, pathAndQuery, requestId: "", rawBody: Buffer.from(rawBody.toString() + " "),
  signature: signatureFor("")
}), false, "rejects a body that differs from the signed raw body");

console.log("Dynadot webhook signature tests passed.");
