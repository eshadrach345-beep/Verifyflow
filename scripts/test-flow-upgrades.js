"use strict";
// December 2026 flow upgrades: safe public URL, Flutterwave recovery and mismatch alerts,
// bank transfers settled from Telegram, and customer cancel & refund for waiting OTP numbers.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const alerts = [];
mock("lib/telegram.js", {
  sendAdminTelegram: async text => { alerts.push(text); return true; },
  sendAdminTelegramDetailed: async text => { alerts.push(text); return { ok: true }; },
  notifyWalletDeposit: async () => true,
  notifySupplierOrder: async () => true
});
mock("lib/customer-emails.js", { queueDepositEmail: () => {}, queueOrderEmail: () => {} });

(async () => {
  // 1. Payment and email links never point at an expired or foreign domain.
  const { publicAppUrl } = require("../lib/public-url");
  assert.equal(publicAppUrl({}), "https://www.verifyflow.live");
  assert.equal(publicAppUrl({ PUBLIC_APP_URL: "https://verifyflow.us.ci" }), "https://www.verifyflow.live", "the expired domain is ignored");
  assert.equal(publicAppUrl({ PUBLIC_APP_URL: "https://verifyflow.live/" }), "https://verifyflow.live");
  assert.equal(publicAppUrl({ PUBLIC_APP_URL: "http://www.verifyflow.live" }), "https://www.verifyflow.live", "HTTPS only");
  assert.equal(publicAppUrl({ PUBLIC_APP_URL: "https://new.example", VERIFYFLOW_PUBLIC_HOSTS: "new.example" }), "https://new.example");
  for (const file of ["lib/nowpayments.js", "lib/bank-transfer.js", "lib/payment-reminders.js", "api-handlers/wallet/deposit.js", "api-handlers/orders/create.js"]) {
    assert.ok(!read(file).includes("process.env.PUBLIC_APP_URL"), file + " uses the safe public URL");
  }

  // 2. Flutterwave top-ups whose webhook was missed are re-checked automatically.
  const { recheckPendingFlutterwave } = require("../lib/flutterwave-recheck");
  let sql = "";
  const applied = [];
  const summary = await recheckPendingFlutterwave({ limit: 5 }, {
    pool: { query: async (q) => { sql = q; return { rows: [{ payment_reference: "VFWALLET_" + "A".repeat(24) }, { payment_reference: "VFWALLET_" + "B".repeat(24) }] }; } },
    apply: async ref => { applied.push(ref); return { status: ref.includes("AAAA") ? "paid" : "pending" }; }
  });
  assert.match(sql, /provider='flutterwave' AND status='pending'/);
  assert.deepEqual(summary, { checked: 2, paid: 1, errors: 0 });
  assert.match(read("lib/order-sweeper.js"), /recheckPendingFlutterwave\(\{ limit: 10 \}\)/, "runs on site traffic");
  assert.match(read("api-handlers/cron/order-sweep.js"), /recheckPendingFlutterwave/, "and in the daily sweep");

  // 3. A Flutterwave payment for the wrong amount is not credited, and the owner is told once.
  const { verifyAndApplyFlutterwavePayment } = require("../lib/flutterwave-payment-service");
  const REF = "VFWALLET_" + "C".repeat(24);
  let topupStatus = "pending";
  const client = {
    async query(q, p) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(q)) return { rows: [] };
      if (q.startsWith("SELECT t.*")) return { rowCount: 1, rows: [{ id: 1, user_id: "u", payment_reference: REF, payment_amount_minor: 500000, payment_currency: "NGN", wallet_amount_minor: 337, status: topupStatus, email: "a@b.co", full_name: "Ada" }] };
      if (q.startsWith("UPDATE vf_wallet_topups")) { topupStatus = p[1]; return { rowCount: 1 }; }
      if (q.startsWith("SELECT balance_minor")) return { rows: [{ balance_minor: 0 }] };
      throw new Error("unexpected " + q);
    },
    release() {}
  };
  let credited = 0;
  const deps = { pool: { connect: async () => client }, postWalletTransaction: async () => { credited += 1; },
    verify: async () => ({ reference: REF, status: "successful", amountMinor: 100000, currency: "NGN", transactionId: "9" }) };
  alerts.length = 0;
  const mismatch = await verifyAndApplyFlutterwavePayment(REF, deps);
  assert.equal(mismatch.status, "amount_mismatch");
  assert.equal(credited, 0, "nothing is credited for the wrong amount");
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /AMOUNT MISMATCH[\s\S]*Expected: NGN 5000\.00[\s\S]*Received: NGN 1000\.00/);
  await verifyAndApplyFlutterwavePayment(REF, deps);
  assert.equal(alerts.length, 1, "the owner is alerted only once");

  // 4. Bank transfers are confirmed or rejected by replying in Telegram.
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "1:t", TELEGRAM_ADMIN_CHAT_ID: "-42" });
  const settled = [];
  mock("lib/bank-transfer.js", { settleBankTransfer: async (ref, action, by) => { settled.push([ref, action, by]); return { status: action === "confirm" ? "paid" : "failed" }; } });
  const botMessages = [];
  global.fetch = async (url, options) => { botMessages.push(JSON.parse(options.body).text); return new Response(JSON.stringify({ ok: true, result: {} })); };
  const { handleTelegramUpdate } = require("../lib/support-telegram");
  const TREF = "VFWALLET_" + "D".repeat(24);
  const alertText = "🏦 VERIFYFLOW — BANK TRANSFER TO CHECK\n\nPayment code: VF-ABC234\nRef: " + TREF + "\n\nreply /confirm";
  const update = text => ({ message: { message_id: 3, chat: { id: -42 }, from: {}, text, reply_to_message: { text: alertText } } });
  assert.equal(await handleTelegramUpdate(update("/confirm"), {}), "transfer_confirmed");
  assert.deepEqual(settled[0], [TREF, "confirm", "telegram-admin"]);
  assert.match(botMessages.at(-1), /wallet has been credited/);
  assert.equal(await handleTelegramUpdate(update("/reject"), {}), "transfer_rejected");
  assert.equal(await handleTelegramUpdate({ message: { ...update("/confirm").message, chat: { id: 7 } } }, {}), "ignored", "only the admin chat can confirm money");
  assert.equal(await handleTelegramUpdate(update("ok"), {}), "help");
  assert.equal(settled.length, 2);
  const bankSource = read("lib/bank-transfer.js");
  assert.match(bankSource, /"Ref: " \+ reference/, "transfer alerts carry the reference Telegram replies use");

  // 5. Customers can cancel a waiting OTP number and are refunded once.
  const fulfilmentSource = read("lib/fulfilment.js");
  assert.match(fulfilmentSource, /async function cancelOtpOrderForCustomer/);
  assert.match(fulfilmentSource, /CODE_ALREADY_RECEIVED/, "a number that received a code is never cancelled");
  assert.match(fulfilmentSource, /const before = await refreshOrderFromSupplier\(orderId, userId\);/, "checks for a late code before cancelling");
  assert.match(read("api-handlers/orders/refresh.js"), /body\.action === "cancel"/);
  assert.match(read("account.html"), /data-order-cancel=/);
  assert.match(read("dashboard.html"), /data-cancel-order=/);

  // 6. Supabase's session pooler (15 clients) is swapped for the transaction pooler.
  const authSource = read("lib/auth.js");
  assert.match(authSource, /pooler\.supabase\.com"\) && \(url\.port === "" \|\| url\.port === "5432"\)/);
  assert.match(authSource, /url\.port = "6543"/);
  const { secureDatabaseOptions } = require("../lib/auth");
  assert.equal(new URL(secureDatabaseOptions("postgresql://u:p@aws-0-eu-west-2.pooler.supabase.com:5432/postgres").connectionString).port, "6543");
  assert.equal(new URL(secureDatabaseOptions("postgresql://u:p@aws-0-eu-west-2.pooler.supabase.com:6543/postgres").connectionString).port, "6543");
  assert.equal(new URL(secureDatabaseOptions("postgresql://u:p@db.abc.supabase.co:5432/postgres").connectionString).port, "5432", "direct connections are left alone");
  // 7. Telegram: an old VerifyFlow webhook is replaced; failures back off instead of retrying every request.
  const tgSource = read("lib/support-telegram.js");
  assert.match(tgSource, /host\.includes\("verifyflow"\)/);
  assert.match(tgSource, /webhookRetryAt = Date\.now\(\) \+ 10 \* 60 \* 1000/);

  // 8. Customers are told to use a VPN/proxy for the number's country.
  assert.match(read("dashboard.html"), /id="otp-vpn-notice"[\s\S]*VPN or proxy set to that same country/);
  assert.match(read("dashboard-checkout.js"), /id="vf-checkout-vpn"/);
  assert.match(read("account.html"), /vpnReminder\+refreshButton/);

  console.log("Flow upgrade tests passed (safe public URL, Flutterwave recovery and mismatch alert, Telegram bank-transfer confirm, OTP cancel & refund).");
})().catch(error => { console.error(error); process.exit(1); });
