"use strict";
// Wallet payment invoice + reminders: the invoice email goes out when the
// customer starts a payment; unpaid top-ups get reminders at 1h, 1d, 3d and 7d,
// never after the payment is made or replaced, and each reminder is sent once.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
const read = relative => fs.readFileSync(path.join(__dirname, "..", relative), "utf8");

const topup = {
  id: "t1", user_id: "u1", payment_reference: "VFWALLET_ABC", payment_currency: "NGN", payment_amount_minor: 1480000,
  wallet_amount_minor: 1000, provider: "squad", created_at: "2026-11-30T10:00:00Z", status: "pending",
  reminders_sent: 0, email: "buyer@example.com", full_name: "Ada Obi"
};
const queries = [];
let currentStatus = "pending", claimAllowed = true, dueRows = [topup];
mock("lib/auth.js", { getPool: () => ({ query: async (sql, params) => {
  sql = String(sql); queries.push({ sql, params });
  if (sql.startsWith("SELECT t.id")) return { rows: dueRows, rowCount: dueRows.length };
  if (sql.startsWith("SELECT status FROM vf_wallet_topups")) return { rows: [{ status: currentStatus }], rowCount: 1 };
  if (sql.startsWith("UPDATE vf_wallet_topups SET provider_response")) return { rows: claimAllowed ? [{ id: params[0] }] : [], rowCount: claimAllowed ? 1 : 0 };
  return { rows: [], rowCount: 0 };
} }) });
const verifications = [];
let squadResult = { status: "pending" };
mock("lib/squad-payment-service.js", { verifyAndApplySquadPayment: async reference => { verifications.push(reference); return squadResult; } });

process.env.RESEND_API_KEY = "re_test"; process.env.VERIFYFLOW_EMAIL_FROM = "VerifyFlow <a@example.com>"; process.env.PUBLIC_APP_URL = "https://verifyflow.example";
delete process.env.VERIFYFLOW_ACTIVITY_EMAILS;
const sent = [];
global.fetch = async (url, options) => { sent.push({ key: options.headers["Idempotency-Key"], body: JSON.parse(options.body) }); return new Response(JSON.stringify({ id: "e" + sent.length }), { status: 200 }); };

const mail = require("../lib/email");
const customer = require("../lib/customer-emails");
const reminders = require("../lib/payment-reminders");

