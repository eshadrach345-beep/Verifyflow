"use strict";

const assert = require("node:assert/strict");
const { eventOrderId, itemsOf, classifyItem } = require("../lib/dynadot-webhooks");

assert.equal(eventOrderId({ data: { order_id: 123456 } }), "123456");
assert.equal(eventOrderId({ data: { orderId: "98765" } }), "98765");
assert.equal(eventOrderId({ data: { order_id: "../bad" } }), "");

const order = { product_type: "domain_registration", product_name: "example.com" };
assert.equal(classifyItem({ type: "Domain Registration", name: "example.com", status: "Registered" }, order), "completed");
assert.equal(classifyItem({ type: "Domain Registration", name: "example.com", status: "Failed" }, order), "failed");
assert.equal(classifyItem({ type: "Domain Transfer", name: "example.com", status: "Transferred" }, order), "mismatch");
assert.equal(classifyItem({ type: "Domain Registration", name: "other.com", status: "Registered" }, order), "mismatch");
assert.equal(classifyItem({ type: "Domain Registration", name: "example.com", status: "Waiting" }, order), "pending");

assert.equal(itemsOf({ order_item_list: [{ type: "Domain Registration" }] }).length, 1);
assert.equal(itemsOf({ orderItemList: [{ type: "Domain Registration" }] }).length, 1);
console.log("Dynadot webhook reconciliation classifier tests passed.");
