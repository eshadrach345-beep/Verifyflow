"use strict";
// Flutterwave wallet top-ups: amounts come from the server, test keys never work on the live site,
// webhooks need the secret hash, and the wallet is credited once, only for the exact amount and currency.
const assert = require("node:assert/strict");
const path = require("node:path");
const stub = (rel, exports) => { const file = path.resolve(__dirname, "..", rel); require.cache[file] = { id: file, filename: file, loaded: true, exports }; };

// Keep the payment service away from real email, Telegram and database modules.
stub("lib/auth.js", { getPool: () => { throw new Error("tests pass their own pool"); }, sendJson: (res, status, body) => { res.statusCode = status; res.body = body; return res; } });
stub("lib/wallet.js", { postWalletTransaction: async () => ({ applied: true }) });
stub("lib/telegram.js", { notifyWalletDeposit: async () => {} });
stub("lib/customer-emails.js", { queueDepositEmail: () => {} });

const fw = require("../lib/flutterwave");
const { nextStatus, verifyAndApplyFlutterwavePayment } = require("../lib/flutterwave-payment-service");
const { paymentOptionsFor: _paymentOptionsFor } = require("../lib/payment-options");
// These checks predate direct bank transfer; it is tested in scripts/test-bank-transfer.js.
const paymentOptionsFor = (country, env = process.env) => _paymentOptionsFor(country, { VERIFYFLOW_BANK_TRANSFER_ENABLED: "false", ...env });

