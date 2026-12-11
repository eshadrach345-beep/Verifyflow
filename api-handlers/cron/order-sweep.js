"use strict";

const { sendJson } = require("../../lib/auth");
const { sweepStaleSupplierOrders, sweepPendingSquadPayments } = require("../../lib/order-sweeper");
const { retryHeldSupplierOrders, refundHeldFiveSimOrders, reconcileUnknownFiveSimOrders } = require("../../lib/fulfilment");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  const secret = String(process.env.CRON_SECRET || "").trim();
  if (!secret || String(req.headers?.authorization || "") !== "Bearer " + secret) {
    return sendJson(res, 401, { ok: false, error: "Unauthorized." });
  }
  if (process.env.VERCEL_ENV === "preview") {
    return sendJson(res, 503, { ok: false, error: "The order sweep runs only on the live deployment." });
  }
  try {
    // 1. Paid orders waiting on supplier funds (never sent to a supplier yet).
    let heldOrders = null;
    try { await reconcileUnknownFiveSimOrders({ limit: 20 }); }
    catch (error) { console.error("[cron/fivesim-reconcile]", error.code || error.message); }
    try { await refundHeldFiveSimOrders({ limit: 25 }); }
    catch (error) { console.error("[cron/held-fivesim-refund]", error.code || error.message); }
    try { heldOrders = await retryHeldSupplierOrders({ limit: 10, budgetMs: 120000 }); }
    catch (error) { console.error("[cron/held-orders]", error.code || error.message); heldOrders = { error: true }; }
    // 2. Payments: a newly confirmed payment queues its order for fulfilment.
    let payments = null;
    if (String(process.env.SQUAD_ENVIRONMENT || "").toUpperCase() === "LIVE") {
      try { payments = await sweepPendingSquadPayments(); }
      catch (error) { console.error("[cron/payment-sweep]", error.code || error.message); payments = { error: true }; }
    }
    const summary = await sweepStaleSupplierOrders();
    // 5. Onboarding emails (confirm email, first top-up, first order, help, reseller API)
    let onboarding = null;
    try { onboarding = await require("../../lib/onboarding-emails").sendOnboardingEmails(); }
    catch (error) { console.error("[cron/onboarding-emails]", error.code || error.message); onboarding = { error: true }; }
    // 6. Search engines: tell Bing and others about new or changed pages (IndexNow).
    let indexNow = null;
    try { indexNow = await require("../../lib/indexnow").submitIndexNow(); }
    catch (error) { console.error("[cron/indexnow]", error.code || error.message); indexNow = { error: true }; }
    // 4. Social media prices: follow the supplier's current rates.
    let smmPrices = null;
    if (process.env.JUSTANOTHERPANEL_API_KEY) {
      try {
        const r = await require("../../lib/smm-price-sync").syncSmmPrices({ pool: require("../../lib/auth").getPool() });
        smmPrices = { checked: r.checked, updated: r.updated, cheaper: r.cheaper, dearer: r.dearer, hidden: r.hidden, removalSkipped: r.removalSkipped };
      } catch (error) { console.error("[cron/smm-price-sync]", error.code || error.message); smmPrices = { error: true }; }
    }
    // 3. Reminders for wallet payments that were started but not completed.
    let reminders = null;
    try { await require("../../lib/flutterwave-recheck").recheckPendingFlutterwave({ limit: 40, budgetMs: 40000 }); }
    catch (error) { console.error("[cron/flutterwave-recheck]", error.code || error.message); }
    try { await require("../../lib/nowpayments-recheck").recheckPendingNowpayments({ limit: 40 }); }
    catch (error) { console.error("[cron/nowpayments-recheck]", error.code || error.message); }
    try { reminders = await require("../../lib/payment-reminders").sendDuePaymentReminders({ limit: 25, budgetMs: 60000 }); }
    catch (error) { console.error("[cron/payment-reminders]", error.code || error.message); reminders = { error: true }; }
    return sendJson(res, 200, { ok: true, summary, payments, heldOrders, reminders, smmPrices, indexNow, onboarding });
  } catch (error) {
    console.error("[cron/order-sweep]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "The order sweep could not run." });
  }
};
