"use strict";
// Missed crypto notifications are recovered safely: only final statuses, only the
// matching reference, invoice lookups only with merchant credentials, never in preview.
const assert = require("node:assert/strict");
const path = require("node:path");
const stub = (rel, exports) => { const file = path.resolve(__dirname, "..", rel); require.cache[file] = { id: file, filename: file, loaded: true, exports }; };

const rows = {
  topups: [
    { reference: "VFWALLET_AAA", provider_payment_id: "5001", invoice_id: null },
    { reference: "VFWALLET_BBB", provider_payment_id: null, invoice_id: "777777" },
    { reference: "VFWALLET_CCC", provider_payment_id: "5003", invoice_id: null }
  ],
  orders: []
};
stub("lib/auth.js", { getPool: () => ({ query: async sql => /vf_wallet_topups/.test(sql) && /status='pending' AND created_at/.test(sql) ? { rows: rows.topups, rowCount: rows.topups.length } : /FROM vf_payments/.test(sql) ? { rows: rows.orders, rowCount: 0 } : { rows: [], rowCount: 0 } }) });
const payments = {
  "5001": { payment_id: 5001, payment_status: "finished", order_id: "VFWALLET_AAA", price_amount: 10, price_currency: "usd" },
  "5003": { payment_id: 5003, payment_status: "waiting", order_id: "VFWALLET_CCC", price_amount: 10, price_currency: "usd" },
  "9999": { payment_id: 9999, payment_status: "finished", order_id: "VFWALLET_SOMEONE_ELSE", price_amount: 10, price_currency: "usd" }
};
let listCalls = 0, credsOn = false;
stub("lib/nowpayments.js", {
  getPayment: async id => payments[id],
  listInvoicePayments: async () => { listCalls++; return [{ payment_id: 6000, payment_status: "finished", order_id: "VFWALLET_BBB", price_amount: 5, price_currency: "usd" }]; },
  listCredentialsConfigured: () => credsOn
});
const applied = [];
stub("lib/nowpayments-apply.js", { applyNowpaymentsUpdate: async (payload, opts) => { applied.push({ ...payload, source: opts.source }); return { credited: payload.payment_status === "finished" }; } });

const recheck = require("../lib/nowpayments-recheck");

(async () => {
  process.env.NOWPAYMENTS_API_KEY = "k";
  process.env.VERCEL_ENV = "preview";
  assert.equal((await recheck.recheckPendingNowpayments()).skipped, "preview");

  process.env.VERCEL_ENV = "production";
  const result = await recheck.recheckPendingNowpayments();
  assert.equal(result.credited, 1);
  assert.deepEqual(applied.map(a => a.order_id), ["VFWALLET_AAA"], "only the finished, matching payment is applied");
  assert.equal(applied[0].source, "recheck");
  assert.equal(listCalls, 0, "invoice lookups need NOWPayments login details");

  credsOn = true; applied.length = 0;
  await recheck.recheckPendingNowpayments();
  assert.ok(applied.some(a => a.order_id === "VFWALLET_BBB"), "with login details, payments with no notification at all are found");

  // A payment id from the return link that belongs to another reference is ignored.
  applied.length = 0;
  await recheck.recheckReference({ reference: "VFWALLET_ZZZ", provider_payment_id: null, invoice_id: null }, "9999");
  assert.equal(applied.length, 0);

  delete process.env.NOWPAYMENTS_API_KEY;
  assert.equal((await recheck.recheckPendingNowpayments()).skipped, "not_configured");
  console.log("NOWPayments re-check tests passed (final statuses only, matching reference only, login needed for invoice lookups, never in preview).");
})().catch(e => { console.error(e); process.exit(1); });
