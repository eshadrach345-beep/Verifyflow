"use strict";

const assert = require("node:assert/strict");

async function main() {
  process.env.CLOUDZY_API_TOKEN = "hpt_test_token";
  process.env.CLOUDZY_API_BASE_URL = "https://dash.cloudzy.com/api";
  const calls = [];
  let autoRenew = false;
  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    let payload;
    if (String(url).endsWith("/pricing/catalog")) {
      payload = { data: {
        plans: [
          { id: "plan-win", slug: "windows-4gb", name: "Windows 4 GB", cpuCores: 2, memoryMb: 4096, diskGb: 80, bandwidthTb: 4 },
          { id: "plan-small", slug: "small", name: "Small", cpuCores: 1, memoryMb: 512, diskGb: 10 }
        ],
        prices: [
          { planId: "plan-win", billingCycle: "monthly", regionId: "", monthlyEquivCents: 1200, currency: "USD", inStock: true },
          { planId: "plan-small", billingCycle: "monthly", regionId: "", monthlyEquivCents: 400, currency: "USD", inStock: true }
        ]
      } };
    } else if (String(url).endsWith("/regions")) {
      payload = { data: [{ id: "us-east-1", name: "US East", isActive: true }] };
    } else if (String(url).endsWith("/os-templates")) {
      payload = { data: [
        { id: "win-2022", name: "Windows Server 2022", family: "windows", minRamMb: 2048, minDiskGb: 50 },
        { id: "ubuntu", name: "Ubuntu 24.04", family: "linux" }
      ] };
    } else if (String(url).endsWith("/pricing/quote")) {
      payload = { data: { grandTotalCents: 1500, subtotalMonthlyCents: 1500, currency: "USD" } };
    } else if (String(url).endsWith("/services") && options.method === "POST") {
      payload = { data: { id: "server-123", state: "provisioning" } };
    } else if (String(url).endsWith("/services/server-123") && options.method === "PATCH") {
      autoRenew = JSON.parse(options.body).autoRenew;
      payload = { data: { id: "server-123", state: "active", autoRenew } };
    } else {
      payload = { data: { id: "server-123", state: "active", ipAddress: "192.0.2.10", autoRenew, nextRenewalAt: "2026-12-22T00:00:00.000Z" } };
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const cloudzy = require("../lib/cloudzy");
    assert.equal(cloudzy.apiBase(), "https://dash.cloudzy.com/api/v1");
    const catalog = await cloudzy.getRdpCatalog();
    assert.equal(catalog.plans.length, 1);
    assert.equal(catalog.plans[0].id, "plan-win");
    assert.equal(catalog.plans[0].priceCents, 1200);
    assert.equal(catalog.regions[0].id, "us-east-1");
    assert.equal(catalog.plans[0].osTemplates[0].id, "win-2022");

    const quote = await cloudzy.quotePlan({ planId: "plan-win", region: "us-east-1", billingCycle: "monthly" });
    assert.equal(quote.grandTotalCents, 1500);
    const created = await cloudzy.createServer({
      planId: "plan-win", region: "us-east-1", hostname: "vf-test",
      osTemplateId: "win-2022", billingCycle: "monthly"
    }, "vf-idempotency-test");
    assert.equal(cloudzy.extractServerId(created), "server-123");
    const createCall = calls.find(call => call.url.endsWith("/services"));
    assert.equal(createCall.options.headers.Authorization, "Bearer hpt_test_token");
    assert.equal(createCall.options.headers["Idempotency-Key"], "vf-idempotency-test");
    assert.equal(JSON.parse(createCall.options.body).osTemplateId, "win-2022");
    assert.equal(cloudzy.extractIpAddress({ ipAddress: "192.0.2.10" }), "192.0.2.10");
    assert.equal(cloudzy.extractPassword({ password: "sample" }), "sample");
    const server = await cloudzy.getServer("server-123");
    assert.equal(cloudzy.extractNextRenewalAt(server), "2026-12-22T00:00:00.000Z");
    assert.equal(cloudzy.extractAutoRenew(server), false);
    await cloudzy.updateServer("server-123", { autoRenew: true });
    assert.equal(autoRenew, true);
    const updateCall = calls.find(call => call.options.method === "PATCH");
    assert.equal(updateCall.options.headers.Authorization, "Bearer hpt_test_token");
    assert.deepEqual(JSON.parse(updateCall.options.body), { autoRenew: true });
    await assert.rejects(
      () => cloudzy.quotePlan({ planId: "p", region: "r", billingCycle: "fortnightly" }),
      error => error.code === "CLOUDZY_INVALID_BILLING_CYCLE"
    );
    console.log("Cloudzy API tests passed.");
  } finally {
    global.fetch = originalFetch;
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
