"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {calculateSmmRetailRateMinorPer1000,calculateSmmOrderPrice,minimumProfitUsdCentsPer1000}=require("../lib/smm-pricing");
const {otpRetailPriceCents}=require("../lib/otp-pricing");
assert.equal(minimumProfitUsdCentsPer1000(1400),72);
assert.equal(minimumProfitUsdCentsPer1000(undefined),null);
assert.equal(otpRetailPriceCents(50,{VERIFYFLOW_USD_NGN_RATE:"1400"}),125);
assert.equal(otpRetailPriceCents(10,{VERIFYFLOW_USD_NGN_RATE:"1400"}),82);
const oneThousand=calculateSmmOrderPrice({supplierRate:0.40,supplierCurrency:"USD",quantity:1000,usdNgnRate:1400});
assert.deepEqual(oneThousand,{supplierPriceCents:40,salePriceCents:112,retailRateMinorPer1000:112},"Every 1,000 SMM units must earn at least ₦1,000 profit");
const twoThousand=calculateSmmOrderPrice({supplierRate:0.40,supplierCurrency:"USD",quantity:2000,usdNgnRate:1400});
assert.deepEqual(twoThousand,{supplierPriceCents:80,salePriceCents:224,retailRateMinorPer1000:112},"The NGN floor scales with ordered quantity");
const highCost=calculateSmmOrderPrice({supplierRate:2,supplierCurrency:"USD",quantity:1000,usdNgnRate:1400});
assert.deepEqual(highCost,{supplierPriceCents:200,salePriceCents:360,retailRateMinorPer1000:360},"Higher-cost services retain 80% profit-on-cost");
assert.equal(calculateSmmRetailRateMinorPer1000({supplierRate:560,supplierCurrency:"NGN",usdNgnRate:1400}),112);
assert.equal(calculateSmmRetailRateMinorPer1000({supplierRate:1,supplierCurrency:"EUR",usdNgnRate:1400}),null);
const orderSource=fs.readFileSync("api-handlers/orders/create.js","utf8");
const adminSmmSource=fs.readFileSync("api-handlers/admin/smm-products.js","utf8");
assert.ok(!adminSmmSource.includes("|| 1400") && adminSmmSource.includes("usdNgnRate: process.env.VERIFYFLOW_USD_NGN_RATE"),
 "SMM admin catalogue and publishing must use the configured USD/NGN rate without a stale fallback");
assert.match(orderSource,/calculateSmmOrderPrice/);
for(const file of ["api-handlers/orders/create.js","api-handlers/wallet/deposit.js","api-handlers/payments/verify.js","api-handlers/payments/squad-webhook.js","api-handlers/payments/nowpayments-webhook.js"])
 assert.match(fs.readFileSync(file,"utf8"),/VERCEL_ENV\s*===\s*"preview"/,file+" must block live payment mutations in Preview");
console.log("VerifyFlow supplier-neutral pricing rules passed (strict USD/NGN rate, ₦1,000 minimum-profit floors and 80%/150% profit rules).");
