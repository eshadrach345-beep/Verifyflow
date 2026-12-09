"use strict";
// Order pipeline regressions found in the November 2026 audit:
// 1. Social media (JAP) orders saved the supplier rate in the product snapshot, so
//    fulfilment could never verify the JAP balance and held every order.
// 2. A sold-out FiveSIM operator blocked checkout although other operators had stock.
// 3. An uncertain supplier result mentioning "insufficient balance" must never be
//    auto-retried as "awaiting funding" (it could duplicate a purchase).
// 4. Held orders are retried automatically, safely, and only on the live site.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

// ---- fake database -------------------------------------------------------
let jobRow = null;
const writes = [];
const fakeClient = {
  async query(sql, params = []) {
    const text = String(sql);
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text)) return { rows: [], rowCount: 0 };
    if (text.startsWith("SELECT j.id AS job_id")) return { rows: jobRow ? [jobRow] : [], rowCount: jobRow ? 1 : 0 };
    if (text.startsWith("UPDATE vf_fulfilment_jobs SET status = 'submitting'")) return { rows: [{ idempotency_key: "vf-order-test", attempts: 1 }], rowCount: 1 };
    if (text.startsWith("SELECT status,last_error_code FROM vf_fulfilment_jobs")) return { rows: [{ status: "submitting", last_error_code: null }], rowCount: 1 };
    writes.push({ sql: text, params });
    return { rows: [], rowCount: 1 };
  },
  release() {}
};
let leaseSql = "";
mock("lib/auth.js", {
  getPool: () => ({
    connect: async () => fakeClient,
    query: async (sql, params) => {
      leaseSql = String(sql);
      return { rows: [{ order_id: "order-held-1" }], rowCount: 1 };
    }
  })
});
const notifications = [];
mock("lib/telegram.js", { notifySupplierOrder: async (orderId, state) => { notifications.push(state); }, notifyWalletDeposit: async () => {} });
const smmCalls = [];
let smmBalanceNow = () => ({ balance: 25, currency: "USD" });
mock("lib/smm-service.js", {
  getSmmBalance: async () => smmBalanceNow(),
  placeSmmOrder: async (provider, input) => { smmCalls.push(input); return { supplierOrderId: "554433", status: "Pending", supplierData: { order: 554433 } }; },
  getSmmOrderStatus: async () => ({}),
  normalizeSmmBalance: value => value
});
let refundImpl = async () => ({ applied: false });
mock("lib/wallet.js", { refundFailedOrder: async (...args) => refundImpl(...args), postWalletTransaction: async () => {} });

Object.assign(process.env, {
  SQUAD_ENVIRONMENT: "LIVE", VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
  JUSTANOTHERPANEL_API_KEY: "jap-key", JUSTANOTHERPANEL_FULFILMENT_ENABLED: "true", JUSTANOTHERPANEL_AUTOBUY_CONFIRMED: "true",
  VOIDMOB_API_KEY: "voidmob-key", VOIDMOB_FULFILMENT_ENABLED: "true", VOIDMOB_AUTOBUY_CONFIRMED: "true",
  FIVESIM_API_KEY: "fivesim-key", FIVESIM_FULFILMENT_ENABLED: "true", FIVESIM_AUTOBUY_CONFIRMED: "true"
});

const fulfilment = require("../lib/fulfilment");
const fivesim = require("../lib/fivesim");
const voidmob = require("../lib/voidmob");