(async () => {
  // 1. Invoice: sent when the payment starts, with the Naira amount and a Pay now link.
  await customer.queueInvoiceEmail({ email: "buyer@example.com", full_name: "Ada Obi" },
    { reference: "VFWALLET_ABC", walletAmountMinor: 1000, paymentAmountMinor: 1480000, paymentCurrency: "NGN", method: "squad", payUrl: "https://checkout.squadco.com/pay/x" });
  const invoice = sent.at(-1);
  assert.match(invoice.body.subject, /^Invoice VFWALLET_ABC: ₦14,800 \(\$10\.00 wallet credit\)/);
  assert.ok(invoice.body.html.includes("https://checkout.squadco.com/pay/x") && invoice.body.html.includes("Awaiting payment"));
  assert.ok(invoice.body.html.includes("/assets/email/verifyflow-logo.png"), "invoice is branded");
  assert.ok(invoice.key.startsWith("verifyflow-invoice-"));
  const deposit = read("api-handlers/wallet/deposit.js");
  const checkoutUrlPosition = deposit.indexOf("const checkoutUrl = initialized.invoiceUrl");
  const invoicePosition = deposit.indexOf("queueInvoiceEmail(user, {", checkoutUrlPosition);
  const responsePosition = deposit.indexOf("return sendJson(res, 200, {", invoicePosition);
  assert.ok(checkoutUrlPosition >= 0 && invoicePosition > checkoutUrlPosition &&
    responsePosition > invoicePosition, "invoice is queued after checkout creation and before the customer receives the payment URL");

  // 2. Due reminder: Squad is re-checked first, then one reminder is claimed and sent.
  sent.length = 0;
  let summary = await reminders.sendDuePaymentReminders();
  assert.deepEqual(verifications, ["VFWALLET_ABC"], "Squad payments are checked before reminding");
  assert.equal(summary.sent, 1);
  const reminder = sent.at(-1);
  assert.match(reminder.body.subject, /^Reminder: complete your ₦14,800 \(\$10\.00 wallet credit\) wallet payment$/);
  assert.ok(reminder.body.html.includes("https://verifyflow.example/account.html?panel=wallet&amp;amount=10.00&amp;method=squad#panel-wallet"), "reminder reopens the same top-up");
  assert.ok(reminder.key.startsWith("verifyflow-payment-reminder-"));
  const select = queries.find(q => q.sql.startsWith("SELECT t.id"));
  assert.match(select.sql, /NOT EXISTS \(SELECT 1 FROM vf_wallet_topups n WHERE n\.user_id=t\.user_id AND n\.created_at>t\.created_at/, "only the latest top-up is reminded");
  assert.match(select.sql, /'INITIALIZATION_FAILED'/, "payments that never reached checkout are not reminded");
  assert.deepEqual(select.params.slice(1), [8, 4, [1, 24, 72, 168]], "reminders at 1h, 1d, 3d, 7d; nothing after 8 days");
  const claim = queries.find(q => q.sql.startsWith("UPDATE vf_wallet_topups SET provider_response"));
  assert.deepEqual(claim.params, ["t1", 1, 0], "each reminder is claimed once, so two servers never both send it");

  // 3. Paid after all: credited by the Squad check, no reminder.
  sent.length = 0; verifications.length = 0; squadResult = { status: "paid" }; currentStatus = "paid";
  summary = await reminders.sendDuePaymentReminders();
  assert.equal(summary.paidNow, 1); assert.equal(sent.length, 0, "no reminder once paid");
  squadResult = { status: "pending" }; currentStatus = "pending";

  // 4. Another server already sent this reminder: skip.
  claimAllowed = false;
  summary = await reminders.sendDuePaymentReminders();
  assert.equal(summary.skipped, 1); assert.equal(sent.length, 0);
  claimAllowed = true;

  // 5. Last reminder is labelled as the last one.
  dueRows = [{ ...topup, reminders_sent: 3, provider: "nowpayments", payment_currency: "USD", payment_amount_minor: 1000 }];
  verifications.length = 0;
  await reminders.sendDuePaymentReminders();
  assert.equal(verifications.length, 0, "crypto payments are not sent to Squad");
  assert.match(sent.at(-1).body.subject, /^Last reminder: complete your \$10\.00 wallet payment$/);
  assert.ok(sent.at(-1).body.html.includes("method=nowpayments"));

  // 6. Paused with the activity-email switch.
  process.env.VERIFYFLOW_ACTIVITY_EMAILS = "false";
  const before = sent.length;
  await reminders.sendDuePaymentReminders();
  await customer.queueInvoiceEmail({ email: "x@example.com" }, { reference: "R", walletAmountMinor: 500, paymentAmountMinor: 500, paymentCurrency: "USD", method: "nowpayments" });
  assert.equal(sent.length, before);
  delete process.env.VERIFYFLOW_ACTIVITY_EMAILS;

  // 7. Wiring: traffic trigger (live only), daily cron, verification keeps reminder data.
  assert.match(read("api-handlers/catalog.js"), /triggerPaymentReminders\(\);/);
  assert.match(read("lib/order-sweeper.js"), /function triggerPaymentReminders[\s\S]*VERCEL_ENV !== "production"/);
  assert.match(read("api-handlers/cron/order-sweep.js"), /sendDuePaymentReminders\(\{ limit: 25/);
  assert.match(read("lib/squad-payment-service.js"), /provider_response=COALESCE\(provider_response,'\{\}'::jsonb\) \|\| \$5::jsonb/, "Squad checks keep the reminder count");
  assert.match(read("wallet-account.js"), /params\.get\("amount"\)/, "email links prefill the wallet form");
  console.log("Payment invoice and reminder tests passed (invoice before payment, reminders at 1h/1d/3d/7d, Squad re-check, once per reminder, latest top-up only).");
})().catch(error => { console.error(error); process.exit(1); });
