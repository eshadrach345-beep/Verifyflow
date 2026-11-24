"use strict";

const cloudzyDeveloper = require("./cloudzy-developer");

const DEFAULT_BASE = "https://dash.cloudzy.com/api";
const BILLING_CYCLES = new Set(["hourly", "daily", "weekly", "monthly", "quarterly", "semi-annually", "annually"]);

function apiBase() {
  const raw = String(process.env.CLOUDZY_API_BASE_URL || DEFAULT_BASE).trim().replace(/\/+$/, "");
  if (!raw) return DEFAULT_BASE;
  if (/\/api\/v1$/i.test(raw)) return raw;
  if (/\/api$/i.test(raw)) return raw + "/v1";
  return raw + "/api/v1";
}

function apiError(message, code, status) {
  const error = new Error(message);
  error.code = code;
  if (status) error.status = status;
  return error;
}

async function request(method, path, body, options = {}) {
  const token = String(process.env.CLOUDZY_API_TOKEN || "").trim();
  if (!token) throw apiError("Cloudzy API token is not configured.", "CLOUDZY_NOT_CONFIGURED", 503);
  const url = apiBase() + path;
  const headers = { Accept: "application/json", Authorization: "Bearer " + token };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (options.idempotencyKey) headers["Idempotency-Key"] = String(options.idempotencyKey);
  let response;
  try {
    response = await fetch(url, {
      method, headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(options.timeoutMs || 25000)
    });
  } catch (cause) {
    const error = apiError("Cloudzy could not confirm the request outcome.", method === "POST" ? "CLOUDZY_OUTCOME_UNKNOWN" : "CLOUDZY_NETWORK_ERROR", 503);
    error.cause = cause;
    throw error;
  }
  const raw = await response.text();
  let payload = {};
  try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = {}; }
  if (!response.ok) {
    const message = String(payload?.detail || payload?.message || payload?.error || "Cloudzy API request failed.");
    throw apiError(message.slice(0, 240), "CLOUDZY_HTTP_" + response.status, response.status);
  }
  return payload;
}

function dataOf(payload) {
  return payload && payload.data !== undefined ? payload.data : payload;
}

function listOf(payload, keys = []) {
  const data = dataOf(payload);
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  for (const key of keys) if (Array.isArray(data[key])) return data[key];
  if (Array.isArray(data.items)) return data.items;
  return [];
}

async function getCatalogSources() {
  const [catalogResult, regionResult, osResult, appsResult] = await Promise.allSettled([
    request("GET", "/pricing/catalog"),
    request("GET", "/regions"),
    request("GET", "/os-templates"),
    request("GET", "/ocas")
  ]);
  for (const [label, result] of [
    ["pricing catalogue", catalogResult], ["regions", regionResult], ["OS templates", osResult]
  ]) {
    if (result.status !== "fulfilled") {
      const error = result.reason || apiError("Cloudzy " + label + " unavailable.", "CLOUDZY_CATALOG_ERROR", 503);
      throw error;
    }
  }
  const catalog = dataOf(catalogResult.value) || {};
  let appPayload = appsResult.status === "fulfilled" ? appsResult.value : null;
  let apps = appPayload ? listOf(appPayload, ["applications", "apps"]) : [];
  let appCatalogSource = "legacy_ocas";
  let appCatalogComplete = appsResult.status === "fulfilled";
  let appCatalogTotal = apps.length;
  let developerCatalogueError = null;
  let cloudzyDeveloperCatalogue = null;
  if (String(process.env.CLOUDZY_DEVELOPER_API_TOKEN || "").trim()) {
    appCatalogSource = "cloudzy_developer_api";
    try {
      cloudzyDeveloperCatalogue = await cloudzyDeveloper.getCatalogue();
      apps = cloudzyDeveloperCatalogue.applications;
      appCatalogComplete = cloudzyDeveloperCatalogue.complete === true;
      appCatalogTotal = cloudzyDeveloperCatalogue.counts.applications;
    } catch (error) {
      apps = [];
      appCatalogComplete = false;
      appCatalogTotal = null;
      developerCatalogueError = String(error?.code || "CLOUDZY_DEVELOPER_CATALOG_ERROR");
    }
  }
  const appCatalogAvailable = appCatalogComplete && apps.length > 0;
  return {
    plans: Array.isArray(catalog.plans) ? catalog.plans : [],
    prices: Array.isArray(catalog.prices) ? catalog.prices : [],
    regions: listOf(regionResult.value, ["regions"]),
    osTemplates: listOf(osResult.value, ["osTemplates", "templates", "operatingSystems"]),
    apps,
    appCatalogAvailable,
    appCatalogComplete,
    appCatalogTotal,
    appCatalogSource,
    developerCatalogue: cloudzyDeveloperCatalogue ? {
      counts: cloudzyDeveloperCatalogue.counts,
      complete: cloudzyDeveloperCatalogue.complete
    } : null,
    appCatalogError: !appCatalogComplete ? (developerCatalogueError || String(appsResult.reason?.code || "CLOUDZY_APPS_INCOMPLETE"))
      : (appCatalogAvailable ? null : "CLOUDZY_APPS_EMPTY")
  };
}

