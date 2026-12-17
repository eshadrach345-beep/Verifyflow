"use strict";
// 5SIM answers some refusals ("no free phones") as plain text with HTTP 200. Those orders were held as
// "SUPPLIER_RESPONSE_UNCLEAR" and never refunded. Now: try the next operator, refund when nothing was
// bought, and reconcile genuinely lost answers against the 5SIM order list.
const assert = require("node:assert/strict");
const path = require("node:path");

function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

// ---- fake database --------------------------------------------------------------------------
const writes = [];
let jobRow = null;
let unknownJobs = [];
let linkedIds = [];
const refunds = [];
const client = {
  async query(sql, params = []) {
    const q = String(sql);
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(q)) return { rows: [], rowCount: 0 };
    if (q.startsWith("SELECT j.id AS job_id")) return { rows: [jobRow], rowCount: 1 };
    if (q.startsWith("UPDATE vf_fulfilment_jobs SET status = 'submitting'")) return { rows: [{ idempotency_key: "k", attempts: 1 }], rowCount: 1 };
    writes.push({ q, params });
    return { rows: [], rowCount: 1 };
  },
  release() {}
};
mock("lib/auth.js", {
  getPool: () => ({
    connect: async () => client,
    query: async (sql, params = []) => {
      const q = String(sql);
      if (q.startsWith("SELECT j.order_id, j.last_error_code, j.updated_at")) return { rows: unknownJobs, rowCount: unknownJobs.length };
      if (q.startsWith("SELECT supplier_order_id FROM vf_fulfilment_jobs")) return { rows: linkedIds.map(id => ({ supplier_order_id: id })), rowCount: linkedIds.length };
      writes.push({ q, params });
      return { rows: [], rowCount: 1 };
    }
  })
});
const notifications = [];
mock("lib/telegram.js", { notifySupplierOrder: async (id, state) => { notifications.push(state); }, notifyWalletDeposit: async () => {}, sendAdminTelegram: async () => true });
mock("lib/wallet.js", { refundFailedOrder: async (c, id) => { refunds.push(id); return { applied: true, amountMinor: 150 }; }, postWalletTransaction: async () => {} });
mock("lib/customer-emails.js", { queueOrderEmail: () => {}, queueDepositEmail: () => {} });

Object.assign(process.env, { FIVESIM_API_KEY: "k", FIVESIM_FULFILMENT_ENABLED: "true", FIVESIM_AUTOBUY_CONFIRMED: "true", VERIFYFLOW_LIVE_ORDERS_ENABLED: "true", SQUAD_ENVIRONMENT: "LIVE" });

// ---- fake 5SIM ---------------------------------------------------------------------------------
let buyAnswers = {};
const bought = [];
const cancelled = [];
global.fetch = async url => {
  const u = String(url);
  if (u.includes("/guest/prices")) {
    return new Response(JSON.stringify({ usa: { whatsapp: {
      virtual1: { cost: 0.5, count: 10, rate: 90 }, virtual2: { cost: 0.6, count: 5, rate: 80 }, virtual3: { cost: 0.9, count: 5, rate: 70 }
    } } }));
  }
  if (u.includes("/user/profile")) return new Response(JSON.stringify({ balance: 50, frozen_balance: 0 }));
  const buy = u.match(/\/user\/buy\/activation\/usa\/([a-z0-9]+)\/whatsapp/);
  if (buy) { bought.push(buy[1]); const a = buyAnswers[buy[1]] ?? "no free phones"; return new Response(typeof a === "string" ? a : JSON.stringify(a)); }
  if (u.includes("/user/cancel/")) { cancelled.push(u); return new Response(JSON.stringify({ id: 888, status: "CANCELED" })); }
  if (u.includes("/user/buy/activation/usa/any/whatsapp")) { bought.push("any"); const a = buyAnswers.any ?? "no free phones"; return new Response(typeof a === "string" ? a : JSON.stringify(a)); }
  if (u.includes("/user/check/")) return new Response(JSON.stringify({ id: 777, phone: "+15550001", status: "PENDING", sms: [] }));
  throw new Error("unexpected fetch " + u);
};

