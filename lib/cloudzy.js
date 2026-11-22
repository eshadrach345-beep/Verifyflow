"use strict";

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
  const [catalogPayload, regionPayload, osPayload] = await Promise.all([
    request("GET", "/pricing/catalog"),
    request("GET", "/regions"),
    request("GET", "/os-templates")
  ]);
  const catalog = dataOf(catalogPayload) || {};
  return {
    plans: Array.isArray(catalog.plans) ? catalog.plans : [],
    prices: Array.isArray(catalog.prices) ? catalog.prices : [],
    regions: listOf(regionPayload, ["regions"]),
    osTemplates: listOf(osPayload, ["osTemplates", "templates", "operatingSystems"])
  };
}

function windowsTemplate(os) {
  return /windows/i.test([os?.family, os?.name, os?.version, os?.id].filter(Boolean).join(" "));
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

async function getRdpCatalog() {
  const source = await getCatalogSources();
  const regions = source.regions.filter(region =>
    region && region.id && region.isHidden !== true && region.isActive !== false && region.isOutOfStock !== true
  ).map(region => ({
    id: String(region.id),
    name: String(region.name || region.id),
    code: String(region.abbr || region.code || "")
  }));
  const windows = source.osTemplates.filter(os => os && os.available !== false && windowsTemplate(os));
  const plans = source.plans.map(plan => {
    const price = getBaseMonthlyPrice(plan, source.prices);
    if (!plan?.id || !price || price.currency !== "USD") return null;
    const ramMb = Number(plan.memoryMb ?? plan.ramMb ?? 0);
    const diskGb = Number(plan.diskGb ?? plan.storageGb ?? 0);
    const cpuCores = Number(plan.cpuCores ?? plan.vcpu ?? 0);
    const compatibleOs = windows.filter(os =>
      (!Number(os.minRamMb) || !ramMb || ramMb >= Number(os.minRamMb)) &&
      (!Number(os.minDiskGb) || !diskGb || diskGb >= Number(os.minDiskGb)) &&
      (!Number(os.minVcpu) || !cpuCores || cpuCores >= Number(os.minVcpu))
    );
    if (!compatibleOs.length) return null;
    return {
      id: String(plan.id), slug: String(plan.slug || ""),
      name: String(plan.name || plan.slug || "Windows VPS"),
      instanceType: String(plan.instanceType || "VPS"),
      cpuCores, memoryMb: ramMb, diskGb,
      bandwidthTb: Number(plan.bandwidthTb || 0),
      priceCents: price.cents, currency: price.currency,
      inStock: price.inStock,
      osTemplates: compatibleOs.map(os => ({
        id: String(os.id), name: String(os.name || os.version || os.id),
        version: String(os.version || ""), minRamMb: Number(os.minRamMb || 0),
        minDiskGb: Number(os.minDiskGb || 0)
      }))
    };
  }).filter(Boolean);
  return { plans, regions, osTemplates: windows.map(os => ({
    id: String(os.id), name: String(os.name || os.version || os.id),
    version: String(os.version || ""), minRamMb: Number(os.minRamMb || 0),
    minDiskGb: Number(os.minDiskGb || 0)
  })) };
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
  const payload = await request("POST", "/services", {
    planId: String(input.planId),
    region: String(input.region),
    hostname: String(input.hostname),
    billingCycle: String(input.billingCycle || "monthly"),
    osTemplateId: String(input.osTemplateId)
  }, { idempotencyKey, timeoutMs: 90000 });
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
  apiBase, request, getCatalogSources, getRdpCatalog, quotePlan, createServer,
  getServer, getServerStatus, resetServerPassword, updateServer, extractNextRenewalAt,
  extractAutoRenew, extractServerId, extractServerState, extractIpAddress, extractPassword, BILLING_CYCLES
};
