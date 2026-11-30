"use strict";

// Small in-memory cache for slow supplier lookups (catalogue only, never for purchases).
//
// - Fresh for `ttlMs`: returned immediately.
// - Stale but within `staleMs`: returned immediately while one background refresh runs.
// - On a failed refresh, the last good value is served for up to `staleOnErrorMs`.
// - Failures can be remembered for `failTtlMs`, so an option a supplier keeps
//   rejecting does not slow every catalogue request.
// Concurrent callers share one in-flight request per key.

const store = new Map();
const MAX_KEYS = 2000;

function keepAlive(promise) {
  // Lets a background refresh finish after the response is sent on Vercel.
  // Same request-context hook that @vercel/functions' waitUntil() uses; a no-op elsewhere.
  try {
    const context = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
    if (typeof context?.waitUntil === "function") context.waitUntil(promise.catch(() => {}));
  } catch {}
}

function entryFor(key) {
  let entry = store.get(key);
  if (!entry) {
    if (store.size >= MAX_KEYS) store.delete(store.keys().next().value);
    entry = { value: undefined, at: 0, error: null, errorAt: 0, inflight: null };
    store.set(key, entry);
  }
  return entry;
}

function refresh(entry, loader, isUsable) {
  if (!entry.inflight) {
    entry.inflight = Promise.resolve()
      .then(loader)
      .then(value => {
        if (isUsable(value)) {
          entry.value = value;
          entry.at = Date.now();
        }
        entry.error = null;
        entry.errorAt = 0;
        return value;
      }, error => {
        entry.error = error;
        entry.errorAt = Date.now();
        throw error;
      })
      .finally(() => { entry.inflight = null; });
  }
  return entry.inflight;
}

async function cached(key, options, loader) {
  const ttlMs = Math.max(0, Number(options?.ttlMs) || 0);
  const staleMs = Math.max(0, Number(options?.staleMs) || 0);
  const staleOnErrorMs = Math.max(staleMs, Number(options?.staleOnErrorMs) || 0);
  const failTtlMs = Math.max(0, Number(options?.failTtlMs) || 0);
  const isUsable = typeof options?.isUsable === "function" ? options.isUsable : value => value !== undefined;
  const entry = entryFor(key);
  const now = Date.now();
  const age = entry.at ? now - entry.at : Infinity;

  if (entry.at && age < ttlMs) return entry.value;
  if (entry.at && age < ttlMs + staleMs) {
    keepAlive(refresh(entry, loader, isUsable));
    return entry.value;
  }
  if (!entry.at && failTtlMs && entry.errorAt && now - entry.errorAt < failTtlMs && !entry.inflight) {
    throw entry.error;
  }
  try {
    return await refresh(entry, loader, isUsable);
  } catch (error) {
    if (entry.at && Date.now() - entry.at < ttlMs + staleOnErrorMs) return entry.value;
    throw error;
  }
}

// Resolves with the promise's value, or with `fallback` once `ms` have passed.
// The original promise keeps running (and is kept alive) so a cache can still fill.
function withDeadline(promise, ms, fallback) {
  let timer;
  const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(fallback), ms); });
  keepAlive(promise);
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function clearCache() { store.clear(); }

module.exports = { cached, withDeadline, keepAlive, clearCache };
