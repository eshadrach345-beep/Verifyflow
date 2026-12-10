"use strict";
// Reseller API (standard SMM "API v2"): key handling, services, add, status, balance.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const api = require("../lib/reseller-api");
const handler = require("../api-handlers/reseller-v2");

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "r@example.com", full_name: "Reseller" };
const KEY = api.newApiKey();
const orders = [
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", public_id: "501", status: "processing", total_minor: 90, updated_at: new Date(), metadata: { fulfilment: { serviceData: { status: "In progress", remains: 157, startCount: 3572 } } } },
  { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", public_id: "502", status: "refunded", total_minor: 120, updated_at: new Date(), metadata: {} },
];
const db = {
  async query(sql, p = []) {
    const q = String(sql);
    if (q.startsWith("SELECT balance_minor")) return { rows: [{ balance_minor: 10084 }] };
    if (q.startsWith("SELECT public_id, platform")) return { rows: [{ public_id: "7", platform: "Instagram", product_name: "Followers [Real]", min_quantity: 50, max_quantity: 10000, retail_rate_minor_per_1000: 90 }] };
    if (q.startsWith("SELECT id FROM vf_smm_products WHERE public_id")) return p[0] === 7 ? { rowCount: 1, rows: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] } : { rowCount: 0, rows: [] };
    if (q.startsWith("SELECT billing_country")) return { rows: [{ billing_country: "Ghana" }] };
    if (q.startsWith("SELECT public_id FROM vf_orders WHERE id")) return { rows: [{ public_id: "503" }] };
    if (q.startsWith("SELECT id, public_id, status")) return { rows: orders.filter(o => p[1].includes(o.public_id)).map(o => ({ ...o })) };
    throw new Error("unexpected " + q.slice(0, 60));
  }
};
const call = async (params, extra = {}) => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(t) { this.body = JSON.parse(t); } };
  await handler({ method: "POST", url: "/api/v2", headers: {}, body: params }, res, {
    pool: db, skipRateLimit: true, skipRefresh: true,
    userForKey: async (_db, key) => key === KEY ? USER : null, ...extra
  });
  return res.body;
};

(async () => {
  // Keys: random, prefixed, stored only as a hash.
  assert.match(KEY, /^vfk_[a-f0-9]{48}$/);
  assert.notEqual(api.newApiKey(), KEY);
  assert.equal(api.hashApiKey(KEY).length, 64);
  assert.equal(api.validKeyShape("vfk_short"), false);

  assert.deepEqual(await call({ key: "wrong", action: "balance" }), { error: "Invalid API key" });
  assert.deepEqual(await call({ key: KEY, action: "balance" }), { balance: "100.84", currency: "USD" });

  const services = await call({ key: KEY, action: "services" });
  assert.deepEqual(services[0], { service: 7, name: "Followers [Real]", type: "Default", category: "Instagram", rate: "0.7650", min: "50", max: "10000", refill: false, cancel: false });

  // 15% reseller discount, never below the supplier's cost.
  assert.equal(api.resellerDiscountPercent({}), 15);
  assert.equal(api.resellerPriceCents(1000, 500, {}), 850);
  assert.equal(api.resellerPriceCents(1000, 900, {}), 900, "never below cost");
  assert.equal(api.resellerPriceCents(1000, 0, { VERIFYFLOW_RESELLER_DISCOUNT_PERCENT: "20" }), 800);
  assert.match(fs.readFileSync(path.join(__dirname, "../api-handlers/orders/create.js"), "utf8"), /deps\.apiUser\s*\? require\("\.\.\/\.\.\/lib\/reseller-api"\)\.resellerPriceCents/);

  // add: goes through the normal checkout as the API user, with their last billing country.
  let checkoutBody = null, checkoutUser = null;
  const createHandler = async (req, res, deps) => {
    checkoutBody = req.body; checkoutUser = deps.apiUser;
    res.statusCode = 200; res.end(JSON.stringify({ ok: true, walletPaid: true, orderId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }));
  };
  assert.deepEqual(await call({ key: KEY, action: "add", service: "7", link: "https://instagram.com/x", quantity: "1000" }, { createHandler }), { order: 503 });
  assert.equal(checkoutUser.id, USER.id);
  assert.equal(checkoutBody.productType, "smm_service");
  assert.equal(checkoutBody.quantity, 1000);
  assert.equal(checkoutBody.billingCountry, "Ghana");
  assert.equal(checkoutBody.paymentMethod, "wallet");
  assert.deepEqual(await call({ key: KEY, action: "add", service: "99", link: "https://x.co", quantity: "10" }, { createHandler }), { error: "Incorrect service ID" });
  const poor = async (req, res) => { res.statusCode = 402; res.end(JSON.stringify({ ok: false, error: "Your wallet balance is too low." })); };
  assert.deepEqual(await call({ key: KEY, action: "add", service: "7", link: "https://instagram.com/x", quantity: "1000" }, { createHandler: poor }), { error: "Not enough funds on balance" });

  // status: single and multiple, in the panel format.
  assert.deepEqual(await call({ key: KEY, action: "status", order: "501" }), { charge: "0.90", start_count: "3572", status: "In progress", remains: "157", currency: "USD" });
  const many = await call({ key: KEY, action: "status", orders: "501,502,999" });
  assert.equal(many["502"].status, "Canceled");
  assert.deepEqual(many["999"], { error: "Incorrect order ID" });
  assert.deepEqual(await call({ key: KEY, action: "nope" }), { error: "Incorrect action" });

  // Wiring: checkout accepts the API user; routes, account panel, docs and schema exist.
  assert.match(fs.readFileSync(path.join(__dirname, "../api-handlers/orders/create.js"), "utf8"), /const user = deps\.apiUser \|\| await getSessionUser\(req\);/);
  const router = fs.readFileSync(path.join(__dirname, "../api/index.js"), "utf8");
  assert.match(router, /"v2": require\("\.\.\/api-handlers\/reseller-v2"\)/);
  assert.match(router, /"account\/api-key": require/);
  assert.match(fs.readFileSync(path.join(__dirname, "../account.html"), "utf8"), /id="panel-api"/);
  const docs = fs.readFileSync(path.join(__dirname, "../api-docs.html"), "utf8");
  assert.match(docs, /https:\/\/www\.verifyflow\.live\/api\/v2/);
  assert.ok(!docs.includes("{{"), "docs examples are plain JSON");
  assert.equal(require("../lib/reseller-schema").SQL, fs.readFileSync(path.join(__dirname, "../db/migrations/043_reseller_api.sql"), "utf8"));
  const deposit = fs.readFileSync(path.join(__dirname, "../api-handlers/wallet/deposit.js"), "utf8");
  assert.match(deposit, /RESELLER_MIN_DEPOSIT_MINOR=1500/);
  assert.match(deposit, /walletAmountMinor<RESELLER_MIN_DEPOSIT_MINOR&&await hasActiveApiKey\(user\.id\)/, "resellers top up at least $15");
  const keySource = fs.readFileSync(path.join(__dirname, "../api-handlers/account/api-key.js"), "utf8");
  assert.match(keySource, /RESELLER_KEY_MIN_BALANCE_MINOR = 1500/);
  assert.match(keySource, /balance_minor \|\| 0\) < RESELLER_KEY_MIN_BALANCE_MINOR/, "a new key needs $15 in the wallet");
  console.log("Reseller API tests passed (keys, services, add, status, balance).");
})().catch(error => { console.error(error); process.exit(1); });
