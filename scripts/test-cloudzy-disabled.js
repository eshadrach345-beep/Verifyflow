"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");

const read = path => fs.readFileSync(path, "utf8");
const catalog = read("api-handlers/cloudzy/catalog.js");
const quote = read("api-handlers/cloudzy/quote.js");
const app = read("api-handlers/cloudzy/app.js");
const orders = read("api-handlers/orders/create.js");
const fulfilment = read("lib/fulfilment.js");
const renewal = read("api-handlers/orders/rdp-renewal.js");
const cron = read("api-handlers/cron/cloudzy-renewals.js");
const lifecycle = read("api-handlers/admin/cloudzy-lifecycle-test.js");
const readiness = read("lib/launch-readiness.js");
const dashboard = read("dashboard.html");
const checkout = read("dashboard-checkout.js");
const panel = read("panel-shell.js");
const adminSuppliers = read("api-handlers/admin/suppliers.js");
const vercel = JSON.parse(read("vercel.json"));

for (const source of [catalog, quote, app, orders, fulfilment, renewal, cron, lifecycle]) {
  assert.ok(source.includes("VERIFYFLOW_CLOUDZY_ENABLED"), "Every Cloudzy entry point must require explicit opt-in");
}
assert.match(catalog,/items\s*:\s*\[\]/,"Disabled Cloudzy catalogue must not expose RDP plans");
assert.doesNotMatch(catalog,/getCloudzyCatalog|CLOUDZY_TOKEN/,"Disabled Cloudzy catalogue must not contact or depend on the retired supplier");
assert.ok(orders.includes("Cloud server and RDP services are not currently offered"), "Direct RDP checkout must be rejected");
assert.ok(fulfilment.includes("env.VERIFYFLOW_CLOUDZY_ENABLED === \"true\""), "Cloudzy fulfilment must remain disabled without explicit opt-in");
assert.ok(renewal.includes("VERIFYFLOW_CLOUDZY_ENABLED"), "Customer renewal controls must be disabled");
assert.ok(cron.includes("VERIFYFLOW_CLOUDZY_ENABLED"), "Scheduled renewals must be disabled");
assert.ok(lifecycle.includes("VERIFYFLOW_CLOUDZY_ENABLED"), "Admin lifecycle test must be disabled");
assert.ok(readiness.includes("if (isTrue(env.VERIFYFLOW_CLOUDZY_ENABLED))"), "Cloudzy readiness checks must be optional when service is not offered");
assert.ok(!dashboard.includes('data-menu-category="rdp"'));
assert.ok(!dashboard.includes('data-catalog-tab="rdp"'));
assert.ok(!dashboard.includes('rdp:"Cloud Servers & Apps"'));
assert.ok(!checkout.includes("await Promise.all([loadMarketingCatalogue(), loadCloudzyCatalogue()])"));
assert.ok(!panel.includes("category=rdp"));
assert.ok(!adminSuppliers.includes("readCloudzy"));
assert.ok(!(vercel.crons || []).some(job => String(job.path || "").includes("cloudzy")));
console.log("Cloudzy disabled-by-default launch safeguards passed.");
