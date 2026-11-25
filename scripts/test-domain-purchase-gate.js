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

  for (const [name, route] of [
    ["transfer", "../api-handlers/domains/transfer"],
    ["renew", "../api-handlers/domains/renew"]
  ]) {
    const handler = require(route);
    const lockedResponse = {
      statusCode: 200,
      headers: {},
      setHeader(key, value) { this.headers[key] = value; },
      end(body) { this.body = String(body || ""); }
    };
    await handler({ method: "POST", headers: {} }, lockedResponse);
    assert.equal(lockedResponse.statusCode, 503, name + " endpoint must respect the global live-orders lock");
    const payload = JSON.parse(lockedResponse.body);
    assert.equal(payload.ok, false);
    assert.match(payload.error, /temporarily paused/i);
  }
  console.log("NameSilo registration, transfer and renewal purchase gate tests passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
