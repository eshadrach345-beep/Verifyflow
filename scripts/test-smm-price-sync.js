"use strict";
// Social media prices follow the supplier: stored rates are synced, checkout uses the live rate.
const assert = require("node:assert/strict");
const { syncSmmPrices, toServiceMap, liveRateFor } = require("../lib/smm-price-sync");
const { calculateSmmRetailRateMinorPer1000 } = require("../lib/smm-pricing");

function fakePool(rows) {
  const writes = [];
  return {
    writes, rows,
    async query(sql, params) {
      if (/^SELECT/.test(sql)) return { rows: rows.filter(r => r.is_active !== false) };
      writes.push({ sql, params });
      const row = rows.find(r => r.id === params[0]);
      if (/is_active = FALSE/.test(sql)) row.is_active = false;
      else { row.supplier_rate = params[1]; row.min_quantity = params[2]; row.max_quantity = params[3]; row.retail_rate_minor_per_1000 = params[4]; }
      return { rowCount: 1 };
    }
  };
}
const list = n => Array.from({ length: n }, (_, i) => ({ service: String(1000 + i), rate: "1.50", min: "10", max: "5000", name: "x" }));
const row = (id, serviceId, rate, extra = {}) => ({ id, supplier_service_id: serviceId, supplier_rate: rate, supplier_currency: "USD", min_quantity: 10, max_quantity: 5000, retail_rate_minor_per_1000: 0, ...extra });
const quiet = { info() {} };

(async () => {
  // Price drop and rise follow the supplier; margin formula is unchanged.
  const services = list(200);
  services[0].rate = "0.80"; // was 1.20 -> cheaper
  services[1].rate = "3.00"; // was 2.00 -> dearer
  services[2].max = "8000";  // limits changed
  const pool = fakePool([row("a", "1000", 1.2), row("b", "1001", 2.0), row("c", "1002", 1.5), row("d", "1003", 1.5)]);
  const r = await syncSmmPrices({ pool, services: toServiceMap(services), env: {}, log: quiet });
  assert.equal(r.updated, 3); assert.equal(r.cheaper, 1); assert.equal(r.dearer, 1); assert.equal(r.hidden, 0);
  assert.equal(pool.rows[0].supplier_rate, 0.8);
  assert.equal(pool.rows[0].retail_rate_minor_per_1000, calculateSmmRetailRateMinorPer1000({ supplierRate: 0.8, supplierCurrency: "USD" }));
  assert.equal(pool.rows[1].retail_rate_minor_per_1000, calculateSmmRetailRateMinorPer1000({ supplierRate: 3, supplierCurrency: "USD" }));
  assert.ok(pool.rows[1].retail_rate_minor_per_1000 > 300, "never below the supplier cost");
  assert.equal(pool.rows[2].max_quantity, 8000);
  assert.equal(pool.writes.length, 3, "unchanged products are not written");

  // A product the supplier dropped is hidden.
  const pool2 = fakePool([row("a", "1000", 1.5), row("gone", "999999", 1.5), row("b", "1001", 1.5), row("c", "1002", 1.5), row("d", "1003", 1.5)]);
  const r2 = await syncSmmPrices({ pool: pool2, services: toServiceMap(list(200)), env: {}, log: quiet });
  assert.equal(r2.hidden, 1); assert.equal(pool2.rows[1].is_active, false);

  // A glitchy list missing many products hides nothing.
  const pool3 = fakePool(["9001", "9002", "9003", "1000"].map((s, i) => row("p" + i, s, 1.5)));
  const r3 = await syncSmmPrices({ pool: pool3, services: toServiceMap(list(200)), env: {}, log: quiet });
  assert.equal(r3.hidden, 0); assert.equal(r3.removalSkipped, true);

  // Checkout lookups: live, gone, and unknown when the supplier cannot be reached.
  const map = toServiceMap(list(120));
  const live = await liveRateFor("1005", { fetchServices: async () => map });
  assert.equal(live.status, "live"); assert.equal(live.rate, 1.5);
  assert.equal((await liveRateFor("424242", { fetchServices: async () => map })).status, "gone");
  require("../lib/memo-cache").clearCache();
  const down = await liveRateFor("1005", { fetchServices: async () => { throw new Error("down"); }, deadlineMs: 200 });
  assert.equal(down.status, "unknown");
  console.log("SMM price sync tests passed (follows supplier up and down, hides dropped services, checkout uses live rate).");
})().catch(e => { console.error(e); process.exit(1); });