function getBaseMonthlyPrice(plan, prices) {
  const matches = prices.filter(price =>
    String(price.planId) === String(plan.id) &&
    String(price.billingCycle || "").toLowerCase() === "monthly"
  );
  const selected = matches.find(price => !String(price.regionId || "").trim()) || matches[0];
  const cents = Number(selected?.monthlyEquivCents);
  if (!selected || !Number.isSafeInteger(cents) || cents <= 0) return null;
  return { cents, currency: String(selected.currency || "USD").toUpperCase(), inStock: selected.inStock !== false };
}

function compatibleOperatingSystems(plan, osTemplates) {
  const ramMb = Number(plan.memoryMb ?? plan.ramMb ?? 0);
  const diskGb = Number(plan.diskGb ?? plan.storageGb ?? 0);
  const cpuCores = Number(plan.cpuCores ?? plan.vcpu ?? 0);
  return osTemplates.filter(os =>
    (!Number(os.minRamMb) || !ramMb || ramMb >= Number(os.minRamMb)) &&
    (!Number(os.minDiskGb) || !diskGb || diskGb >= Number(os.minDiskGb)) &&
    (!Number(os.minVcpu) || !cpuCores || cpuCores >= Number(os.minVcpu))
  );
}

async function getCloudzyCatalog() {
  const source = await getCatalogSources();
  const regions = source.regions.filter(region =>
    region && region.id && region.isHidden !== true && region.isActive !== false && region.isOutOfStock !== true
  ).map(region => ({
    id: String(region.id),
    name: String(region.name || region.id),
    code: String(region.abbr || region.code || "")
  }));
  const osTemplates = source.osTemplates.filter(os => os && os.id && os.available !== false);
  const plans = source.plans.map(plan => {
    const price = getBaseMonthlyPrice(plan, source.prices);
    if (!plan?.id || !price || price.currency !== "USD") return null;
    const compatibleOs = compatibleOperatingSystems(plan, osTemplates);
    if (!compatibleOs.length) return null;
    return {
      id: String(plan.id), slug: String(plan.slug || ""),
      name: String(plan.name || plan.slug || "Cloudzy VPS"),
      instanceType: String(plan.instanceType || "VPS"),
      cpuCores: Number(plan.cpuCores ?? plan.vcpu ?? 0),
      memoryMb: Number(plan.memoryMb ?? plan.ramMb ?? 0),
      diskGb: Number(plan.diskGb ?? plan.storageGb ?? 0),
      bandwidthTb: Number(plan.bandwidthTb || 0),
      priceCents: price.cents, currency: price.currency,
      inStock: price.inStock,
      osTemplates: compatibleOs.map(os => ({
        id: String(os.id), name: String(os.name || os.version || os.id),
        version: String(os.version || ""), family: String(os.family || ""),
        minRamMb: Number(os.minRamMb || 0), minDiskGb: Number(os.minDiskGb || 0)
      }))
    };
  }).filter(Boolean);
  const apps = source.apps.map(app => {
    const name = String(app?.name || app?.slug || app?.id || app?.applicationId || "").trim();
    const manifest = app?.manifest || app?.configuration || app?.installManifest || null;
    return {
      id: String(app?.id || app?.applicationId || name),
      name,
      displayName: String(app?.displayName || app?.title || app?.label || app?.name || app?.slug || name),
      category: String(app?.category || app?.categoryName || app?.group || "Other"),
      description: String(app?.description || app?.summary || ""),
      minRamMb: Number(app?.minRamMb || app?.minimumRamMb || app?.requirements?.minRamMb || 0),
      minVcpu: Number(app?.minVcpu || app?.minimumVcpu || app?.requirements?.minVcpu || 0),
      supportedOsIds: Array.isArray(app?.supportedOsIds) ? app.supportedOsIds.map(String) :
        Array.isArray(app?.operatingSystems) ? app.operatingSystems.map(os => String(os?.id || os)) : [],
      icon: String(app?.icon || app?.iconUrl || ""),
      manifest,
      enabled: app?.enabled !== false && app?.isActive !== false
    };
  }).filter(app => app.name && app.enabled)
    .sort((a, b) => a.category.localeCompare(b.category) || a.displayName.localeCompare(b.displayName));
  return {
    plans, regions, osTemplates: osTemplates.map(os => ({
      id: String(os.id), name: String(os.name || os.version || os.id),
      version: String(os.version || ""), family: String(os.family || ""),
      minRamMb: Number(os.minRamMb || 0), minDiskGb: Number(os.minDiskGb || 0)
    })),
    apps, appCatalogAvailable: source.appCatalogAvailable,
    appCatalogComplete: source.appCatalogComplete,
    appCatalogTotal: source.appCatalogTotal,
    appCatalogSource: source.appCatalogSource,
    developerCatalogue: source.developerCatalogue || null,
    appCatalogError: source.appCatalogError
  };
}

