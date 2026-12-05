"use strict";
// Keeps social media (JustAnotherPanel) prices in step with the supplier.
//
// Published products store the supplier's rate per 1000. The storefront and checkout work out
// our price from that rate with the usual markup (lib/smm-pricing.js), so when the stored rate
// follows the supplier, our price follows too, in both directions, and the margin stays the same.
//
// - liveServices(): the supplier's current service list, cached for a few minutes.
// - liveRateFor(): the live rate for one product at checkout.
// - syncSmmPrices(): updates every published product whose supplier rate or limits changed,
//   and hides products the supplier no longer offers. Runs from the daily order sweep and,
//   at most every 20 minutes, in the background when the social media catalogue is opened.
const { PROVIDERS, panelRequest, numericValue } = require("./smm-catalog");
const { calculateSmmRetailRateMinorPer1000 } = require("./smm-pricing");
const { cached, withDeadline, keepAlive } = require("./memo-cache");

const PROVIDER = "justanotherpanel";
const MINUTE = 60 * 1000;
const SYNC_EVERY_MS = 20 * MINUTE;
const MIN_HEALTHY_LIST = 50; // a supplier list shorter than this is treated as a glitch, not removals
const MAX_REMOVAL_SHARE = 0.25; // never hide more than a quarter of the catalogue in one run

function toServiceMap(services) {
  const map = new Map();
  for (const service of Array.isArray(services) ? services : []) {
    const id = String(service?.service ?? service?.id ?? "").trim();
    const rate = numericValue(service?.rate);
    const min = numericValue(service?.min), max = numericValue(service?.max);
    if (!id || rate == null || rate <= 0) continue;
    map.set(id, { rate, min: Number.isSafeInteger(min) && min > 0 ? min : null, max: Number.isSafeInteger(max) && max > 0 ? max : null });
  }
  return map;
}

async function fetchServices(env = process.env) {
  const provider = PROVIDERS[PROVIDER];
  const key = env[provider.keyEnv];
  if (!key) { const e = new Error("Supplier API key not configured."); e.code = "SMM_NOT_CONFIGURED"; throw e; }
  const data = await panelRequest(provider, key, "services");
  const services = Array.isArray(data) ? data : Array.isArray(data?.services) ? data.services : [];
  const map = toServiceMap(services);
  if (map.size < MIN_HEALTHY_LIST) { const e = new Error("Supplier returned a short service list."); e.code = "SMM_SHORT_LIST"; throw e; }
  return map;
}

// Supplier list, fresh for 5 minutes; an older copy is served while one refresh runs.
function liveServices(options = {}) {
  const load = options.fetchServices || fetchServices;
  return cached("smm:jap:services", { ttlMs: 5 * MINUTE, staleMs: 25 * MINUTE, staleOnErrorMs: 2 * 60 * MINUTE, isUsable: m => m instanceof Map && m.size >= MIN_HEALTHY_LIST }, () => load());
}

// The live rate for one product at checkout.
//   { status: "live", rate, min, max }  the supplier lists it now
//   { status: "gone" }                  the supplier list is healthy and no longer has it
//   { status: "unknown" }               the supplier could not be reached in time
async function liveRateFor(serviceId, options = {}) {
  const map = await withDeadline(liveServices(options).catch(() => null), options.deadlineMs ?? 4000, null);
  if (!(map instanceof Map)) return { status: "unknown" };
  const live = map.get(String(serviceId));
  return live ? { status: "live", ...live } : { status: "gone" };
}

const sameRate = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-9;

// Compare published products with the supplier list and write the differences.
async function syncSmmPrices({ pool, services, env = process.env, log = console } = {}) {
  const map = services instanceof Map ? services : await liveServices();
  const { rows } = await pool.query(
    "SELECT id, supplier_service_id, supplier_rate, supplier_currency, min_quantity, max_quantity, retail_rate_minor_per_1000 " +
    "FROM vf_smm_products WHERE is_active = TRUE AND provider = $1", [PROVIDER]);
  const summary = { checked: rows.length, updated: 0, cheaper: 0, dearer: 0, hidden: 0, removalSkipped: false, changes: [] };
  const missing = rows.filter(row => !map.has(String(row.supplier_service_id)));
  const canHide = missing.length <= Math.max(1, Math.floor(rows.length * MAX_REMOVAL_SHARE));
  if (missing.length && !canHide) summary.removalSkipped = true;

  for (const row of rows) {
    const live = map.get(String(row.supplier_service_id));
    if (!live) {
      if (!canHide) continue;
      await pool.query("UPDATE vf_smm_products SET is_active = FALSE, updated_at = NOW() WHERE id = $1 AND is_active = TRUE", [row.id]);
      summary.hidden += 1;
      summary.changes.push({ id: row.id, serviceId: String(row.supplier_service_id), hidden: true });
      continue;
    }
    const oldRate = Number(row.supplier_rate);
    const min = live.min ?? Number(row.min_quantity), max = live.max ?? Number(row.max_quantity);
    const rateChanged = !sameRate(live.rate, row.supplier_rate);
    const limitsChanged = min !== Number(row.min_quantity) || max !== Number(row.max_quantity);
    if (!rateChanged && !limitsChanged) continue;
    if (!(max >= min)) continue;
    const retail = calculateSmmRetailRateMinorPer1000({ supplierRate: live.rate, supplierCurrency: row.supplier_currency, usdNgnRate: env.VERIFYFLOW_USD_NGN_RATE });
    if (!Number.isSafeInteger(retail) || retail <= 0) continue;
    await pool.query(
      "UPDATE vf_smm_products SET supplier_rate = $2, min_quantity = $3, max_quantity = $4, retail_rate_minor_per_1000 = $5, updated_at = NOW() WHERE id = $1",
      [row.id, live.rate, min, max, retail]);
    summary.updated += 1;
    if (rateChanged) { if (live.rate < oldRate) summary.cheaper += 1; else summary.dearer += 1; }
    summary.changes.push({ id: row.id, serviceId: String(row.supplier_service_id), from: oldRate, to: live.rate, retailRateMinorPer1000: retail });
  }
  if (summary.updated || summary.hidden || summary.removalSkipped) {
    log.info?.("[smm-price-sync]", JSON.stringify({ checked: summary.checked, updated: summary.updated, cheaper: summary.cheaper, dearer: summary.dearer, hidden: summary.hidden, removalSkipped: summary.removalSkipped }));
  }
  return summary;
}

// Background sync when the catalogue is opened, at most once every 20 minutes per instance.
let lastSyncAt = 0, syncing = null;
function syncInBackground({ pool, env = process.env } = {}) {
  if (!env[PROVIDERS[PROVIDER].keyEnv] || syncing || Date.now() - lastSyncAt < SYNC_EVERY_MS) return null;
  lastSyncAt = Date.now();
  syncing = syncSmmPrices({ pool, env })
    .catch(error => { console.error("[smm-price-sync]", error.code || error.message); })
    .finally(() => { syncing = null; });
  keepAlive(syncing);
  return syncing;
}

module.exports = { syncSmmPrices, syncInBackground, liveRateFor, liveServices, toServiceMap, fetchServices };