const REF = "VFWALLET_" + "A1".repeat(12);
const LIVE = { FLUTTERWAVE_SECRET_KEY: "FLWSECK-livekey123-X", FLUTTERWAVE_SECRET_HASH: "my-webhook-hash", VERCEL_ENV: "production" };
const TEST = { FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-abc123-X", FLUTTERWAVE_SECRET_HASH: "my-webhook-hash" };

(async () => {
  // ---- configuration and the test-key lock
  assert.equal(fw.flutterwaveConfigured({}), false, "not configured without keys");
  assert.equal(fw.flutterwaveConfigured({ FLUTTERWAVE_SECRET_KEY: "FLWSECK-x-X" }), false, "needs the webhook hash too");
  assert.equal(fw.flutterwaveConfigured(LIVE), true, "live key + hash on the live site");
  assert.equal(fw.flutterwaveConfigured({ ...TEST, VERCEL_ENV: "production" }), false, "test keys are refused on the live site");
  assert.equal(fw.flutterwaveConfigured({ ...TEST, VERCEL_ENV: "development" }), true, "test keys work outside production");
  assert.throws(() => fw.getFlutterwaveConfig({ ...TEST, VERCEL_ENV: "production" }), e => e.code === "FLUTTERWAVE_TEST_KEY_IN_PRODUCTION");

  // ---- payment options: the option appears only when Flutterwave is usable
  assert.deepEqual(paymentOptionsFor("NG", { VERIFYFLOW_SQUAD_PAUSED: "true" }).methods, ["nowpayments"]);
  const withFw = paymentOptionsFor("NG", { ...LIVE, VERIFYFLOW_SQUAD_PAUSED: "true" });
  assert.equal(withFw.flutterwaveEnabled, true);
  assert.deepEqual(withFw.methods, ["flutterwave", "nowpayments"], "Squad paused: Flutterwave + crypto");
  assert.deepEqual(paymentOptionsFor("NG", LIVE).methods, ["flutterwave", "nowpayments"], "wallet exposes only Flutterwave and Crypto");
  assert.equal(paymentOptionsFor("NG", { ...TEST, VERCEL_ENV: "production" }).flutterwaveEnabled, false);
  assert.equal(fw.flutterwaveOptionsFor(true), "card, banktransfer, ussd");
  assert.equal(fw.flutterwaveOptionsFor(false), "card");

  // ---- webhook secret hash
  process.env.FLUTTERWAVE_SECRET_HASH = "my-webhook-hash";
  assert.equal(fw.verifyFlutterwaveWebhook("my-webhook-hash"), true);
  assert.equal(fw.verifyFlutterwaveWebhook("wrong"), false);
  assert.equal(fw.verifyFlutterwaveWebhook(""), false);
  assert.equal(fw.verifyFlutterwaveWebhook(undefined), false);
  assert.equal(fw.verifyFlutterwaveWebhook("my-webhook-hash", {}), false, "no hash configured: nothing is accepted");

  // ---- starting a payment: the server's amount, in Naira, on a Flutterwave checkout link
  Object.assign(process.env, { FLUTTERWAVE_SECRET_KEY: "FLWSECK-livekey123-X", VERCEL_ENV: "development" });
  let sent;
  global.fetch = async (url, options) => {
    sent = { url: String(url), options };
    return new Response(JSON.stringify({ status: "success", data: { link: "https://checkout.flutterwave.com/v3/hosted/pay/abc123" } }), { status: 200 });
  };
  const started = await fw.initiateFlutterwavePayment({ email: "a@b.co", customerName: "Ada", amountMinor: 1550000, currency: "NGN", reference: REF, redirectUrl: "https://verifyflow.us.ci/payment-return.html?paymentReference=" + REF, paymentOptions: "card, banktransfer, ussd" });
  assert.equal(started.checkoutUrl, "https://checkout.flutterwave.com/v3/hosted/pay/abc123");
  assert.equal(sent.url, "https://api.flutterwave.com/v3/payments");
  const body = JSON.parse(sent.options.body);
  assert.equal(body.amount, "15500.00", "kobo are sent as Naira");
  assert.equal(body.currency, "NGN");
  assert.equal(body.payment_options, "card, banktransfer, ussd", "Nigeria payment methods are sent using Flutterwave comma-space format");
  assert.deepEqual(body.customer, { email: "a@b.co" }, "the optional customer name is not sent");
  assert.equal(body.redirect_url, "https://verifyflow.us.ci/payment-return.html?paymentReference=" + REF);
  assert.equal(body.tx_ref, REF);
  assert.equal(sent.options.headers.Authorization, "Bearer FLWSECK-livekey123-X");
  global.fetch = async () => new Response(JSON.stringify({ status: "success", data: { link: "https://evil.example/pay" } }), { status: 200 });
  await assert.rejects(() => fw.initiateFlutterwavePayment({ email: "a@b.co", amountMinor: 1000000, currency: "NGN", reference: REF, redirectUrl: "https://x" }), /untrusted/);

  // ---- verifying: unpaid references are pending, never paid
  global.fetch = async () => new Response(JSON.stringify({ status: "error", message: "No transaction was found for this id" }), { status: 400 });
  assert.equal((await fw.verifyFlutterwaveTransaction(REF)).status, "pending");
  global.fetch = async url => {
    assert.match(String(url), /\/transactions\/verify_by_reference\?tx_ref=VFWALLET_/);
    return new Response(JSON.stringify({ status: "success", data: { id: 991, tx_ref: REF, status: "successful", amount: 15500, currency: "NGN", flw_ref: "FLW-1" } }), { status: 200 });
  };
  const verified = await fw.verifyFlutterwaveTransaction(REF);
  assert.deepEqual([verified.status, verified.amountMinor, verified.currency, verified.transactionId], ["successful", 1550000, "NGN", "991"]);

  // ---- status rules
  const topup = { payment_reference: REF, payment_amount_minor: 1550000, payment_currency: "NGN" };
  assert.equal(nextStatus({ status: "successful", reference: REF, amountMinor: 1550000, currency: "NGN" }, topup), "paid");
  assert.equal(nextStatus({ status: "successful", reference: REF, amountMinor: 100, currency: "NGN" }, topup), "amount_mismatch", "a smaller payment is not credited");
  assert.equal(nextStatus({ status: "successful", reference: REF, amountMinor: 1550000, currency: "USD" }, topup), "amount_mismatch", "wrong currency is not credited");
  assert.equal(nextStatus({ status: "successful", reference: "VFWALLET_OTHER", amountMinor: 1550000, currency: "NGN" }, topup), "amount_mismatch", "another payment's reference is not credited");
  assert.equal(nextStatus({ status: "failed" }, topup), "failed");
  assert.equal(nextStatus({ status: "pending" }, topup), "pending");

  // ---- crediting: once, and only for an exact, successful payment
  function fakePool(row) {
    const state = { row: { ...row }, credits: 0 };
    const client = {
      query: async (sql, params) => {
        if (/FROM vf_wallet_topups t JOIN vf_users/.test(sql)) return { rowCount: 1, rows: [{ ...state.row }] };
        if (/^UPDATE vf_wallet_topups SET status/.test(sql)) { state.row.status = params[1]; return { rowCount: 1 }; }
        if (/FROM vf_wallet_accounts/.test(sql)) return { rows: [{ balance_minor: state.credits * Number(row.wallet_amount_minor) }] };
        return { rows: [], rowCount: 0 };
      },
      release() {}
    };
    return { state, pool: { connect: async () => client } };
  }
  const row = { id: 7, user_id: "u1", payment_reference: REF, payment_amount_minor: 1550000, payment_currency: "NGN", wallet_amount_minor: 1000, status: "pending", provider: "flutterwave" };
  const paidVerify = async () => ({ reference: REF, status: "successful", amountMinor: 1550000, currency: "NGN", transactionId: "991" });
  const a = fakePool(row);
  const deps = { pool: a.pool, verify: paidVerify, skipNotifications: true, postWalletTransaction: async () => { a.state.credits += 1; } };
  const first = await verifyAndApplyFlutterwavePayment(REF, deps);
  assert.equal(first.status, "paid");
  assert.equal(a.state.credits, 1);
  const second = await verifyAndApplyFlutterwavePayment(REF, deps);
  assert.equal(second.status, "paid");
  assert.equal(a.state.credits, 1, "a repeated webhook or page refresh never credits twice");

  const b = fakePool(row);
  await verifyAndApplyFlutterwavePayment(REF, { pool: b.pool, skipNotifications: true, verify: async () => ({ reference: REF, status: "successful", amountMinor: 100, currency: "NGN" }), postWalletTransaction: async () => { b.state.credits += 1; } });
  assert.equal(b.state.credits, 0, "an underpaid transaction is not credited");
  assert.equal(b.state.row.status, "amount_mismatch");

  // ---- webhook handler
  process.env.VERCEL_ENV = "development";
  const handler = require("../api-handlers/payments/flutterwave-webhook");
  const call = async (headers, payload, deps) => {
    const raw = Buffer.from(JSON.stringify(payload));
    const req = { method: "POST", headers, async *[Symbol.asyncIterator]() { yield raw; } };
    const res = { setHeader() {} };
    await handler(req, res, deps);
    return res;
  };
  let applied = [];
  const whPool = { query: async sql => /FROM vf_wallet_topups/.test(sql) ? { rowCount: 1, rows: [{ payment_reference: REF }] } : { rowCount: 1, rows: [] } };
  const event = { event: "charge.completed", data: { id: 991, tx_ref: REF, status: "successful", amount: 15500, currency: "NGN" } };
  let res = await call({ "verif-hash": "wrong" }, event, { pool: whPool, apply: async r => applied.push(r) });
  assert.equal(res.statusCode, 401, "a forged webhook is rejected");
  assert.equal(applied.length, 0);
  res = await call({ "verif-hash": "my-webhook-hash" }, event, { pool: whPool, apply: async r => applied.push(r) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(applied, [REF], "a genuine webhook re-checks the payment with Flutterwave");
  applied = [];
  res = await call({ "verif-hash": "my-webhook-hash" }, { event: "charge.completed", data: { tx_ref: "SOMEONE_ELSES_REF" } }, { pool: whPool, apply: async r => applied.push(r) });
  assert.equal(res.statusCode, 200);
  assert.equal(applied.length, 0, "references that are not VerifyFlow wallet top-ups are ignored");

  // The inline schema SQL must match the migration file exactly
  const fs = require("node:fs");
  assert.equal(require("../lib/flutterwave-schema").SQL, fs.readFileSync(path.join(__dirname, "..", "db", "migrations", "039_flutterwave_payment_provider.sql"), "utf8"), "inline schema SQL matches migration 039");

  console.log("Flutterwave tests passed (test-key lock, options, amounts, webhook hash, single credit, exact amount).");
})().catch(error => { console.error(error); process.exit(1); });
