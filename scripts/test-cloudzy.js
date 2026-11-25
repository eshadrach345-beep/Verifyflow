"use strict";

const assert = require("node:assert/strict");

async function main() {
  process.env.CLOUDZY_TOKEN = "hpt_test_token";
  process.env.CLOUDZY_URL = "https://dash.cloudzy.com/api";
  const calls = [];
  let autoRenew = false;
  let appTotal = null;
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
          { planId: "plan-small", billingCycle: "annually", regionId: "", monthlyEquivCents: 350, currency: "USD", inStock: true },
          { planId: "plan-win", billingCycle: "hourly", regionId: "", monthlyEquivCents: 1300, currency: "USD", inStock: true },
          { planId: "plan-win", billingCycle: "daily", regionId: "", monthlyEquivCents: 1250, currency: "USD", inStock: true },
          { planId: "plan-win", billingCycle: "weekly", regionId: "", monthlyEquivCents: 1225, currency: "USD", inStock: true },
          { planId: "plan-win", billingCycle: "quarterly", regionId: "", monthlyEquivCents: 1200, currency: "USD", inStock: false },
          { planId: "plan-win", billingCycle: "semi-annually", regionId: "", monthlyEquivCents: 1180, currency: "USD", inStock: true },
          { planId: "plan-win", billingCycle: "annually", regionId: "", monthlyEquivCents: 1150, currency: "USD", inStock: true }
        ]
      } };
    } else if (String(url).endsWith("/ocas")) {
      payload = { data: {
        items: [
          { name: "wordpress", displayName: "WordPress", category: "CMS", description: "Website CMS", minRamMb: 1024, minVcpu: 1, supportedOsIds: ["ubuntu"], enabled: true },
          { name: "disabled-app", displayName: "Disabled", enabled: false }
        ],
        ...(appTotal == null ? {} : { total: appTotal })
      } };
    } else if (String(url).endsWith("/ocas/wordpress")) {
      payload = { data: {
        name: "wordpress", displayName: "WordPress", category: "CMS",
        supportedOsIds: ["ubuntu"],
        manifest: { params: [
          { name: "adminPassword", label: "Administrator password", type: "password", required: true },
          { name: "siteTitle", label: "Site title", type: "text", required: false }
        ] }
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
    } else if (String(url).includes("/plan-capacity?")) {
      payload = { data: { capacityKnown: true, available: true } };
    } else if (String(url).endsWith("/services") && options.method === "GET") {
      payload = { data: [{ id: "server-123", hostname: "vf-test" }] };
    } else if (String(url).endsWith("/services/server-123") && options.method === "DELETE") {
      payload = { data: { id: "server-123", deleted: true } };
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
    process.env.CLOUDZY_API_BASE_URL = "https://api.cloudzy.example/api";
    assert.equal(cloudzy.apiBase(), "https://api.cloudzy.example/api/v1", "the canonical unified API base URL must take precedence");
    delete process.env.CLOUDZY_API_BASE_URL;
    const catalog = await cloudzy.getRdpCatalog();
    assert.equal(catalog.plans.length, 2, "both Windows and Linux-compatible VPS plans should be listed");
    assert.equal(catalog.plans[0].id, "plan-win");
    assert.equal(catalog.plans[0].priceCents, 1200);
    assert.equal(catalog.regions[0].id, "us-east-1");
    assert.equal(catalog.plans.find(plan => plan.id === "plan-win").osTemplates[0].id, "win-2022");
    assert.equal(catalog.plans.find(plan => plan.id === "plan-small").osTemplates[0].id, "ubuntu");
    assert.equal(catalog.plans.find(plan => plan.id === "plan-small").billingCycles.find(cycle => cycle.billingCycle === "annually").available, true);
    assert.equal(catalog.plans.find(plan => plan.id === "plan-small").billingCycles.find(cycle => cycle.billingCycle === "monthly").available, false);
    assert.equal(catalog.plans.find(plan => plan.id === "plan-win").billingCycles.find(cycle => cycle.billingCycle === "quarterly").available, false);
    assert.equal(catalog.apps.length, 1);
    assert.equal(catalog.apps[0].name, "wordpress");
    assert.equal(catalog.appCatalogReturned, 2);
    assert.equal(catalog.appCatalogComplete, false, "a catalogue without a supplier total must never be marked complete");
    assert.equal(catalog.appCatalogTotal, null, "unknown supplier totals must remain unknown");
    appTotal = 10;
    const partialApps = await cloudzy.getRdpCatalog();
    assert.equal(partialApps.appCatalogComplete, false);
    assert.equal(partialApps.appCatalogTotal, 10, "an explicit larger supplier total proves that this response is incomplete");
    appTotal = 2;
    const completeApps = await cloudzy.getRdpCatalog();
    assert.equal(completeApps.appCatalogComplete, true, "a response matching an explicit supplier total may be marked complete");
    const app = await cloudzy.getCloudzyApp("wordpress");
    assert.equal(app.manifest.params[0].name, "adminPassword");
    assert.deepEqual(cloudzy.validateCloudzyAppParameters(app, { adminPassword: "safe-test-value" }), { adminPassword: "safe-test-value" });
    assert.throws(() => cloudzy.validateCloudzyAppParameters(app, {}), error => error.code === "CLOUDZY_APP_PARAMETER_REQUIRED");
    assert.throws(() => cloudzy.validateCloudzyAppParameters(app, { unknown: "x" }), error => error.code === "CLOUDZY_INVALID_APP_PARAMETER");

    const quote = await cloudzy.quotePlan({ planId: "plan-win", region: "us-east-1", billingCycle: "monthly" });
    const annualQuote = await cloudzy.quotePlan({ planId: "plan-small", region: "us-east-1", billingCycle: "annually" });
    assert.equal(annualQuote.grandTotalCents, 1500);
    assert.equal(quote.grandTotalCents, 1500);
    assert.deepEqual(quote.availability, { capacityKnown: true, available: true });
    assert.equal(catalog.appCatalogSource, "cloudzy_unified_api");
    assert.deepEqual([...cloudzy.BILLING_CYCLES], ["hourly","daily","weekly","monthly","quarterly","semi-annually","annually"]);
    const created = await cloudzy.createServer({
      planId: "plan-win", region: "us-east-1", hostname: "vf-test",
      osTemplateId: "win-2022", billingCycle: "monthly",
      applicationName: "WordPress display name is intentionally ignored", applicationId: "wordpress", applicationParams: { adminPassword: "safe-test-value" }
    }, "vf-idempotency-test");
    assert.equal(cloudzy.extractServerId(created), "server-123");
    const createCall = calls.find(call => call.url.endsWith("/services"));
    assert.equal(createCall.options.headers.Authorization, "Bearer hpt_test_token");
    assert.equal(createCall.options.headers["Idempotency-Key"], "vf-idempotency-test");
    assert.equal(JSON.parse(createCall.options.body).osTemplateId, "win-2022");
    assert.equal(createCall.url, "https://dash.cloudzy.com/api/v1/services");
    assert.deepEqual(JSON.parse(createCall.options.body).config, { ocaName: "wordpress", ocaParams: { adminPassword: "safe-test-value" } });
    assert.equal(cloudzy.extractIpAddress({ ipAddress: "192.0.2.10" }), "192.0.2.10");
    assert.equal(cloudzy.extractPassword({ password: "sample" }), "sample");
    const listedServers = await cloudzy.listServers();
    assert.equal(listedServers[0].hostname, "vf-test");
    const deleted = await cloudzy.deleteServer("server-123");
    assert.equal(deleted.deleted, true);
    assert.ok(calls.some(call => call.url.endsWith("/services/server-123") && call.options.method === "DELETE"));
    const server = await cloudzy.getServer("server-123");
    assert.equal(cloudzy.extractNextRenewalAt(server), "2026-12-22T00:00:00.000Z");
    assert.equal(cloudzy.extractAutoRenew(server), false);
    await cloudzy.updateServer("server-123", { autoRenew: true });
    assert.equal(autoRenew, true);
    const updateCall = calls.find(call => call.options.method === "PATCH");
    assert.equal(updateCall.options.headers.Authorization, "Bearer hpt_test_token");
    assert.deepEqual(JSON.parse(updateCall.options.body), { autoRenew: true });
    // Linux, Windows and app installs all use the same /services create endpoint.
    const linuxCreated = await cloudzy.createServer({
      planId: "plan-small", region: "us-east-1", hostname: "vf-linux",
      osTemplateId: "ubuntu", billingCycle: "hourly"
    }, "vf-linux-idempotency");
    assert.equal(cloudzy.extractServerId(linuxCreated), "server-123");
    const serverCreates = calls.filter(call => call.url.endsWith("/services") && call.options.method === "POST");
    assert.equal(serverCreates.length, 2);
    assert.equal(JSON.parse(serverCreates[1].options.body).osTemplateId, "ubuntu");
    assert.equal(typeof cloudzy.powerServer, "function");
    assert.equal(typeof cloudzy.rebuildServer, "function");
    assert.equal(typeof cloudzy.resizeServer, "function");
    assert.equal(typeof cloudzy.listSnapshots, "function");
    assert.equal(typeof cloudzy.listFirewallRules, "function");
    assert.equal(typeof cloudzy.listReservedIps, "function");
    await cloudzy.restoreSnapshot("server-123", "snapshot-123");
    assert.ok(calls.at(-1).url.endsWith("/services/server-123/snapshots/snapshot-123/restore?confirm=true"));
    assert.ok(calls.every(call => call.options.headers.Authorization === "Bearer hpt_test_token"));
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
