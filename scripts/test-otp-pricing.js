"use strict";
const assert = require("node:assert/strict");
const { otpRetailPriceCents: cataloguePrice } = require("../lib/fivesim-otp-pricing");
const { otpRetailPriceCents: checkoutPrice } = require("../lib/otp-pricing");

for (const cost of [1, 10, 50, 99, 100, 101, 125, 250, 1000, 10000]) {
  assert.equal(cataloguePrice(cost), checkoutPrice(cost), "catalogue and checkout must match at " + cost + " cents");
}
assert.equal(cataloguePrice(1), 101);
assert.equal(cataloguePrice(50), 150);
assert.equal(cataloguePrice(99), 199);
assert.equal(cataloguePrice(100), 200);
assert.equal(cataloguePrice(101), 202);
assert.equal(cataloguePrice(125), 250);
assert.equal(cataloguePrice(250), 500);
assert.equal(cataloguePrice(1000), 2000);
for (const invalid of [0, -1, 1.5, NaN, Infinity]) {
  assert.throws(() => cataloguePrice(invalid), error => error.code === "OTP_PRICE_INVALID");
  assert.throws(() => checkoutPrice(invalid), error => error.code === "OTP_PRICE_INVALID");
}
console.log("OTP pricing tests passed: catalogue and checkout use identical USD prices.");
