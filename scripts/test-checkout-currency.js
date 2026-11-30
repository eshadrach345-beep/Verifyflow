"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { getCheckoutAmount } = require("../lib/checkout-currency");

const countryCases = [
  "Nigeria", "United States", "United Kingdom", "Ghana",
  "Kenya", "South Africa", "India", "Canada", "Australia"
];
for (const country of countryCases) {
  for (const env of [
    {},
    { SQUAD_INTERNATIONAL_ENABLED: "false", VERIFYFLOW_USD_NGN_RATE: "1400" },
    { SQUAD_INTERNATIONAL_ENABLED: "true", VERIFYFLOW_USD_NGN_RATE: "2500" }
  ]) {
    assert.deepEqual(
      getCheckoutAmount(1234, country, env),
      { currency: "USD", amountMinor: 1234, usdAmountMinor: 1234, usdNgnRate: null },
      country + " must be charged in USD without exchange conversion"
    );
  }
}

assert.throws(
  () => getCheckoutAmount(100, "", {}),
  error => error.code === "CHECKOUT_BILLING_COUNTRY_REQUIRED"
);
assert.throws(
  () => getCheckoutAmount(0, "Nigeria", {}),
  error => error.code === "CHECKOUT_AMOUNT_INVALID"
);

const depositSource = fs.readFileSync(
  path.join(__dirname, "../api-handlers/wallet/deposit.js"), "utf8"
);
assert.ok(depositSource.includes("currency:checkout.currency"));
assert.ok(!depositSource.includes("Squad wallet deposits currently require NGN"));
// Squad payments from Nigeria are charged in Naira; the wallet is credited in USD.
assert.match(depositSource, /if\(countryCode==="NG"\)\{/);
assert.match(depositSource, /checkout=\{currency:"NGN",amountMinor:usdCentsToNgnKobo\(walletAmountMinor,fx\.rate\)/);

(async () => {
  const fx = require("../lib/fx");
  assert.deepEqual(await fx.getUsdNgnRate({ VERIFYFLOW_USD_NGN_RATE: "1480" }), { rate: 1480, source: "fixed", marketRate: null, marginPercent: 0 });
  assert.equal(fx.usdCentsToNgnKobo(1000, 1480), 1480000, "$10.00 at 1480 is 14,800 naira");
  assert.equal(fx.usdCentsToNgnKobo(1001, 1480), 1481500, "partial naira round up to a whole naira");
  await assert.rejects(fx.getUsdNgnRate({ VERIFYFLOW_USD_NGN_RATE: "14" }), { code: "FX_RATE_UNAVAILABLE" });
  const market = await fx.getUsdNgnRate({ VERIFYFLOW_NGN_RATE_MARGIN_PERCENT: "3" }, async () => 1500);
  assert.equal(market.rate, 1545, "live rate plus margin when no fixed rate is set");
  console.log("Squad wallet deposit currency tests passed (Naira for Nigeria at the configured rate, USD elsewhere, wallet credited in USD).");
})().catch(error => { console.error(error); process.exit(1); });