// Kept as an alias so existing RDP quote, order and renewal code uses the
// same validated Cloudzy catalogue while the storefront now also sells Linux VPS.
async function getRdpCatalog() {
  return getCloudzyCatalog();
}

async function getCloudzyApp(name) {
  const appName = String(name || "").trim();
  if (!appName || appName.length > 180 || /[\r\n]/.test(appName)) {
    throw apiError("Choose a valid Cloudzy application.", "CLOUDZY_INVALID_APP", 400);
  }
  if (String(process.env.CLOUDZY_DEVELOPER_API_TOKEN || "").trim()) {
    const catalogue = await cloudzyDeveloper.list("applications");
    const found = catalogue.items.find(app =>
      [app?.name, app?.slug, app?.id, app?.applicationId].some(value => String(value || "").trim() === appName)
    );
    if (!found) throw apiError("Cloudzy application is not in the current Developer API catalogue.", "CLOUDZY_APP_NOT_FOUND", 404);
    return found;
  }
  const payload = await request("GET", "/ocas/" + encodeURIComponent(appName));
  return dataOf(payload) || {};
}

function validateCloudzyAppParameters(app, parameters) {
  const values = parameters && typeof parameters === "object" && !Array.isArray(parameters) ? parameters : {};
  const raw = app?.manifest?.params;
  const definitions = Array.isArray(raw) ? raw : raw && typeof raw === "object"
    ? Object.entries(raw).map(([name, definition]) => ({ name, ...(definition && typeof definition === "object" ? definition : { default: definition }) }))
    : [];
  const keys = definitions.map(definition => String(definition?.name || definition?.key || definition?.id || "").trim()).filter(Boolean);
  const allowed = new Set(keys);
  for (const key of Object.keys(values)) {
    if (!allowed.has(key)) throw apiError("An application setting is not recognised by Cloudzy.", "CLOUDZY_INVALID_APP_PARAMETER", 400);
  }
  for (const definition of definitions) {
    const key = String(definition?.name || definition?.key || definition?.id || "").trim();
    if (!key) continue;
    const value = values[key] ?? "";
    if (definition.required === true && !String(value).trim()) {
      throw apiError("Complete the required " + String(definition.label || definition.title || key).slice(0, 80) + " application setting.", "CLOUDZY_APP_PARAMETER_REQUIRED", 400);
    }
  }
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]));
}
async function quotePlan({ planId, region, billingCycle = "monthly" }) {
  if (!BILLING_CYCLES.has(String(billingCycle))) {
    throw apiError("Choose a supported Cloudzy billing cycle.", "CLOUDZY_INVALID_BILLING_CYCLE", 400);
  }
  const payload = await request("POST", "/pricing/quote", {
    planId: String(planId), region: String(region), billingCycle: String(billingCycle),
    quantity: 1, includeIpv4: true, extras: {}
  });
  return dataOf(payload) || {};
}

