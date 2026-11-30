"use strict";
// VoidMob read calls retry once on a transient failure; purchases are never retried.
const assert = require("node:assert/strict");
process.env.VOIDMOB_API_KEY = "test-key";
const voidmob = require("../lib/voidmob");
const calls = [];
let mode = "get-flaky";
global.fetch = async (url, init) => {
  calls.push(init.method);
  if (mode === "get-flaky" && calls.length === 1) { const e = new Error("aborted"); e.name = "AbortError"; throw e; }
  if (mode === "post-down") { const e = new Error("aborted"); e.name = "AbortError"; throw e; }
  return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: { services: [{ id: "a1", available: true }] } }) };
};
(async () => {
  const services = await voidmob.getServices("us", { timeoutMs: 50 });
  assert.equal(services.length, 1, "a GET that times out once must succeed on retry");
  assert.deepEqual(calls, ["GET", "GET"]);
  calls.length = 0; mode = "post-down";
  await assert.rejects(voidmob.createRental({ serviceId: "a1", country: "us", duration: "7D", maxPriceCents: 500 }, "vf-order-x"), { code: "VOIDMOB_TIMEOUT" });
  assert.deepEqual(calls, ["POST"], "a purchase must never be retried automatically");
  calls.length = 0; mode = "get-flaky";
  await assert.rejects(voidmob.getServices("us", { timeoutMs: 50, retries: 0 }), { code: "VOIDMOB_TIMEOUT" });
  assert.deepEqual(calls, ["GET"], "catalogue calls can opt out of retries");
  console.log("VoidMob resilience tests passed (one safe read retry, purchases never retried).");
})().catch(error => { console.error(error); process.exit(1); });
