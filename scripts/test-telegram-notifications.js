"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");

const telegram = fs.readFileSync("lib/telegram.js", "utf8");
const squad = fs.readFileSync("lib/squad-payment-service.js", "utf8");
const crypto = fs.readFileSync("api-handlers/payments/nowpayments-webhook.js", "utf8");
const fulfilment = fs.readFileSync("lib/fulfilment.js", "utf8");
const proxycheap = fs.readFileSync("lib/proxycheap.js", "utf8");
const account = fs.readFileSync("account.html", "utf8");
const catalogue = fs.readFileSync("api-handlers/catalog.js", "utf8");
const routes = fs.readFileSync("api/index.js", "utf8");

assert.match(telegram, /TELEGRAM_BOT_TOKEN/);
assert.match(telegram, /TELEGRAM_ADMIN_CHAT_ID/);
assert.match(telegram, /notifyWalletDeposit/);
assert.match(telegram, /notifySupplierOrder/);
assert.match(telegram, /readLiveSupplierBalance/);
assert.match(telegram, /Live supplier balance at alert time/);
for (const provider of ["dynadot", "openprovider", "justanotherpanel", "proxycheap"]) {
  assert.ok(telegram.includes(provider + ":"), "Telegram admin alerts must recognise approved supplier " + provider);
}
assert.ok(!telegram.includes("Cloudzy") && !telegram.includes("Bitcall"), "Telegram alerts must not present retired integrations as active suppliers");
assert.match(squad, /notifyWalletDeposit\(topup, "Squad"\)/);
assert.ok(crypto.includes('notifyWalletDeposit(topup, "Crypto (NOWPayments)")'), "NOWPayments wallet deposits must notify the Telegram admin bot");
assert.match(fulfilment, /notifySupplierOrder\(orderId, "funding_required"/);
assert.match(fulfilment, /notifySupplierOrder\(orderId, state === "completed" \? "completed" : "processing"\)/);
assert.match(fulfilment, /supplier_funding_required/);
assert.match(proxycheap, /error\.providerMessage = providerMessage/);
assert.ok(catalogue.includes("SMS verification, including Telegram, WhatsApp and Facebook codes"));
assert.ok(catalogue.includes("Not yet supported by the four approved supplier integrations"));
assert.ok(!catalogue.includes("fivesim") && !catalogue.includes("voidmob"));
assert.ok(!routes.includes('"cloudzy/catalog"') && !routes.includes('"admin/webcall-config"'));
assert.match(account, /eventType==="supplier_funding_required"/);
assert.match(account, /Your payment is confirmed\. Your order is awaiting processing\./);
assert.match(squad, /if\(fulfilOrderId\)/, "Verified payments should still enqueue eligible orders for fulfilment");

console.log("Telegram admin notification and four-supplier policy tests passed (Telegram bot preserved; Telegram SMS unsupported without an approved provider; JAP/ProxyCheap alerts remain).");
