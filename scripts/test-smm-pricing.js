"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { calculateSmmRetailRateMinorPer1000, calculateSmmOrderPrice } = require("../lib/smm-pricing");

const lowCost = calculateSmmOrderPrice({
  supplierRate: 0.40, supplierCurrency: "USD", quantity: 2000, usdNgnRate: 1400
});
assert.deepEqual(lowCost, {
  supplierPriceCents: 80,
  salePriceCents: 280,
  retailRateMinorPer1000: 140
}, "A $0.80 supplier cost for 2,000 units must produce $2.00 profit and a $2.80 retail price");

const exactThreshold = calculateSmmOrderPrice({
  supplierRate: 0.50, supplierCurrency: "USD", quantity: 2000, usdNgnRate: 1400
});
assert.equal(exactThreshold.supplierPriceCents, 100);
assert.equal(exactThreshold.salePriceCents, 180, "Exactly $1.00 for 2,000 units does not qualify for the below-$1 rule");

const nairaLowCost = calculateSmmRetailRateMinorPer1000({
  supplierRate: 560, supplierCurrency: "NGN", usdNgnRate: 1400
});
assert.equal(nairaLowCost, 140, "NGN supplier rates must be converted to USD before applying the threshold");
assert.equal(calculateSmmRetailRateMinorPer1000({ supplierRate: 1, supplierCurrency: "EUR", usdNgnRate: 1400 }), null);

const orderSource = fs.readFileSync("api-handlers/orders/create.js", "utf8");
const quoteSource = fs.readFileSync("api-handlers/cloudzy/quote.js", "utf8");
assert.match(orderSource, /supplierPriceCents \* 1\.80/);
assert.match(quoteSource, /supplierPriceCents \* 1\.80/);
assert.match(orderSource, /calculateSmmOrderPrice/);
for (const file of [
  "api-handlers/orders/create.js",
  "api-handlers/wallet/deposit.js",
  "api-handlers/payments/verify.js",
  "api-handlers/payments/squad-webhook.js",
  "api-handlers/payments/nowpayments-webhook.js"
]) assert.match(fs.readFileSync(file, "utf8"), /VERCEL_ENV\s*===\s*"preview"/, file + " must block live payment mutations in Preview");

console.log("VerifyFlow pricing and Preview payment-isolation tests passed.");
