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
assert.ok(depositSource.includes("currency: checkout.currency"));
assert.ok(!depositSource.includes("Squad wallet deposits currently require NGN"));
const { visitorCountry, paymentOptionsFor } = require("../lib/payment-options");
assert.equal(visitorCountry({ headers: { "x-vercel-ip-country": "ng" } }), "NG");
assert.equal(visitorCountry({ headers: {} }), null);
const noKeys = paymentOptionsFor("NG", {});
assert.deepEqual(noKeys.methods, ["nowpayments"], "without Flutterwave credentials Crypto is the only available option");
assert.equal(noKeys.squadPaused, true);
assert.equal(noKeys.zenithpayEnabled, false);
assert.equal(noKeys.bankTransferEnabled, false);
const liveFlutterwave = {
  FLUTTERWAVE_SECRET_KEY: "FLWSECK-livekey123-X",
  FLUTTERWAVE_SECRET_HASH: "test-webhook-hash",
  VERCEL_ENV: "production"
};
assert.deepEqual(paymentOptionsFor("NG", liveFlutterwave).methods, ["flutterwave", "nowpayments"]);
assert.deepEqual(paymentOptionsFor("GB", liveFlutterwave).methods, ["flutterwave", "nowpayments"]);
assert.equal(paymentOptionsFor(null, {}).nigeria, true, "undetected country defaults to Nigerian Flutterwave checkout");
assert.match(depositSource, /!\["nowpayments", "flutterwave"\]\.includes\(paymentMethod\)/, "the server accepts only Flutterwave and Crypto");
assert.match(depositSource, /paymentMethod === "flutterwave" && nigeria/);
assert.match(depositSource, /checkout = nairaCheckout\(fx\.rate\)/, "Nigerian Flutterwave payments use the ₦1,000 minimum");
assert.match(depositSource, /const amountKobo = usdCentsToNgnKobo\(walletAmountMinor, rate\)/, "USD amounts are converted at today's rate for Nigerian Flutterwave");
assert.match(depositSource, /initiateFlutterwavePayment/);
assert.match(depositSource, /createInvoice/);

(async () => {
  const fx = require("../lib/fx");
  assert.deepEqual(await fx.getUsdNgnRate({ VERIFYFLOW_USD_NGN_RATE: "1480" }), { rate: 1480, source: "fixed", marketRate: null, marginPercent: 0 });
  assert.equal(fx.usdCentsToNgnKobo(1000, 1480), 1480000, "$10.00 at 1480 is 14,800 naira");
  assert.equal(fx.usdCentsToNgnKobo(1001, 1480), 1481500, "partial naira round up to a whole naira");
  await assert.rejects(fx.getUsdNgnRate({ VERIFYFLOW_USD_NGN_RATE: "14" }), { code: "FX_RATE_UNAVAILABLE" });
  const market = await fx.getUsdNgnRate({ VERIFYFLOW_NGN_RATE_MARGIN_PERCENT: "3" }, async () => 1500);
  assert.equal(market.rate, 1545, "live rate plus margin when no fixed rate is set");
  console.log("Wallet deposit currency tests passed (Flutterwave in NGN for Nigeria, USD outside Nigeria, Crypto in USD).");
})().catch(error => { console.error(error); process.exit(1); });
