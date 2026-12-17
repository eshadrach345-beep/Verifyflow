"use strict";
// Stuck supplier orders are re-checked in the background and only via the safe refresh path.
const assert = require("node:assert/strict");
const path = require("node:path");
const authPath = require.resolve(path.join(__dirname, "../lib/auth"));
const fulfilmentPath = require.resolve(path.join(__dirname, "../lib/fulfilment"));
let sql = "", params = [];
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: {
  getPool: () => ({ query: async (text, values) => { sql = text; params = values; return { rows: [
    { id: "o1", user_id: "u1", payment_reference: "o1" }, { id: "o2", user_id: "u2", payment_reference: "o2" }, { id: "o3", user_id: "u3", payment_reference: "o3" }] }; } }),
  sendJson: (res, status, body) => { res.status = status; res.body = body; return res; }
} };
const refreshed = [];
require.cache[fulfilmentPath] = { id: fulfilmentPath, filename: fulfilmentPath, loaded: true, exports: {
  refreshOrderFromSupplier: async (orderId, userId) => {
    refreshed.push([orderId, userId]);
    if (orderId === "o2") throw Object.assign(new Error("down"), { code: "FIVESIM_TIMEOUT" });
    return { orderStatus: orderId === "o1" ? "failed" : "completed" };
  },
  retryHeldSupplierOrders: async () => ({ checked: 0, submitted: 0, stillWaiting: 0, failed: 0, errors: 0, skippedForTime: 0 })
} };
const squadPath = require.resolve(path.join(__dirname, "../lib/squad-payment-service"));
const verified = [];
require.cache[squadPath] = { id: squadPath, filename: squadPath, loaded: true, exports: {
  verifyAndApplySquadPayment: async reference => { verified.push(reference); return { status: reference === "o1" ? "paid" : "pending" }; }
} };
const { sweepStaleSupplierOrders, sweepPendingSquadPayments, SWEEP_PROVIDERS } = require("../lib/order-sweeper");
const handler = require("../api-handlers/cron/order-sweep");
(async () => {
  assert.deepEqual(SWEEP_PROVIDERS.sort(), ["fivesim", "herosms", "justanotherpanel", "proxycheap", "voidmob"]);
  assert.ok(!SWEEP_PROVIDERS.includes("bitcall") && !SWEEP_PROVIDERS.includes("cloudzy"), "retired/disabled suppliers are never contacted");
  const summary = await sweepStaleSupplierOrders();
  assert.match(sql, /o\.status = 'processing' AND j\.status = 'submitted'/);
  assert.deepEqual(refreshed, [["o1", "u1"], ["o2", "u2"], ["o3", "u3"]], "each order is refreshed for its own customer");
  assert.deepEqual(summary, { checked: 3, completed: 1, failedAndRefunded: 1, stillProcessing: 0, errors: 1, skippedForTime: 0 });
  refreshed.length = 0;
  const pay = await sweepPendingSquadPayments();
  assert.match(sql, /provider='squad' AND status IN \('pending','initiated'\)/);
  assert.match(sql, /o\.status='awaiting_payment'/, "only unpaid orders are re-verified");
  assert.equal(verified.length, 3, "each pending Squad reference is verified with Squad");
  assert.deepEqual(pay, { checked: 3, paid: 1, notPaid: 2, errors: 0, skippedForTime: 0 });
  process.env.CRON_SECRET = "s3cret";
  process.env.SQUAD_ENVIRONMENT = "LIVE";
  const denied = await handler({ method: "GET", headers: { authorization: "Bearer wrong" } }, { setHeader() {} });
  assert.equal(denied.status, 401, "the sweep requires the cron secret");
  const ok = await handler({ method: "GET", headers: { authorization: "Bearer s3cret" } }, { setHeader() {} });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.payments && ok.body.summary, "cron runs both the payment and the order sweep");
  const vercel = JSON.parse(require("node:fs").readFileSync(path.join(__dirname, "../vercel.json"), "utf8"));
  assert.ok(vercel.crons.some(c => c.path === "/api/cron/order-sweep" && /^\d+ \d+ \* \* \*$/.test(c.schedule)), "daily cron is registered");
  console.log("Order sweep tests passed (stuck supplier orders and missed Squad payments re-checked safely, cron secret enforced).");
})().catch(error => { console.error(error); process.exit(1); });
