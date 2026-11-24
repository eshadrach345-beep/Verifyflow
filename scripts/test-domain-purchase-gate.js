"use strict";

const assert = require("node:assert/strict");

async function main() {
  process.env.VERCEL_ENV = "production";
  process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = "false";

  const handler = require("../api-handlers/domains/purchase");
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = String(body || ""); }
  };

  await handler({ method: "POST", headers: {} }, res);

  assert.equal(res.statusCode, 503);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, false);
  assert.match(body.error, /temporarily paused/i);
  console.log("NameSilo domain purchase gate test passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
