"use strict";
// ZenithPay bank-transfer top-ups: signed webhooks only, ZenithPay is re-asked before any credit,
// the wallet is credited once, and a confirmed payment that reports less than asked is never credited.
const assert = require("node:assert/strict");
const path = require("node:path");
const { createHmac } = require("node:crypto");
const stub = (rel, exports) => { const file = path.resolve(__dirname, "..", rel); require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
stub("lib/auth.js", { getPool: () => { throw new Error("tests pass their own pool"); }, sendJson: (res, status, body) => { res.statusCode = status; res.body = body; return res; } });
stub("lib/wallet.js", { postWalletTransaction: async () => ({ applied: true }) });
stub("lib/telegram.js", { notifyWalletDeposit: async () => {} });
stub("lib/customer-emails.js", { queueDepositEmail: () => {} });

const zp = require("../lib/zenithpay");
const { nextStatus, verifyAndApplyZenithpayPayment } = require("../lib/zenithpay-payment-service");
const { paymentOptionsFor: _paymentOptionsFor } = require("../lib/payment-options");
// These checks predate direct bank transfer; it is tested in scripts/test-bank-transfer.js.
const paymentOptionsFor = (country, env = process.env) => _paymentOptionsFor(country, { VERIFYFLOW_BANK_TRANSFER_ENABLED: "false", ...env });
const { isNgnMethod } = require("../lib/wallet-funding-rules");

const TOKEN = "395|abcDEFghiJKLmnoPQRstuVWXyz0123456789";
const REF = "VFWALLET_" + "B2".repeat(12);
const ORDER = "ZPWT-0001-ABC";
const sign = (ts, body, token = TOKEN) => createHmac("sha256", token).update(ts + "." + body).digest("hex");

(async () => {
  // ---- configuration and options
  assert.equal(zp.zenithpayConfigured({}), false);
  assert.equal(zp.zenithpayConfigured({ ZENITHPAY_API_TOKEN: TOKEN }), true);
  assert.equal(zp.feeBearer({}), "merchant", "merchant pays the fee unless told otherwise");
  assert.equal(zp.feeBearer({ ZENITHPAY_FEE_BEARER: "Customer" }), "customer");
  assert.equal(zp.feeBearer({ ZENITHPAY_FEE_BEARER: "nonsense" }), "merchant");
  // Legacy provider integrations remain testable, but the customer wallet exposes only Flutterwave and Crypto.
  const off = paymentOptionsFor("NG", { ZENITHPAY_API_TOKEN: TOKEN });
  assert.equal(off.zenithpayEnabled, false, "ZenithPay is disabled for customer wallet funding");
  assert.deepEqual(off.methods, ["nowpayments"], "without Flutterwave credentials, Crypto is the only listed method");
  const ON = { ZENITHPAY_API_TOKEN: TOKEN, VERIFYFLOW_ZENITHPAY_ENABLED: "true" };
  const ng = paymentOptionsFor("NG", { ...ON, VERIFYFLOW_SQUAD_PAUSED: "true" });
  assert.equal(ng.zenithpayEnabled, false, "legacy enable flags cannot re-enable ZenithPay");
  assert.deepEqual(ng.methods, ["nowpayments"], "only approved wallet methods may be listed");
  const vpn = paymentOptionsFor("GB", ON);
  assert.equal(vpn.zenithpayEnabled, false, "legacy bank transfer stays disabled behind a VPN");
  assert.deepEqual(vpn.methods, ["nowpayments"]);
  assert.equal(paymentOptionsFor("NG", { VERIFYFLOW_ZENITHPAY_ENABLED: "true" }).zenithpayEnabled, false);
  assert.equal(paymentOptionsFor("NG", {}).zenithpayEnabled, false);
  assert.equal(isNgnMethod("zenithpay"), true, "legacy amount validation remains compatible");

  // ---- webhook signature: HMAC-SHA256(timestamp + "." + raw body, Developer token), hex, 5-minute window
  const now = 1_800_000_000;
  const body = JSON.stringify({ status: "success", order_no: ORDER, meta_data: { order_id: REF } });
  const ts = String(now);
  const env = { ZENITHPAY_API_TOKEN: TOKEN };
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body), ts, sign(ts, body), env, now), true);
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body), ts, "sha256=" + sign(ts, body), env, now), true, "optional sha256= prefix");
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body + " "), ts, sign(ts, body), env, now), false, "body changed");
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body), ts, sign(ts, body, "395|another-token-entirely"), env, now), false, "wrong key");
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body), String(now - 301), sign(String(now - 301), body), env, now), false, "too old");
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body), ts, "", env, now), false);
  assert.equal(zp.verifyZenithpaySignature(Buffer.from(body), ts, sign(ts, body), {}, now), false, "no token configured: nothing accepted");

  // ---- references in an undocumented callback body
  assert.deepEqual(zp.callbackReferences({ data: { order_no: ORDER, meta_data: { order_id: REF } } }), { references: [REF], orderNos: [ORDER] });
  assert.deepEqual(zp.callbackReferences({ orderNo: ORDER }), { references: [], orderNos: [ORDER] });

  // ---- initialize: Naira, idempotency key, trusted checkout link
  process.env.ZENITHPAY_API_TOKEN = TOKEN;
  let sent;
  global.fetch = async (url, options) => {
    sent = { url: String(url), options };
    return new Response(JSON.stringify({ status: true, message: "Payment initialized successfully.", orderNo: ORDER, checkout_link: "https://zenithpay.ng/checkout/" + ORDER, status_url: "https://zenithpay.ng/checkout/status/" + ORDER,
      data: { currency: "NGN", account_details: { bank_name: "PALMPAY", account_number: "1234567890" }, transaction_details: { order_id: "PWT-9", payment_status: "pending" } } }), { status: 200 });
  };
  const started = await zp.initiateZenithpayPayment({ email: "a@b.co", amountKobo: 1550000, reference: REF, callbackUrl: "https://www.verifyflow.live/api/payments/zenithpay-webhook", customerId: 7 });
  assert.equal(started.checkoutUrl, "https://zenithpay.ng/checkout/" + ORDER);
  assert.equal(started.orderNo, ORDER);
  assert.equal(started.accountNumber, "1234567890");
  assert.equal(sent.url, "https://zenithpay.ng/api/transaction/initialize");
  assert.equal(sent.options.headers["Idempotency-Key"], REF);
  assert.equal(sent.options.headers.Authorization, "Bearer " + TOKEN, "the full token, prefix included");
  const sentBody = JSON.parse(sent.options.body);
  assert.equal(sentBody.amount, 15500, "kobo are sent as Naira");
  assert.equal(sentBody.fee_bearer, "merchant");
  assert.equal(sentBody.meta_data.order_id, REF);
  await assert.rejects(() => zp.initiateZenithpayPayment({ email: "a@b.co", amountKobo: 1550050, reference: REF, callbackUrl: "https://x" }), /Invalid/, "whole Naira only");
  global.fetch = async () => new Response(JSON.stringify({ status: true, orderNo: ORDER, checkout_link: "https://evil.example/pay" }), { status: 200 });
  await assert.rejects(() => zp.initiateZenithpayPayment({ email: "a@b.co", amountKobo: 100000, reference: REF, callbackUrl: "https://x" }), e => e.code === "ZENITHPAY_CHECKOUT_MISSING");
  global.fetch = async () => new Response(JSON.stringify({ status: false, message: "Business not approved" }), { status: 200 });
  await assert.rejects(() => zp.initiateZenithpayPayment({ email: "a@b.co", amountKobo: 100000, reference: REF, callbackUrl: "https://x" }), e => e.code === "ZENITHPAY_API_ERROR", "HTTP 200 with status false is a failure");

  // ---- status query
  global.fetch = async (url, options) => {
    assert.equal(String(url), "https://zenithpay.ng/api/transaction/status");
    assert.deepEqual(JSON.parse(options.body), { order_no: ORDER });
    return new Response(JSON.stringify({ status: true, data: { order_no: ORDER, order_id: "PWT-9", status: "success" } }), { status: 200 });
  };
  const q = await zp.queryZenithpayStatus(ORDER);
  assert.deepEqual([q.status, q.orderNo, q.paidKobo], ["success", ORDER, null]);
  global.fetch = async () => new Response(JSON.stringify({ message: "Order not found" }), { status: 404 });
  assert.equal((await zp.queryZenithpayStatus(ORDER)).status, "unknown", "unknown orders are never paid");

  // ---- status rules
  const topup = { payment_amount_minor: 1550000, payment_currency: "NGN" };
  assert.equal(nextStatus({ status: "success", paidKobo: null }, topup), "paid");
  assert.equal(nextStatus({ status: "success", paidKobo: 1550000 }, topup), "paid");
  assert.equal(nextStatus({ status: "success", paidKobo: 1600000 }, topup), "paid", "fee added on top by the customer is fine");
  assert.equal(nextStatus({ status: "success", paidKobo: 100000 }, topup), "amount_mismatch", "underpaid: not credited");
  assert.equal(nextStatus({ status: "pending" }, topup), "pending");
  assert.equal(nextStatus({ status: "expired" }, topup), "expired");
  assert.equal(nextStatus({ status: "failed" }, topup), "failed");
  assert.equal(nextStatus({ status: "unknown" }, topup), "pending");
  assert.equal(nextStatus({ status: "success" }, { ...topup, payment_currency: "USD" }), "amount_mismatch");

  // ---- crediting once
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
    const pool = { connect: async () => client, query: async sql => /SELECT transaction_reference/.test(sql) ? { rowCount: 1, rows: [{ transaction_reference: state.row.transaction_reference }] } : { rowCount: 0, rows: [] } };
    return { state, pool };
  }
  const row = { id: 3, user_id: "u1", payment_reference: REF, transaction_reference: ORDER, payment_amount_minor: 1550000, payment_currency: "NGN", wallet_amount_minor: 1000, status: "pending", provider: "zenithpay" };
  const a = fakePool(row);
  const deps = { pool: a.pool, skipNotifications: true, query: async () => ({ status: "success", orderNo: ORDER, paidKobo: null, rawStatus: "success" }), postWalletTransaction: async () => { a.state.credits += 1; } };
  assert.equal((await verifyAndApplyZenithpayPayment(REF, deps)).status, "paid");
  assert.equal((await verifyAndApplyZenithpayPayment(REF, deps)).status, "paid");
  assert.equal(a.state.credits, 1, "repeated webhooks or refreshes never credit twice");
  const b = fakePool(row);
  await assert.rejects(() => verifyAndApplyZenithpayPayment(REF, { pool: b.pool, skipNotifications: true, query: async () => ({ status: "success", orderNo: "SOMEONE-ELSE" }) }), e => e.code === "PAYMENT_REFERENCE_MISMATCH");
  assert.equal(b.state.credits, 0);
  const c = fakePool({ ...row, status: "paid" });
  await verifyAndApplyZenithpayPayment(REF, { pool: c.pool, skipNotifications: true, query: async () => ({ status: "expired", orderNo: ORDER }), postWalletTransaction: async () => { c.state.credits += 1; } });
  assert.equal(c.state.row.status, "paid", "a confirmed payment is never downgraded by a stale answer");

  // ---- webhook handler
  process.env.VERCEL_ENV = "development";
  const handler = require("../api-handlers/payments/zenithpay-webhook");
  const call = async (headers, raw, deps) => {
    const req = { method: "POST", headers, async *[Symbol.asyncIterator]() { yield Buffer.from(raw); } };
    const res = { setHeader() {} };
    await handler(req, res, deps);
    return res;
  };
  let applied = [];
  const whPool = { query: async (sql, params) => /FROM vf_wallet_topups/.test(sql) ? ((params[0].includes(REF) || params[1].includes(ORDER)) ? { rowCount: 1, rows: [{ payment_reference: REF }] } : { rowCount: 0, rows: [] }) : { rowCount: 1, rows: [] } };
  const t = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify({ data: { order_no: ORDER, status: "success" } });
  let res = await call({ "x-zenithpay-timestamp": t, "x-zenithpay-signature": "0".repeat(64) }, raw, { pool: whPool, apply: async r => applied.push(r) });
  assert.equal(res.statusCode, 401, "a forged callback is rejected");
  assert.equal(applied.length, 0);
  res = await call({ "x-zenithpay-timestamp": t, "x-zenithpay-signature": sign(t, raw), "x-zenithpay-event": "pwt.intent.succeeded", "x-zenithpay-event-id": "evt_1" }, raw, { pool: whPool, apply: async r => applied.push(r) });
  assert.equal(res.statusCode, 200, "ZenithPay needs HTTP 200");
  assert.deepEqual(applied, [REF], "a genuine callback re-checks the order with ZenithPay");
  applied = [];
  const other = JSON.stringify({ data: { order_no: "NOT-OURS-1" } });
  res = await call({ "x-zenithpay-timestamp": t, "x-zenithpay-signature": sign(t, other) }, other, { pool: whPool, apply: async r => applied.push(r) });
  assert.equal(res.statusCode, 200);
  assert.equal(applied.length, 0, "orders that are not VerifyFlow top-ups are ignored");

  const fs = require("node:fs");
  assert.equal(require("../lib/zenithpay-schema").SQL, fs.readFileSync(path.join(__dirname, "..", "db", "migrations", "040_zenithpay_payment_provider.sql"), "utf8"), "inline schema SQL matches migration 040");
  console.log("ZenithPay tests passed (signature, options, Naira amounts, idempotency, status, single credit, webhook).");
})().catch(error => { console.error(error); process.exit(1); });