async function createServer(input, idempotencyKey) {
  const config = {};
  const applicationName = String(input.applicationName || "").trim();
  const applicationParams = input.applicationParams && typeof input.applicationParams === "object" &&
    !Array.isArray(input.applicationParams) ? input.applicationParams : {};
  if (applicationName) {
    config.ocaName = applicationName;
    if (Object.keys(applicationParams).length) {
      config.ocaParams = Object.fromEntries(Object.entries(applicationParams).map(([key, value]) => [String(key), String(value)]));
    }
  }
  const body = {
    planId: String(input.planId),
    region: String(input.region),
    hostname: String(input.hostname),
    billingCycle: String(input.billingCycle || "monthly"),
    osTemplateId: String(input.osTemplateId)
  };
  if (Object.keys(config).length) body.config = config;
  const payload = await request("POST", "/services", body, { idempotencyKey, timeoutMs: 90000 });
  return dataOf(payload) || {};
}
async function getServer(serverId) {
  return dataOf(await request("GET", "/services/" + encodeURIComponent(String(serverId)))) || {};
}

async function getServerStatus(serverId) {
  return dataOf(await request("GET", "/services/" + encodeURIComponent(String(serverId)) + "/status")) || {};
}

async function resetServerPassword(serverId) {
  return dataOf(await request("POST", "/services/" + encodeURIComponent(String(serverId)) + "/reset-password", {} , { timeoutMs: 90000 })) || {};
}

async function updateServer(serverId, patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
      Object.keys(patch).some(key => key !== "autoRenew")) {
    throw apiError("Only the Cloudzy auto-renew setting can be changed here.", "CLOUDZY_INVALID_UPDATE", 400);
  }
  return dataOf(await request("PATCH", "/services/" + encodeURIComponent(String(serverId)), patch)) || {};
}

function extractNextRenewalAt(value) {
  const raw = value?.nextRenewalAt || value?.next_renewal_at || value?.billing?.nextRenewalAt || null;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function extractAutoRenew(value) {
  if (typeof value?.autoRenew === "boolean") return value.autoRenew;
  if (typeof value?.auto_renew === "boolean") return value.auto_renew;
  if (typeof value?.billing?.autoRenew === "boolean") return value.billing.autoRenew;
  return null;
}

function extractServerId(value) {
  return String(value?.id || value?.serviceId || value?.serverId || "").trim();
}

function extractServerState(value) {
  return String(value?.state || value?.status || value?.powerState || value?.vmState || "").toLowerCase();
}

function extractIpAddress(value) {
  const candidate = value?.ipAddress || value?.ipv4 || value?.publicIpv4 || value?.publicIp ||
    value?.primaryIpv4 || value?.network?.ipv4 || "";
  return String(candidate || "").trim();
}

function extractPassword(value) {
  return String(value?.password || value?.rootPassword || value?.adminPassword ||
    value?.credentials?.password || value?.data?.password || "").trim();
}

module.exports = {
  apiBase, request, getCatalogSources, getRdpCatalog, getCloudzyCatalog, getCloudzyApp, validateCloudzyAppParameters, quotePlan, createServer,
  getServer, getServerStatus, resetServerPassword, updateServer, extractNextRenewalAt,
  extractAutoRenew, extractServerId, extractServerState, extractIpAddress, extractPassword, BILLING_CYCLES
};
