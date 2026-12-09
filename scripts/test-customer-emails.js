"use strict";
// Branded customer emails: every email carries the VerifyFlow logo and brand
// layout, escapes customer content, has a plain-text part, and is sent once per
// event without ever blocking or breaking a checkout, payment or sign-in.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
const read = relative => fs.readFileSync(path.join(__dirname, "..", relative), "utf8");

const orderRow = {
  order_number: "VF-ABC123", product_name: "YouTube Views <Fast>", product_type: "smm_service",
  total_minor: 1250, currency: "USD", created_at: "2026-11-30T10:00:00.000Z",
  metadata: { walletRefund: { amountMinor: 1250 } }, email: "buyer@example.com", full_name: "Ada Lovelace"
};
const queries = [];
mock("lib/auth.js", { getPool: () => ({ query: async (sql, params) => { queries.push({ sql: String(sql), params }); return { rows: [orderRow], rowCount: 1 }; } }) });

const saved = { key: process.env.RESEND_API_KEY, from: process.env.VERIFYFLOW_EMAIL_FROM, url: process.env.PUBLIC_APP_URL, flag: process.env.VERIFYFLOW_ACTIVITY_EMAILS, fetch: global.fetch };
process.env.RESEND_API_KEY = "re_test_secret";
process.env.VERIFYFLOW_EMAIL_FROM = "VerifyFlow <accounts@example.com>";
process.env.PUBLIC_APP_URL = "https://verifyflow.example"; process.env.VERIFYFLOW_PUBLIC_HOSTS = "verifyflow.example";
delete process.env.VERIFYFLOW_ACTIVITY_EMAILS;
const sent = [];
const acceptingFetch = async (url, options) => {
  sent.push({ url: String(url), key: options.headers["Idempotency-Key"], body: JSON.parse(options.body) });
  return new Response(JSON.stringify({ id: "email_" + sent.length }), { status: 200 });
};
global.fetch = acceptingFetch;

const mail = require("../lib/email");
const customer = require("../lib/customer-emails");
const LOGO = 'src="https://verifyflow.example/assets/email/verifyflow-logo.png"';
function assertBranded(message, label) {
  assert.ok(message.html.startsWith("<!DOCTYPE html>"), label + ": full HTML document");
  assert.ok(message.html.includes(LOGO), label + ": shows the VerifyFlow logo");
  assert.ok(message.html.includes("#c8f000"), label + ": uses the brand lime");
  assert.ok(/<table role="presentation"/.test(message.html), label + ": table layout for email apps");
  assert.ok(message.text && !/<\/?(table|td|strong|br|a)\b/i.test(message.text), label + ": clean plain-text version");
  assert.ok(message.text.includes("https://verifyflow.example"), label + ": plain text keeps the links");
}

