"use strict";
const assert = require("assert");
process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
process.env.RESEND_API_KEY = "re_test"; process.env.VERIFYFLOW_EMAIL_FROM = "VerifyFlow <hello@verifyflow.live>";
process.env.PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || "https://www.verifyflow.live";
process.env.VERIFYFLOW_PUBLIC_HOSTS = process.env.VERIFYFLOW_PUBLIC_HOSTS || "www.verifyflow.live";
const ob = require("../lib/onboarding-emails");

// Unsubscribe links are signed per customer
const t = ob.unsubscribeToken("42");
assert.ok(ob.validUnsubscribe("42", t));
assert.ok(!ob.validUnsubscribe("43", t));
assert.ok(!ob.validUnsubscribe("42", "x".repeat(32)));

// Every optional email has an unsubscribe link and a real call to action
for (const step of ["fund", "first_order", "help", "reseller"]) {
  const c = ob.content(step, { id: "42", full_name: "Ada Obi", email: "a@b.c" });
  assert.ok(c.subject && c.body.cta.url, step + " has a subject and a button");
  assert.ok(c.body.note.includes("/api/email/unsubscribe?u=42&t="), step + " can be unsubscribed");
  assert.ok(c.body.greeting.startsWith("Hi Ada"), step + " greets by first name");
}
assert.ok(ob.content("fund", { id: "1" }).body.paragraphs[0].includes("$1"));
assert.ok(ob.content("reseller", { id: "1" }).body.cta.url.endsWith("/resellers"));

// Steps never repeat: each query excludes customers who already got that step, and optional ones skip unsubscribed customers
for (const [step, sql] of Object.entries(ob.QUERIES)) {
  assert.ok(sql.includes("d.step='" + step + "'"), step + " is sent once");
  if (step !== "verify") assert.ok(sql.includes("vf_email_prefs"), step + " respects unsubscribe");
}

// Sending: a claimed step is sent once; a failed send is released so it can be tried again
(async () => {
  const sent = [];
  const drips = new Set();
  const pool = { query: async (sql, params = []) => {
    if (/CREATE TABLE/.test(sql)) return { rows: [] };
    if (/^SELECT u\.id/.test(sql)) return { rows: sql.includes("'fund'") && !sql.includes("'first_order'") ? [{ id: "7", email: "c@d.e", full_name: "Chi" }] : [] };
    if (/INSERT INTO vf_email_drips/.test(sql)) { const k = params.join(":"); if (drips.has(k)) return { rowCount: 0 }; drips.add(k); return { rowCount: 1 }; }
    if (/DELETE FROM vf_email_drips/.test(sql)) { drips.delete(params.join(":")); return { rowCount: 1 }; }
    return { rows: [], rowCount: 0 };
  } };
  const mail = require("../lib/email");
  const orig = mail.sendTransactionalEmail;
  mail.sendTransactionalEmail = async (m) => { sent.push(m); return { id: "x" }; };
  const r1 = await ob.sendOnboardingEmails({ pool });
  const r2 = await ob.sendOnboardingEmails({ pool });
  assert.strictEqual(r1.sent, 1); assert.strictEqual(r2.sent, 0, "not sent twice");
  assert.ok(sent[0].subject.includes("$1") && sent[0].html.includes("Unsubscribe"));
  mail.sendTransactionalEmail = async () => { throw Object.assign(new Error("down"), { code: "EMAIL_DOWN" }); };
  drips.clear();
  const r3 = await ob.sendOnboardingEmails({ pool });
  assert.strictEqual(r3.errors, 1); assert.ok(!drips.has("7:fund"), "released after a failed send");
  mail.sendTransactionalEmail = orig;
  console.log("Onboarding email tests passed.");
})().catch((e) => { console.error(e); process.exit(1); });