const fivesim = require("../lib/fivesim");
const realListRecentActivations = fivesim.listRecentActivations;
const fulfilment = require("../lib/fulfilment");

(async () => {
  // 1. Plain-text refusals are definite: nothing was bought.
  assert.equal(fivesim.textRefusal("no free phones").code, "FIVESIM_NO_NUMBERS");
  assert.equal(fivesim.textRefusal("not enough user balance").code, "SUPPLIER_INSUFFICIENT_BALANCE");
  assert.equal(fivesim.textRefusal("bad operator").code, "FIVESIM_PRODUCT_UNAVAILABLE");
  assert.equal(fivesim.textRefusal("something new").noPurchase, true);

  // 2. An operator with no free phones is skipped for the next one within the approved price.
  buyAnswers = { virtual1: "no free phones", virtual2: { id: 555, phone: "+15550002", status: "PENDING", price: 0.6 } };
  const activation = await fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 70);
  assert.equal(activation.id, 555);
  assert.deepEqual(bought, ["virtual1", "virtual2"]);
  bought.length = 0;
  buyAnswers = {};
  await assert.rejects(fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 70), e => e.code === "FIVESIM_NO_NUMBERS" && e.noPurchase === true);
  assert.deepEqual(bought, ["virtual1", "virtual2"], "never buys above the approved price (virtual3 costs more)");

  // 2a. Pools that rarely deliver are never bought; "any" is skipped while that filter is on.
  assert.equal(fivesim.pickOffer([{ product: "whatsapp", operator: "virtual34", supplierPriceCents: 99, availableCount: 68, deliveryRate: 0 }], "whatsapp", "virtual34"), null, "a 0% pool is not sold");
  assert.equal(fivesim.pickOffer([
    { product: "whatsapp", operator: "cheap", supplierPriceCents: 20, availableCount: 9, deliveryRate: 2 },
    { product: "whatsapp", operator: "good", supplierPriceCents: 40, availableCount: 9, deliveryRate: 60 }
  ], "whatsapp", "cheap").operator, "good", "the cheap 2% pool is passed over for one that delivers");
  bought.length = 0; buyAnswers = { any: { id: 777, phone: "+15550004", status: "PENDING", price: 0.8 } };
  await assert.rejects(fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 70, { anyCapCents: 170 }), e => e.code === "FIVESIM_NO_NUMBERS");
  assert.equal(bought.includes("any"), false, "no blind 'any operator' purchase while the delivery filter is on");
  process.env.FIVESIM_MIN_DELIVERY_RATE = "0";
  // 2b. Like "any operator" on the 5SIM website: tried last, accepted only up to what the customer paid.
  bought.length = 0;
  buyAnswers = { any: { id: 888, phone: "+15550003", status: "PENDING", price: 0.8 } };
  const viaAny = await fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 70, { anyCapCents: 170 });
  assert.equal(viaAny.id, 888);
  assert.deepEqual(bought, ["virtual1", "virtual2", "any"]);
  bought.length = 0;
  buyAnswers = { any: { id: 888, phone: "+15550003", status: "PENDING", price: 2.5 } };
  await assert.rejects(fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 70, { anyCapCents: 170 }), e => e.code === "FIVESIM_PRICE_CHANGED");
  assert.equal(cancelled.length, 1, "a number dearer than the customer paid is cancelled at once (5SIM refunds it)");
  buyAnswers = {};

  // 3. At checkout: no numbers anywhere -> the order is refunded at once with a clear message.
  jobRow = { job_id: "j1", job_status: "pending", idempotency_key: "k", order_id: "o1", provider: "fivesim", product_type: "sms_otp",
    order_status: "paid", payment_status: "paid", payment_provider: "wallet", verified_at: new Date().toISOString(), previous_error_code: null,
    metadata: { checkout: { supplierInput: { country: "usa", operator: "virtual1", product: "whatsapp", maxPriceCents: 70 }, supplierPriceCents: 70 } } };
  writes.length = 0; refunds.length = 0;
  const result = await fulfilment.processFulfilmentForOrder("o1");
  assert.equal(result.status, "failed");
  assert.equal(result.supplierBusy, true);
  assert.match(result.customerMessage, /money is back in your VerifyFlow wallet/);
  assert.deepEqual(refunds, ["o1"], "refunded immediately");
  assert.ok(!writes.some(w => w.q.includes("status = $2") && w.params.includes("unknown")), "never held as unknown");

  // 4. A lost answer is reconciled with the 5SIM order list.
  const failedAt = new Date(Date.now() - 5 * 60 * 1000);
  const withTotal = (list, total) => Object.assign(list, { total });
  const activationsAt = t => withTotal([{ id: "777", product: "whatsapp", operator: "virtual1", status: "PENDING", createdAt: t }], 1);
  unknownJobs = [{ order_id: "o2", last_error_code: "SUPPLIER_RESPONSE_UNCLEAR", updated_at: failedAt, user_id: "u", metadata: jobRow.metadata }];
  fivesim.listRecentActivations = async () => activationsAt(failedAt.getTime() - 20 * 1000);
  writes.length = 0; refunds.length = 0;
  let summary = await fulfilment.reconcileUnknownFiveSimOrders();
  assert.equal(summary.attached, 1, "the number bought at that moment is given to the customer");
  assert.ok(writes.some(w => w.q.startsWith("UPDATE vf_fulfilment_jobs SET status = 'submitted', supplier_order_id = $2") && w.params[1] === "777"));
  assert.deepEqual(refunds, []);

  linkedIds = ["777"];  // that activation already belongs to another order
  writes.length = 0;
  summary = await fulfilment.reconcileUnknownFiveSimOrders();
  assert.equal(summary.refunded, 1, "no unclaimed matching purchase: nothing was bought, so refund");
  assert.deepEqual(refunds, ["o2"]);

  linkedIds = []; refunds.length = 0;
  fivesim.listRecentActivations = async () => withTotal(Array.from({ length: 100 }, (_, i) => ({ id: String(1000 + i), product: "telegram", operator: "x", status: "PENDING", createdAt: failedAt.getTime() + 10 * 1000 })), 500);
  summary = await fulfilment.reconcileUnknownFiveSimOrders();
  assert.equal(summary.undecided, 1, "when the list does not reach back far enough, nothing is decided");
  assert.deepEqual(refunds, []);
  fivesim.listRecentActivations = async () => withTotal([], null);
  summary = await fulfilment.reconcileUnknownFiveSimOrders();
  assert.equal(summary.undecided, 1, "an empty list without a total proves nothing");
  fivesim.listRecentActivations = async () => withTotal([], 0);
  summary = await fulfilment.reconcileUnknownFiveSimOrders();
  assert.equal(summary.refunded, 1, "5SIM history with no activations at all: nothing was bought");
  assert.deepEqual(refunds, ["o2"]);

  // 5. The 5SIM order list: {"Data":null,"Total":0} means no activations; other shapes are refused.
  global.fetch = async () => new Response(JSON.stringify({ Data: null, ProductNames: null, Statuses: null, Total: 0 }));
  const empty = await realListRecentActivations(10);
  assert.equal(empty.length, 0); assert.equal(empty.total, 0);
  global.fetch = async () => new Response(JSON.stringify({ Data: [{ id: 9, product: "WhatsApp", created_at: "2026-12-09T16:00:02Z" }], Total: 1 }));
  const one = await realListRecentActivations(10);
  assert.equal(one[0].id, "9"); assert.equal(one[0].product, "whatsapp"); assert.equal(one.total, 1);

  console.log("5SIM refusal tests passed (text refusals, next operator within price, instant refund, reconcile lost answers).");
})().catch(error => { console.error(error); process.exit(1); });
