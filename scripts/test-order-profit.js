"use strict";

const assert = require("node:assert/strict");
const { calculateOrderEconomics } = require("../lib/order-profit");

const otp = calculateOrderEconomics({
  metadata: { checkout: { retailPriceCents: 250, supplierPriceCents: 100, productSnapshot: { currency: "USD" } } },
  orderCurrency: "NGN",
  subtotalMinor: 375000
});
assert.deepEqual(otp, {
  supplierCostMinor: 100,
  supplierCostSource: "quoted",
  supplierCurrency: "USD",
  salePriceMinor: 250,
  grossProfitMinor: 150
}, "NGN checkout amounts must not be mixed with USD supplier costs");

const actual = calculateOrderEconomics({
  metadata: { checkout: { retailPriceCents: 500, supplierPriceCents: 200 } },
  supplierCostMinor: 175,
  supplierCurrency: "USD",
  subtotalMinor: 75000,
  orderCurrency: "NGN"
});
assert.equal(actual.supplierCostMinor, 175);
assert.equal(actual.supplierCostSource, "actual");
assert.equal(actual.grossProfitMinor, 325, "Actual supplier charge must replace the quote");

const usdFallback = calculateOrderEconomics({
  metadata: {},
  subtotalMinor: 400,
  orderCurrency: "USD",
  supplierCostMinor: 150
});
assert.equal(usdFallback.salePriceMinor, 400);
assert.equal(usdFallback.grossProfitMinor, 250);

const missingCost = calculateOrderEconomics({
  metadata: { checkout: { retailPriceCents: 250 } },
  orderCurrency: "NGN",
  subtotalMinor: 375000
});
assert.equal(missingCost.supplierCostMinor, null);
assert.equal(missingCost.grossProfitMinor, null, "Never invent profit when supplier cost is unavailable");

const nonUsdSupplier = calculateOrderEconomics({
  metadata: { checkout: { retailPriceCents: 250, supplierPriceCents: 100 } },
  supplierCurrency: "EUR",
  orderCurrency: "USD",
  subtotalMinor: 250
});
assert.equal(nonUsdSupplier.grossProfitMinor, null, "Do not subtract different currencies without a verified FX rate");

const eurConverted = calculateOrderEconomics({
  metadata: { checkout: { retailPriceCents: 250, supplierPriceCents: 100 } },
  supplierCurrency: "EUR", orderCurrency: "USD", subtotalMinor: 250, eurUsdRate: "1.10"
});
assert.equal(eurConverted.grossProfitMinor, 140, "EUR supplier cost must be converted to USD before calculating gross profit");

console.log("Admin order economics tests passed (actual vs quoted supplier cost, USD/NGN separation and unknown costs).");
