"use strict";

const assert = require("node:assert/strict");
const {
  retailPriceCents, rentalRows, dedicatedRows, proxyRows
} = require("../lib/voidmob");

const token = payload => "sealed:" + payload.productType + ":" + payload.productId;

assert.equal(retailPriceCents(1000), 1800);
assert.equal(retailPriceCents(0), null);
assert.equal(retailPriceCents(-1), null);

const rentals = rentalRows([{
  id: "svc_telegram", name: "Telegram", available: true,
  ltr_3d_price_cents: 1000, ltr_7d_price_cents: 1800,
  ltr_14d_price_cents: 0, ltr_30d_price_cents: 5000
}], token, "ng");
assert.equal(rentals.length, 1);
assert.equal(rentals[0].country, "ng");
assert.equal(rentals[0].id, "sealed:long_term_number:svc_telegram");
assert.deepEqual(rentals[0].durations.map(x => x.days), [3, 7, 30]);
assert.deepEqual(rentals[0].durations.map(x => x.priceCents), [1800, 3240, 9000]);
assert.equal(rentals[0].orderingEnabled, false);

const dedicated = dedicatedRows([{
  country: "de", name: "Germany", quoted_price_cents: 3499, in_stock: true
}], token);
assert.equal(dedicated.length, 1);
assert.equal(dedicated[0].country, "de");
assert.equal(dedicated[0].priceCents, 6299);
assert.equal(dedicated[0].inStock, true);
assert.equal(dedicated[0].orderingEnabled, false);

const proxies = proxyRows([
  { id: "proxy_shared", name: "Shared DE 5GB", type: "shared", country: "de",
    data_gb: 5, duration_days: 30, period: "monthly", quoted_price_cents: 2000, available: true },
  { id: "proxy_dedicated", name: "Dedicated mobile", type: "dedicated_standard",
    country: "us", data_gb: null, duration_days: 7, period: "weekly",
    quoted_price_cents: 5000, available: false },
  { id: "bad_plan", type: "other", quoted_price_cents: 100 }
], token);
assert.equal(proxies.length, 2);
assert.equal(proxies[0].priceCents, 3600);
assert.equal(proxies[0].pricePerGbCents, 720);
assert.equal(proxies[1].priceCents, 9000);
assert.equal(proxies[1].orderingEnabled, false);

console.log("VoidMob rental, dedicated number and mobile proxy catalogue tests passed.");
