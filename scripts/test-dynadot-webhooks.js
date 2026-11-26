"use strict";

const assert = require("node:assert/strict");
const { eventOrderId, itemsOf, classifyItem, eventData } = require("../lib/dynadot-webhooks");
const webhookHandler = require("../api-handlers/webhooks/dynadot");
const { parseWebhookTimestamp } = webhookHandler;

assert.equal(eventOrderId({ data: { order_id: 123456 } }), "123456");
assert.equal(eventOrderId({ data: { orderId: "98765" } }), "98765");
assert.equal(eventOrderId({ data: { order_id: "../bad" } }), "");
assert.equal(eventOrderId({ Data: { OrderId: "123456" } }), "123456");
assert.deepEqual(eventData({ Data: { OrderId: "123456" } }), { OrderId: "123456" });
assert.equal(parseWebhookTimestamp(1700000000000).getTime(), 1700000000000);
assert.equal(parseWebhookTimestamp(1700000000).getTime(), 1700000000000);
assert.equal(parseWebhookTimestamp("2022-01-01T12:00:00Z").toISOString(), "2022-01-01T12:00:00.000Z");
assert.equal(parseWebhookTimestamp("not-a-date"), null);

const order = { product_type: "domain_registration", product_name: "example.com" };
assert.equal(classifyItem({ type: "Domain Registration", name: "example.com", status: "Registered" }, order), "completed");
assert.equal(classifyItem({ type: "Domain Registration", name: "example.com", status: "Failed" }, order), "failed");
assert.equal(classifyItem({ type: "Domain Transfer", name: "example.com", status: "Transferred" }, order), "mismatch");
assert.equal(classifyItem({ type: "Domain Registration", name: "other.com", status: "Registered" }, order), "mismatch");
assert.equal(classifyItem({ type: "Domain Registration", name: "example.com", status: "Waiting" }, order), "pending");

assert.equal(itemsOf({ order_item_list: [{ type: "Domain Registration" }] }).length, 1);
assert.equal(itemsOf({ orderItemList: [{ type: "Domain Registration" }] }).length, 1);
assert.equal(itemsOf(eventData({ Data: { OrderItemList: [{ Type: "Domain Registration" }] } })).length, 1);
assert.equal(itemsOf({ OrderItemList: [{ Type: "Domain Registration" }] }).length, 1);
assert.equal(classifyItem({ Type: "Domain Registration", Name: "example.com", Status: "Registered" }, order), "completed");
assert.equal(classifyItem({ Type: "Domain Registration", Name: "example.com", Status: "Failed" }, order), "failed");

console.log("Dynadot webhook reconciliation tests passed for lower/capitalized payloads and Unix/ISO timestamps.");
