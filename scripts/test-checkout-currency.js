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
// Squad payments are charged in Naira; the wallet is credited in USD.
// Visitors outside Nigeria (by IP) may pay by card only.
assert.match(depositSource, /const squadOptions=paymentOptionsFor\(visitorCountry\(req\)\);/);
assert.match(depositSource, /channels:squadOptions\.squadChannels/);
const { visitorCountry, paymentOptionsFor: _paymentOptionsFor } = require("../lib/payment-options");
// These checks predate direct bank transfer; it is tested in scripts/test-bank-transfer.js.
const paymentOptionsFor = (country, env = process.env) => _paymentOptionsFor(country, { VERIFYFLOW_BANK_TRANSFER_ENABLED: "false", ...env });
assert.equal(visitorCountry({ headers: { "x-vercel-ip-country": "ng" } }), "NG");
assert.equal(visitorCountry({ headers: {} }), null);
assert.deepEqual(paymentOptionsFor("NG").squadChannels, ["card", "bank", "ussd", "transfer"], "Nigeria gets every Squad channel");
assert.deepEqual(paymentOptionsFor("GB").squadChannels, ["card"], "outside Nigeria: card only");
assert.deepEqual(paymentOptionsFor("US").methods, ["nowpayments"], "Squad card is no longer offered");
assert.equal(paymentOptionsFor(null).nigeria, true, "undetected country keeps every method");
assert.deepEqual(paymentOptionsFor("NG", {}).methods, ["nowpayments"], "Squad is retired: no Squad methods");
assert.equal(paymentOptionsFor("NG", {}).squadPaused, true);
assert.match(depositSource, /if\(paymentMethod==="squad"&&squadOptions\.squadPaused\)/, "paused Squad is refused on the server too");
const squadSource = fs.readFileSync(path.join(__dirname, "../lib/squad.js"), "utf8");
assert.match(squadSource, /payment_channels: Array\.isArray\(channels\)/);
assert.match(depositSource, /checkout=nairaCheckout\(fx\.rate\)/, "Naira payments use the shared Naira checkout (₦1,000 minimum)");
assert.match(depositSource, /const kobo=usdCentsToNgnKobo\(walletAmountMinor,rate\)/, "dollar amounts are converted at today's rate");

(async () => {
  const fx = require("../lib/fx");
  assert.deepEqual(await fx.getUsdNgnRate({ VERIFYFLOW_USD_NGN_RATE: "1480" }), { rate: 1480, source: "fixed", marketRate: null, marginPercent: 0 });
  assert.equal(fx.usdCentsToNgnKobo(1000, 1480), 1480000, "$10.00 at 1480 is 14,800 naira");
  assert.equal(fx.usdCentsToNgnKobo(1001, 1480), 1481500, "partial naira round up to a whole naira");
  await assert.rejects(fx.getUsdNgnRate({ VERIFYFLOW_USD_NGN_RATE: "14" }), { code: "FX_RATE_UNAVAILABLE" });
  const market = await fx.getUsdNgnRate({ VERIFYFLOW_NGN_RATE_MARGIN_PERCENT: "3" }, async () => 1500);
  assert.equal(market.rate, 1545, "live rate plus margin when no fixed rate is set");
  console.log("Squad wallet deposit currency tests passed (Naira at the configured rate, card and crypto only outside Nigeria, wallet credited in USD).");
})().catch(error => { console.error(error); process.exit(1); });

// Only Flutterwave, direct bank transfer and crypto take new wallet deposits.
assert.match(depositSource, /\["nowpayments","flutterwave","banktransfer"\]\.includes\(paymentMethod\)/, "Squad and ZenithPay deposits are refused");
const accountPage = fs.readFileSync(path.join(__dirname, "../account.html"), "utf8");
assert.ok(!/value="squad"|value="zenithpay"/.test(accountPage), "the wallet page offers no Squad or ZenithPay option");
assert.ok(/value="banktransfer"/.test(accountPage) && /value="flutterwave"/.test(accountPage) && /value="nowpayments"/.test(accountPage));
console.log("Wallet methods: Flutterwave, bank transfer and crypto only.");
