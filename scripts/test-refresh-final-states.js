"use strict";
// A failed or refunded order must never be reopened or completed by a later supplier refresh.
const assert = require("node:assert/strict");
const path = require("node:path");
const authPath = require.resolve(path.join(__dirname, "../lib/auth"));
const calls = [];
for (const status of ["failed", "refunded"]) {
  calls.length = 0;
  require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: {
    getPool: () => ({
      query: async (sql) => { calls.push(sql); return { rowCount: 1, rows: [{ id: "o1", provider: "fivesim", product_type: "sms_otp", status, supplier_order_id: "123", metadata: {} }] }; },
      connect: async () => { throw new Error("must not open a write transaction"); }
    })
  } };
  delete require.cache[require.resolve("../lib/fulfilment")];
  const { refreshOrderFromSupplier } = require("../lib/fulfilment");
  refreshOrderFromSupplier("o1", "u1").then(result => {
    assert.equal(result.orderStatus, status);
    assert.equal(calls.length, 1, "only the read query may run");
  }).catch(error => { console.error(error); process.exit(1); });
}
setTimeout(() => console.log("Final-state refresh guard tests passed (failed/refunded orders are never reopened)."), 50);
