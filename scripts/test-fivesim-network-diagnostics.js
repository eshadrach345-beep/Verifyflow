"use strict";

const assert = require("node:assert/strict");

process.env.FIVESIM_API_KEY = "unit-test-token";
const originalFetch = global.fetch;
let capturedRequest = null;

global.fetch = async (url, options) => {
  capturedRequest = { url: String(url), headers: options.headers };
  const cause = Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
  throw Object.assign(new TypeError("fetch failed"), { cause });
};

(async () => {
  const fivesim = require("../lib/fivesim");
  await assert.rejects(
    fivesim.request("/user/profile"),
    error => error.code === "FIVESIM_NETWORK_ERROR_ECONNRESET"
  );
  assert.equal(capturedRequest.url, "https://5sim.net/v1/user/profile");
  assert.equal(capturedRequest.headers["User-Agent"], "VerifyFlow/1.0 (+https://verifyflow.us.ci)");
  assert.equal(capturedRequest.headers.Authorization, "Bearer unit-test-token");
  console.log("FiveSIM network diagnostics passed.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  global.fetch = originalFetch;
});
