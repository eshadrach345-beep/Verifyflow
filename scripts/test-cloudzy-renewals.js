"use strict";

const assert = require("node:assert/strict");
const { renewalReference } = require("../lib/cloudzy-renewals");

assert.equal(
  renewalReference("order-123", "2026-12-22T00:00:00.000Z"),
  "order-123:2026-12-22T00:00:00.000Z"
);
assert.equal(
  renewalReference("order-123", new Date("2026-12-22T00:00:00.000Z")),
  "order-123:2026-12-22T00:00:00.000Z"
);
console.log("Cloudzy renewal idempotency tests passed.");