(async () => {
  // 1. A JAP order whose rate is only in the product snapshot is placed automatically.
  jobRow = {
    job_id: "job-1", job_status: "pending", idempotency_key: "vf-order-test", order_id: "order-smm-1",
    provider: "justanotherpanel", product_type: "smm_service", order_status: "paid", payment_status: "paid",
    payment_provider: "wallet", verified_at: new Date().toISOString(),
    metadata: { checkout: {
      supplierInput: { serviceId: "1234", supplierRateCurrency: "USD", link: "https://example.com/p", quantity: 1000 },
      productSnapshot: { supplierRate: 0.4, supplierRateCurrency: "USD" }, supplierPriceCents: 40
    } }
  };
  const smm = await fulfilment.processFulfilmentForOrder("order-smm-1");
  assert.equal(smm.status, "submitted", "a funded JAP order must be sent to the supplier, not held");
  assert.equal(smmCalls.length, 1, "JAP receives exactly one order");
  assert.ok(!writes.some(w => /last_error_code/.test(w.sql) && w.params.includes("SUPPLIER_BALANCE_UNVERIFIED")), "the order is not held as balance-unverified");

  // New orders save the rate where fulfilment reads it.
  const createSource = fs.readFileSync(path.join(__dirname, "../api-handlers/orders/create.js"), "utf8");
  assert.match(createSource, /serviceId: String\(product\.supplier_service_id\),\s*supplierRate,/);

  // 2. FiveSIM: the saved operator sold out -> the cheapest in-stock operator within the cap.
  const offers = [
    { product: "whatsapp", operator: "virtual1", supplierPriceCents: 20, availableCount: 0, deliveryRate: 99 },
    { product: "whatsapp", operator: "virtual2", supplierPriceCents: 25, availableCount: 9, deliveryRate: 80 },
    { product: "whatsapp", operator: "virtual3", supplierPriceCents: 25, availableCount: 4, deliveryRate: 95 },
    { product: "whatsapp", operator: "virtual4", supplierPriceCents: 60, availableCount: 50, deliveryRate: 99 }
  ];
  assert.equal(fivesim.pickOffer(offers, "whatsapp", "virtual3").operator, "virtual3", "an in-stock saved operator is kept");
  assert.equal(fivesim.pickOffer(offers, "whatsapp", "virtual1").operator, "virtual3", "sold out -> cheapest, best delivery rate");
  assert.equal(fivesim.pickOffer(offers, "whatsapp", "virtual1", 22), null, "never above the approved supplier price");
  assert.equal(fivesim.pickOffer(offers, "telegram", "virtual1"), null);

  const bought = [];
  global.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/guest/prices") return new Response(JSON.stringify({ usa: { whatsapp: {
      virtual1: { cost: 0.20, count: 0, rate: 99 }, virtual2: { cost: 0.25, count: 9, rate: 90 }, virtual9: { cost: 0.90, count: 3, rate: 99 }
    } } }), { status: 200 });
    if (url.pathname.startsWith("/v1/user/buy/activation/")) { bought.push(url.pathname); return new Response(JSON.stringify({ id: 777, status: "PENDING", phone: "+15550001111" }), { status: 200 }); }
    throw new Error("Unexpected request " + url.pathname);
  };
  const quote = await fivesim.quoteOtpProduct("whatsapp", "us", "usa", "virtual1");
  assert.equal(quote.supplierInput.operator, "virtual2", "checkout quotes an in-stock operator instead of failing");
  assert.equal(quote.supplierPriceCents, 25);
  await fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 25);
  assert.deepEqual(bought, ["/v1/user/buy/activation/usa/virtual2/whatsapp"], "purchase uses an in-stock operator within the paid cap");
  await assert.rejects(fivesim.createOtpActivation("usa", "virtual1", "whatsapp", 21), { code: "FIVESIM_PRICE_CHANGED" });

  // 3. An uncertain VoidMob 5xx that mentions "insufficient balance" goes to manual review.
  writes.length = 0;
  const originalCreateRental = voidmob.createRental;
  voidmob.createRental = async () => { throw Object.assign(new Error("Gateway error: insufficient balance check failed"), { code: "VOIDMOB_HTTP_502", status: 502 }); };
  jobRow = { ...jobRow, provider: "voidmob", product_type: "long_term_number", order_id: "order-vm-1",
    metadata: { checkout: { supplierInput: { serviceId: "svc", duration: "7D", country: "us", maxPriceCents: 500 }, supplierPriceCents: 500 } } };
  const uncertain = await fulfilment.processFulfilmentForOrder("order-vm-1");
  voidmob.createRental = originalCreateRental;
  assert.equal(uncertain.status, "unknown", "an uncertain purchase is never treated as awaiting funding");
  const statusWrite = writes.find(w => w.sql.startsWith("UPDATE vf_fulfilment_jobs SET status = $2, last_error_code"));
  assert.equal(statusWrite.params[1], "unknown");

  // 4. Held-order retry: leased atomically, only never-submitted jobs, live site only.
  writes.length = 0;
  jobRow = { ...jobRow, provider: "justanotherpanel", product_type: "smm_service", order_id: "order-held-1",
    metadata: { checkout: { supplierInput: { serviceId: "1", supplierRate: 0.4, supplierRateCurrency: "USD", link: "https://example.com/x", quantity: 100 }, supplierPriceCents: 4 } } };
  const summary = await fulfilment.retryHeldSupplierOrders({ limit: 3 });
  assert.match(leaseSql, /FOR UPDATE OF j SKIP LOCKED/, "concurrent runs never pick the same order");
  assert.match(leaseSql, /j\.status = 'pending'/);
  assert.match(leaseSql, /last_error_code IS NULL OR j\.last_error_code = ANY/);
  assert.deepEqual(fulfilment.AUTO_RETRY_CODES, ["SUPPLIER_INSUFFICIENT_BALANCE", "SUPPLIER_BALANCE_UNVERIFIED"]);
  assert.ok(!fulfilment.AUTO_RETRY_PROVIDERS.includes("cloudzy") && !fulfilment.AUTO_RETRY_PROVIDERS.includes("bitcall"));
  assert.equal(summary.submitted, 1, "a held order is submitted once the supplier balance covers it");

  const { triggerHeldOrderRetry } = require("../lib/order-sweeper");
  delete process.env.VERCEL_ENV;
  assert.equal(triggerHeldOrderRetry("test"), false, "never retries outside production");
  process.env.VERCEL_ENV = "preview";
  assert.equal(triggerHeldOrderRetry("test"), false, "preview deployments share the live database and must not buy");

  // 5. Customers are never charged more than the price they were shown.
  assert.match(createSource, /quote\.salePriceCents > shownPriceCents/);
  assert.match(createSource, /code: "PRICE_CHANGED", priceCents: quote\.salePriceCents/);
  const checkout = fs.readFileSync(path.join(__dirname, "../dashboard-checkout.js"), "utf8");
  assert.match(checkout, /\["sms_otp", "long_term_number", "dedicated_number"\]\.includes\(selected\.productType\)/);
  assert.match(checkout, /data\.code === "PRICE_CHANGED"/);

  // 6. An order still waiting for supplier funds: the owner is alerted once when
  //    it is first held; automatic retries stay quiet (no repeated alert, no
  //    misleading "failed" alert, no duplicate timeline entry).
  smmBalanceNow = () => ({ balance: 0.01, currency: "USD" });
  writes.length = 0; notifications.length = 0;
  jobRow = { ...jobRow, order_id: "order-held-2", previous_error_code: null };
  const firstHold = await fulfilment.processFulfilmentForOrder("order-held-2");
  assert.equal(firstHold.status, "pending_funding");
  assert.deepEqual(notifications, ["funding_required"], "the owner is alerted when an order is first held");
  assert.equal(writes.filter(w => w.sql.startsWith("INSERT INTO vf_order_events") && w.params.includes("supplier_funding_required")).length, 1);
  writes.length = 0; notifications.length = 0;
  jobRow = { ...jobRow, previous_error_code: "SUPPLIER_INSUFFICIENT_BALANCE" };
  const retried = await fulfilment.processFulfilmentForOrder("order-held-2");
  assert.equal(retried.status, "pending_funding");
  assert.deepEqual(notifications, [], "automatic retries of a still-unfunded order send no alerts");
  assert.equal(writes.filter(w => w.sql.startsWith("INSERT INTO vf_order_events")).length, 0, "no duplicate timeline entry");
  const heldWrite = writes.find(w => w.sql.startsWith("UPDATE vf_fulfilment_jobs SET status = $2, last_error_code"));
  assert.equal(heldWrite.params[1], "pending", "the order stays queued for the next retry");
  smmBalanceNow = () => ({ balance: 25, currency: "USD" });

  // 7. FiveSIM out of funds: cancel at once, refund the wallet, tell the customer
  //    to retry in 5 minutes and alert the admin. No supplier purchase is made.
  writes.length = 0; notifications.length = 0;
  const refunds = [];
  refundImpl = async (client, id) => { refunds.push(id); return { applied: true, amountMinor: 150 }; };
  const originalProfile = fivesim.getProfile;
  const originalBuy = fivesim.createOtpActivation;
  let otpBuys = 0;
  fivesim.getProfile = async () => ({ availableBalanceCents: 5 });
  fivesim.createOtpActivation = async () => { otpBuys += 1; return {}; };
  jobRow = { ...jobRow, provider: "fivesim", product_type: "sms_otp", order_id: "order-otp-1", previous_error_code: null,
    metadata: { checkout: { supplierInput: { country: "usa", operator: "any", product: "whatsapp", maxPriceCents: 60 }, supplierPriceCents: 60 } } };
  const busy = await fulfilment.processFulfilmentForOrder("order-otp-1");
  assert.equal(busy.status, "failed");
  assert.equal(busy.supplierBusy, true);
  assert.match(busy.customerMessage, /try again in 5 minutes/i);
  assert.equal(otpBuys, 0, "no supplier purchase is attempted without funds");
  assert.deepEqual(refunds, ["order-otp-1"], "the wallet is refunded immediately");
  assert.deepEqual(notifications, ["funding_cancelled"], "the admin is alerted on Telegram");
  const cancelWrite = writes.find(w => w.sql.startsWith("UPDATE vf_fulfilment_jobs SET status = 'failed'"));
  assert.ok(cancelWrite, "the job is closed, not left pending");
  assert.ok(writes.some(w => w.sql.startsWith("INSERT INTO vf_order_events") && /supplier_busy_refunded/.test(w.sql)));
  // Unverifiable balance is treated the same way.
  writes.length = 0; notifications.length = 0; refunds.length = 0;
  fivesim.getProfile = async () => { throw new Error("timeout"); };
  const unverified = await fulfilment.processFulfilmentForOrder("order-otp-1");
  assert.equal(unverified.supplierBusy, true);
  assert.deepEqual(notifications, ["funding_cancelled"]);
  fivesim.getProfile = originalProfile; fivesim.createOtpActivation = originalBuy;
  const createSrc = fs.readFileSync(path.join(__dirname, "../api-handlers/orders/create.js"), "utf8");
  assert.match(createSrc, /fulfilment\?\.supplierBusy/);
  assert.match(fs.readFileSync(path.join(__dirname, "../dashboard-checkout.js"), "utf8"), /data\.walletPaid && data\.refunded/);
  const sweeperSrc = fs.readFileSync(path.join(__dirname, "../lib/order-sweeper.js"), "utf8");
  assert.match(sweeperSrc, /refundHeldFiveSimOrders\(/, "previously held orders are refunded on site traffic");
  assert.match(sweeperSrc, /sweepStaleSupplierOrders\(\{ limit: 5/, "stuck OTP orders are re-checked on site traffic, not only daily");

  console.log("Order pipeline tests passed (JAP orders place automatically, sold-out FiveSIM operator fallback within price cap, uncertain results never auto-retried, safe held-order retry, one alert per held order, no overcharging).");
  process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
