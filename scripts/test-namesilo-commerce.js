"use strict";
const assert = require("node:assert/strict");
const { classifyTransferStatus, normalizeTransferStatus } = require("../lib/namesilo-commerce");

assert.equal(classifyTransferStatus("Transfer Completed"), "completed");
assert.equal(classifyTransferStatus(" Approved (Auto) "), "processing");
assert.equal(classifyTransferStatus("Pending at Registry"), "processing");
assert.equal(classifyTransferStatus("Pending Reply from Administrative Contact"), "processing");
assert.equal(classifyTransferStatus("Transfer Rejected"), "failed");
assert.equal(classifyTransferStatus("Incorrect Authorization Code"), "failed");
assert.equal(classifyTransferStatus(""), "unknown");
assert.equal(normalizeTransferStatus("  Pending   at Registry "), "pending at registry");
console.log("NameSilo transfer status classification tests passed.");
