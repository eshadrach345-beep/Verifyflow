"use strict";

const assert = require("node:assert/strict");
const cloudzy = require("../lib/cloudzy-developer");

async function main() {
  const calls = [];
  const apps = Array.from({ length: 1001 }, (_, index) => ({ id: "app-" + index, name: "application-" + index }));
  const payloads = {
    products: { code: "OKAY", data: { products: [{ id: "plan-1" }] } },
    applications: { code: "OKAY", data: { applications: apps, total: apps.length } },
    regions: { code: "OKAY", data: [{ id: "us-east", name: "US East" }] },
    operatingSystems: { code: "OKAY", data: { operatingSystems: [{ id: "ubuntu-24", name: "Ubuntu 24.04" }] } }
  };
  const fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const resource = Object.keys(cloudzy.RESOURCE_PATHS).find(key => String(url).endsWith(cloudzy.RESOURCE_PATHS[key]));
    return new Response(JSON.stringify(payloads[resource]), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const env = {
    CLOUDZY_DEVELOPER_API_TOKEN: "developer-token-fixture",
    CLOUDZY_DEVELOPER_API_BASE_URL: "https://api.cloudzy.com/developers"
  };
  const catalogue = await cloudzy.getCatalogue({ env, fetch });
  assert.equal(catalogue.applications.length, 1001);
  assert.equal(catalogue.counts.applications, 1001);
  assert.equal(catalogue.complete, true);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.options.headers["API-Token"] === env.CLOUDZY_DEVELOPER_API_TOKEN));
  assert.ok(calls.some(call => call.url === "https://api.cloudzy.com/developers/v1/applications"));

  assert.equal(cloudzy.appInstallEnabled(env), false, "new Developer API catalogue must not use the old provisioning route without confirmation");
  assert.equal(cloudzy.appInstallEnabled({}), true, "legacy OCA installs keep their existing route");
  assert.equal(cloudzy.appInstallEnabled({ CLOUDZY_DEVELOPER_API_TOKEN: "x", CLOUDZY_DEVELOPER_APP_PROVISIONING_CONFIRMED: "true" }), true);
  await assert.rejects(
    () => cloudzy.list("applications", { env: {}, fetch }),
    error => error.code === "CLOUDZY_DEVELOPER_NOT_CONFIGURED"
  );
  await assert.rejects(
    () => cloudzy.list("applications", {
      env,
      fetch: async () => new Response(JSON.stringify({ code: "OKAY", data: { applications: [{ id: 1 }], total: 1001 } }), { status: 200 })
    }),
    error => error.code === "CLOUDZY_DEVELOPER_CATALOG_INCOMPLETE"
  );
  await assert.rejects(
    () => cloudzy.list("applications", {
      env,
      fetch: async () => new Response(JSON.stringify({ code: "FAILED", detail: "Unauthorized", data: {} }), { status: 401 })
    }),
    error => error.code === "CLOUDZY_DEVELOPER_HTTP_401"
  );
  console.log("Cloudzy Developer API tests passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
