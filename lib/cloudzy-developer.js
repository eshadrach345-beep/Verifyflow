"use strict";

const DEFAULT_BASE = "https://api.cloudzy.com/developers";
const RESOURCE_PATHS = Object.freeze({
  products: "/v1/products",
  applications: "/v1/applications",
  regions: "/v1/regions",
  operatingSystems: "/v1/os"
});

function apiError(code, message, status = 502) {
  const error = new Error(String(message || "Cloudzy Developer API request failed.").slice(0, 240));
  error.code = code;
  error.status = status;
  return error;
}

function configuration(env = process.env) {
  const token = String(env.CLOUDZY_DEVELOPER_API_TOKEN || "").trim();
  const rawBase = String(env.CLOUDZY_DEVELOPER_API_BASE_URL || DEFAULT_BASE).trim().replace(/\/+$/, "");
  let base;
  try { base = new URL(rawBase); }
  catch { throw apiError("CLOUDZY_DEVELOPER_INVALID_BASE_URL", "Cloudzy Developer API base URL is invalid.", 503); }
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
    throw apiError("CLOUDZY_DEVELOPER_INVALID_BASE_URL", "Cloudzy Developer API base URL must be HTTPS.", 503);
  }
  return { token, base };
}

async function request(resource, options = {}) {
  if (!Object.prototype.hasOwnProperty.call(RESOURCE_PATHS, resource)) {
    throw apiError("CLOUDZY_DEVELOPER_RESOURCE_INVALID", "Unsupported Cloudzy Developer API catalogue resource.", 400);
  }
  const { token, base } = configuration(options.env || process.env);
  if (!token) throw apiError("CLOUDZY_DEVELOPER_NOT_CONFIGURED", "Cloudzy Developer API token is not configured.", 503);
  const url = new URL(RESOURCE_PATHS[resource].replace(/^\//, ""), base.toString().replace(/\/$/, "") + "/");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 20000);
  let response;
  try {
    response = await (options.fetch || fetch)(url, {
      method: "GET",
      headers: { Accept: "application/json", "API-Token": token },
      signal: controller.signal
    });
  } catch (cause) {
    const error = apiError(cause && cause.name === "AbortError"
      ? "CLOUDZY_DEVELOPER_TIMEOUT" : "CLOUDZY_DEVELOPER_NETWORK_ERROR",
    "Cloudzy Developer API catalogue could not be retrieved.", 503);
    error.cause = cause;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : null; }
  catch { throw apiError("CLOUDZY_DEVELOPER_INVALID_JSON", "Cloudzy Developer API returned an unreadable response.", 502); }
  if (!response.ok) {
    throw apiError("CLOUDZY_DEVELOPER_HTTP_" + response.status,
      payload?.detail || "Cloudzy Developer API rejected the request.", response.status);
  }
  if (!payload || payload.code !== "OKAY" || payload.data === undefined) {
    throw apiError("CLOUDZY_DEVELOPER_API_FAILED",
      payload?.detail || "Cloudzy Developer API did not confirm a successful catalogue response.", 502);
  }
  return payload;
}

function rowsFrom(payload, resource) {
  const data = payload?.data;
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") {
    throw apiError("CLOUDZY_DEVELOPER_CATALOG_SHAPE", "Cloudzy Developer API returned an unexpected catalogue shape.");
  }
  const candidates = resource === "applications"
    ? ["applications", "items", "results", "records"]
    : resource === "products"
      ? ["products", "items", "results", "records"]
      : resource === "regions"
        ? ["regions", "items", "results", "records"]
        : ["operatingSystems", "operating_systems", "os", "items", "results", "records"];
  for (const key of candidates) if (Array.isArray(data[key])) return data[key];
  throw apiError("CLOUDZY_DEVELOPER_CATALOG_SHAPE", "Cloudzy Developer API response did not contain a catalogue list.");
}

function declaredTotal(payload, resource) {
  const data = payload?.data && typeof payload.data === "object" && !Array.isArray(payload.data) ? payload.data : {};
  const pagination = data.pagination || payload.pagination || {};
  const candidates = [data.total, data.totalCount, data.total_count, data.count,
    pagination.total, pagination.totalCount, pagination.total_count, pagination.count];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (Number.isSafeInteger(value) && value >= 0) return value;
  }
  return null;
}

async function list(resource, options = {}) {
  const payload = await request(resource, options);
  const items = rowsFrom(payload, resource);
  const total = declaredTotal(payload, resource);
  if (total !== null && total > items.length) {
    throw apiError("CLOUDZY_DEVELOPER_CATALOG_INCOMPLETE",
      "Cloudzy Developer API returned " + items.length + " of " + total + " " + resource + "; pagination must be completed before publishing.");
  }
  return { items, total: total === null ? items.length : total, complete: true };
}

function appInstallEnabled(env = process.env) {
  return !String(env.CLOUDZY_DEVELOPER_API_TOKEN || "").trim() ||
    String(env.CLOUDZY_DEVELOPER_APP_PROVISIONING_CONFIRMED || "") === "true";
}

async function getCatalogue(options = {}) {
  const names = ["products", "applications", "regions", "operatingSystems"];
  const results = await Promise.all(names.map(name => list(name, options)));
  return {
    products: results[0].items,
    applications: results[1].items,
    regions: results[2].items,
    operatingSystems: results[3].items,
    counts: {
      products: results[0].total,
      applications: results[1].total,
      regions: results[2].total,
      operatingSystems: results[3].total
    },
    complete: results.every(result => result.complete),
    source: "cloudzy_developer_api"
  };
}

module.exports = { DEFAULT_BASE, RESOURCE_PATHS, configuration, request, rowsFrom, declaredTotal, list, getCatalogue, appInstallEnabled };
