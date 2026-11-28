"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");

const telegram = fs.readFileSync("lib/telegram.js", "utf8");
const squad = fs.readFileSync("lib/squad-payment-service.js", "utf8");
const crypto = fs.readFileSync("api-handlers/payments/nowpayments-webhook.js", "utf8");
const fulfilment = fs.readFileSync("lib/fulfilment.js", "utf8");
const proxycheap = fs.readFileSync("lib/proxycheap.js", "utf8");
const account = fs.readFileSync("account.html", "utf8");

assert.match(telegram, /TELEGRAM_BOT_TOKEN/);
assert.match(telegram, /TELEGRAM_ADMIN_CHAT_ID/);
assert.match(telegram, /notifyWalletDeposit/);
assert.match(telegram, /notifySupplierOrder/);
assert.match(telegram, /SUPPLIER ORDER FAILED/);
assert.match(telegram, /SUPPLIER RESULT UNKNOWN/);
assert.match(telegram, /held for reconciliation/);
assert.match(fulfilment, /notifySupplierOrder\(orderId, uncertain \? "unknown" : "failed"/);
assert.match(telegram, /readLiveSupplierBalance/);
assert.match(telegram, /fivesim.getProfile/);
assert.match(telegram, /add funds to .* then retry this pending order/);
assert.match(telegram, /Live supplier balance at alert time/);
assert.match(telegram, /Not available — a verified Cloudzy account-balance endpoint is not configured/);
assert.match(squad, /notifyWalletDeposit\(topup, "Squad"\)/);
assert.match(crypto, /notifyWalletDeposit\(topup, "Crypto \(NOWPayments\)"\)/);
assert.match(fulfilment, /notifySupplierOrder\(orderId, "funding_required"/);
assert.match(fulfilment, /notifySupplierOrder\(orderId, state === "completed" \? "completed" : "processing"\)/);
assert.match(fulfilment, /supplier_funding_required/);
assert.match(fulfilment, /sms_otp/);
assert.match(proxycheap, /error\.providerMessage = providerMessage/);
assert.match(fs.readFileSync("lib/fivesim.js", "utf8"), /FIVESIM_API_KEY/);
assert.match(fs.readFileSync("lib/voidmob.js", "utf8"), /VOIDMOB_API_KEY/);
assert.match(account, /eventType==="supplier_funding_required"/);
assert.match(account, /Your payment is confirmed\. Your order is awaiting processing\./);
assert.match(squad, /if\(fulfilOrderId\)/, "Squad-paid orders must enter the supplier fulfilment worker for all supported suppliers");

console.log("VerifyFlow Telegram notification wiring tests passed.");
