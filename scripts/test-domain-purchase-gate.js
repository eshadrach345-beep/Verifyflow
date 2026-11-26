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
  const namesilo = require("../lib/namesilo");
  const transferSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/domains/transfer.js"), "utf8");
  const renewalSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/domains/renew.js"), "utf8");
  const purchaseSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../api-handlers/domains/purchase.js"), "utf8");
  assert.ok(transferSource.includes("namesilo.isOutcomeUnknown(error)"), "transfer must preserve uncertain supplier outcomes without refund/retry");
  assert.ok(renewalSource.includes("namesilo.isOutcomeUnknown(error)"), "renewal must preserve uncertain supplier outcomes without refund/retry");
  assert.ok(purchaseSource.includes("namesilo.isOutcomeUnknown(error)"), "registration must share the supplier outcome classifier");
  assert.match(transferSource, /provider,verified_at\) VALUES \(\$1,\$2,'USD',\$3,'paid','wallet',NOW\(\)\)/);
  assert.match(renewalSource, /provider,verified_at\) VALUES \(\$1,\$2,'USD',\$3,'paid','wallet',NOW\(\)\)/);
  assert.match(purchaseSource, /provider,verified_at\) VALUES \(\$1,\$2,'USD',\$3,'paid','wallet',NOW\(\)\)/);
  assert.equal(namesilo.isOutcomeUnknown({ code: "NAMESILO_500", providerCode: 500, outcomeUnknown: true }), true);
  assert.equal(namesilo.isOutcomeUnknown({ code: "NAMESILO_400", providerCode: 400, outcomeUnknown: false }), false);
  console.log("NameSilo registration, transfer and renewal purchase gate and recovery tests passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