(async () => {
  try {
    // 1. Sign-up and password reset emails are branded and escape customer names.
    await mail.sendVerificationEmail({ email: "new@example.com", name: "<b>Eve</b> Smith", token: "c".repeat(64) });
    const verify = sent.at(-1).body;
    assertBranded(verify, "verification");
    assert.ok(verify.html.includes("&lt;b&gt;Eve&lt;/b&gt;") && !verify.html.includes("<b>Eve</b>"), "names are escaped");
    assert.ok(verify.html.includes("https://verifyflow.example/verify-email.html?token=" + "c".repeat(64)));
    assert.ok(verify.text.includes("expires in 24 hours"));
    await mail.sendPasswordResetEmail({ email: "new@example.com", name: "Eve", token: "d".repeat(64) });
    assertBranded(sent.at(-1).body, "password reset");
    assert.ok(sent.at(-1).body.text.includes("https://verifyflow.example/reset-password.html?token=" + "d".repeat(64)));

    // 2. Welcome, password changed and wallet deposit emails.
    await customer.queueWelcomeEmail({ id: "user-1", email: "new@example.com", full_name: "Eve Smith" });
    const welcome = sent.at(-1);
    assertBranded(welcome.body, "welcome");
    assert.match(welcome.body.subject, /Welcome to VerifyFlow/);
    assert.ok(welcome.body.html.includes("/account.html?panel=wallet#panel-wallet"), "welcome links to wallet funding");
    assert.ok(welcome.key.startsWith("verifyflow-welcome-"));

    await customer.queuePasswordChangedEmail({ id: "user-1", email: "new@example.com", full_name: "Eve Smith" });
    assertBranded(sent.at(-1).body, "password changed");
    assert.match(sent.at(-1).body.subject, /password was changed/);

    await customer.queueDepositEmail({ email: "buyer@example.com", full_name: "Ada Lovelace", wallet_amount_minor: 2500, payment_reference: "VFW_REF_1" }, "Squad (card, bank or transfer)");
    const deposit = sent.at(-1);
    assertBranded(deposit.body, "deposit");
    assert.equal(deposit.body.subject, "$25.00 added to your VerifyFlow wallet");
    assert.ok(deposit.body.html.includes("VFW_REF_1") && deposit.body.html.includes("Squad (card, bank or transfer)"));
    assert.ok(deposit.key.startsWith("verifyflow-deposit-"));

    // 3. Order emails load the order and customer from the database.
    await customer.queueOrderEmail("order-1", "confirmed");
    const confirmed = sent.at(-1);
    assertBranded(confirmed.body, "order confirmed");
    assert.equal(confirmed.body.to[0], "buyer@example.com");
    assert.equal(confirmed.body.subject, "Order VF-ABC123 confirmed");
    assert.ok(confirmed.body.html.includes("$12.50") && confirmed.body.html.includes("YouTube Views &lt;Fast&gt;"));
    assert.ok(confirmed.body.html.includes("/account.html?panel=orders#panel-orders"));
    assert.ok(confirmed.key.startsWith("verifyflow-order-confirmed-"));
    assert.match(queries.at(-1).sql, /FROM vf_orders o JOIN vf_users u ON u\.id=o\.user_id WHERE o\.id=\$1/);
    assert.deepEqual(queries.at(-1).params, ["order-1"]);

    await customer.queueOrderEmail("order-1", "completed");
    const completed = sent.at(-1);
    assert.equal(completed.body.subject, "Your order VF-ABC123 is ready");
    assert.ok(completed.body.html.includes("only shown inside your account"), "codes and passwords are never emailed");
    await customer.queueOrderEmail("order-1", "completed");
    assert.equal(sent.at(-1).key, completed.key, "the same event always uses the same idempotency key");
    assert.equal(sent.at(-1).body.html, completed.body.html, "and the same content, so the email provider drops the duplicate");

    await customer.queueOrderEmail("order-1", "refunded");
    const refunded = sent.at(-1);
    assert.equal(refunded.body.subject, "Refund for order VF-ABC123");
    assert.ok(refunded.body.html.includes("$12.50") && /returned to your VerifyFlow wallet/.test(refunded.body.html));
    await customer.queueOrderEmail("order-1", "refunded", { refundMinor: 990 });
    assert.ok(sent.at(-1).body.html.includes("$9.90"), "an explicit refund amount is used when given");

    const before = sent.length;
    assert.equal(await customer.queueOrderEmail("order-1", "shipped"), null, "unknown order events are ignored");
    assert.equal(await customer.queueOrderEmail(null, "completed"), null);
    assert.equal(sent.length, before);

    // 4. A failing email provider never throws into checkout, payment or sign-in code.
    global.fetch = async () => new Response(JSON.stringify({ message: "down" }), { status: 500 });
    const originalError = console.error; const logged = [];
    console.error = (...args) => logged.push(args.join(" "));
    try {
      assert.equal(await customer.queueOrderEmail("order-1", "completed"), null);
      assert.equal(await customer.queueDepositEmail({ email: "buyer@example.com", wallet_amount_minor: 100, payment_reference: "R" }, "Crypto"), null);
    } finally { console.error = originalError; }
    assert.ok(logged.some(line => line.includes("[customer-email/order-completed]")), "failures are logged without customer data");
    assert.ok(!logged.some(line => line.includes("buyer@example.com")), "logs never contain the customer's email address");
    global.fetch = acceptingFetch;

    // 5. The owner can pause activity emails; security emails are always sent.
    process.env.VERIFYFLOW_ACTIVITY_EMAILS = "false";
    const paused = sent.length;
    await customer.queueOrderEmail("order-1", "confirmed");
    await customer.queueDepositEmail({ email: "buyer@example.com", wallet_amount_minor: 100, payment_reference: "R2" }, "Crypto");
    await customer.queueWelcomeEmail({ id: "user-2", email: "x@example.com" });
    assert.equal(sent.length, paused, "activity emails pause when VERIFYFLOW_ACTIVITY_EMAILS=false");
    await customer.queuePasswordChangedEmail({ id: "user-2", email: "x@example.com" });
    assert.equal(sent.length, paused + 1, "password-changed security notices are always sent");
    delete process.env.VERIFYFLOW_ACTIVITY_EMAILS;

    // 6. Not configured: nothing is attempted.
    process.env.RESEND_API_KEY = "";
    const unconfigured = sent.length;
    await customer.queueOrderEmail("order-1", "confirmed");
    await customer.queuePasswordChangedEmail({ id: "user-3", email: "y@example.com" });
    assert.equal(sent.length, unconfigured);
    process.env.RESEND_API_KEY = "re_test_secret";

    // 7. Every activity is wired in, after the database commit.
    assert.match(read("api-handlers/auth/verify-email.js"), /await client\.query\("COMMIT"\);\n\s*queueWelcomeEmail\(user\);/);
    assert.match(read("api-handlers/auth/reset-password.js"), /await client\.query\("COMMIT"\);\n\s*queuePasswordChangedEmail\(user\);/);
    assert.match(read("lib/squad-payment-service.js"), /if \(depositCredited\) \{\n\s*queueDepositEmail\(topup,/);
    assert.match(read("lib/nowpayments-apply.js"), /if \(depositCredited\) \{\n\s*queueDepositEmail\(topup, "Crypto"\);/);
    assert.match(read("api-handlers/orders/create.js"), /client\.release\(\);\n\s*\}\n\n\s*if \(!sandboxMode\) queueOrderEmail\(orderId, "confirmed"\);/);
    const fulfilment = read("lib/fulfilment.js");
    assert.ok((fulfilment.match(/queueOrderEmail\(orderId, "completed"\)/g) || []).length >= 3, "supplier completions email the customer");
    assert.ok((fulfilment.match(/queueOrderEmail\(orderId, "refunded"/g) || []).length >= 3, "automatic refunds email the customer");
    assert.match(fulfilment, /if \(state === "completed" && previousStatus && previousStatus !== "completed"\) queueOrderEmail/, "status refreshes email only on a real change");
    assert.equal((read("api-handlers/admin/fulfilment.js").match(/await client\.query\("COMMIT"\);\n\s*queueOrderEmail\(orderId, "completed"\);/g) || []).length, 2, "manual deliveries email the customer");
    assert.match(read("lib/business-email.js"), /if \(activated\.rowCount\) queueOrderEmail\(subscription\.order_id, "completed"\);/);
    for (const file of ["api-handlers/domains/purchase.js", "api-handlers/domains/renew.js", "api-handlers/domains/transfer.js"]) {
      const source = read(file);
      assert.ok(source.includes('queueOrderEmail(orderId,"confirmed")') && source.includes('queueOrderEmail(orderId,"refunded"'), file + " emails confirmations and refunds");
    }

    // 8. The logo is a small PNG that email apps on other domains may load.
    const logo = fs.readFileSync(path.join(__dirname, "../assets/email/verifyflow-logo.png"));
    assert.deepEqual([...logo.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "logo is a PNG (email apps do not show SVG)");
    assert.ok(logo.length < 20000, "logo stays small");
    const vercel = JSON.parse(read("vercel.json"));
    const rule = source => vercel.headers.find(entry => entry.source === source);
    assert.equal(rule("/assets/email/(.*)").headers.find(h => h.key === "Cross-Origin-Resource-Policy").value, "cross-origin");
    assert.equal(rule("/((?!assets/email/).*)").headers.find(h => h.key === "Cross-Origin-Resource-Policy").value, "same-origin");
    assert.ok(!rule("/(.*)").headers.some(h => h.key === "Cross-Origin-Resource-Policy"), "only one CORP value applies to each path");
  } finally {
    global.fetch = saved.fetch;
    for (const [key, value] of [["RESEND_API_KEY", saved.key], ["VERIFYFLOW_EMAIL_FROM", saved.from], ["PUBLIC_APP_URL", saved.url], ["VERIFYFLOW_ACTIVITY_EMAILS", saved.flag]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
  console.log("Customer email tests passed (branded layout with logo, escaping, plain text, welcome, security, deposit and order emails, one email per event, never blocks checkout).");
})().catch(error => { console.error(error); process.exit(1); });
