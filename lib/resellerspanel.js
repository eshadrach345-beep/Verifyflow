"use strict";

// ResellersPanel API v2 client. All calls are server-side; credentials are never
// included in logs. Responses use PHP serialization because that is the API's
// documented machine-readable format.
const DEFAULT_HOST = "https://api.duoservers.com";
const TIMEOUT_MS = 15000;

function config(env = process.env) {
  const host = String(env.RESELLERSPANEL_API_HOST || DEFAULT_HOST).trim().replace(/\/+$/, "");
  const username = String(env.RESELLERSPANEL_AUTH_USERNAME || "").trim();
  const password = String(env.RESELLERSPANEL_AUTH_PASSWORD || "");
  let parsed;
  try { parsed = new URL(host); } catch {}
  if (!parsed || parsed.protocol !== "https:" || !parsed.hostname) {
    const error = new Error("ResellersPanel API host must be a valid HTTPS URL.");
    error.code = "RESELLERSPANEL_CONFIG_INVALID";
    throw error;
  }
  return { host: parsed.origin, username, password };
}

function configured(env = process.env) {
  try {
    const value = config(env);
    return Boolean(value.username && value.password);
  } catch { return false; }
}

function phpUnserialize(input) {
  const bytes = Buffer.from(String(input || ""), "utf8");
  let offset = 0;
  function expect(value) {
    const wanted = Buffer.from(value, "ascii");
    if (!bytes.subarray(offset, offset + wanted.length).equals(wanted)) {
      throw new Error("Invalid PHP serialized response.");
    }
    offset += wanted.length;
  }
  function until(delimiter) {
    const end = bytes.indexOf(delimiter, offset);
    if (end < 0) throw new Error("Invalid PHP serialized response.");
    const value = bytes.subarray(offset, end).toString("ascii");
    offset = end + delimiter.length;
    return value;
  }
  function parse() {
    if (offset >= bytes.length) throw new Error("Unexpected end of PHP serialized response.");
    const type = String.fromCharCode(bytes[offset++]);
    if (type === "N") { expect(";"); return null; }
    if (type === "b") { expect(":"); return until(Buffer.from(";")) === "1"; }
    if (type === "i") { expect(":"); return Number.parseInt(until(Buffer.from(";")), 10); }
    if (type === "d") { expect(":"); return Number(until(Buffer.from(";"))); }
    if (type === "s") {
      expect(":");
      const length = Number.parseInt(until(Buffer.from(":")), 10);
      if (!Number.isSafeInteger(length) || length < 0) throw new Error("Invalid PHP string length.");
      expect('"');
      const value = bytes.subarray(offset, offset + length).toString("utf8");
      offset += length;
      expect('";');
      return value;
    }
    if (type === "a") {
      expect(":");
      const count = Number.parseInt(until(Buffer.from(":")), 10);
      if (!Number.isSafeInteger(count) || count < 0 || count > 100000) throw new Error("Invalid PHP array length.");
      expect("{");
      const pairs = [];
      for (let i = 0; i < count; i++) pairs.push([parse(), parse()]);
      expect("}");
      const numeric = pairs.every(([key], index) => Number.isInteger(key) && key === index);
      if (numeric) return pairs.map(([, value]) => value);
      const result = Object.create(null);
      for (const [key, value] of pairs) result[String(key)] = value;
      return result;
    }
    throw new Error("Unsupported PHP serialized response type.");
  }
  const result = parse();
  if (offset !== bytes.length) throw new Error("Trailing data in PHP serialized response.");
  return result;
}

function flatten(params, prefix, output) {
  if (params === undefined || params === null) return;
  if (Array.isArray(params)) {
    params.forEach((value, index) => flatten(value, prefix + "[" + index + "]", output));
    return;
  }
  if (typeof params === "object") {
    for (const [key, value] of Object.entries(params)) {
      flatten(value, prefix ? prefix + "[" + key + "]" : key, output);
    }
    return;
  }
  output.append(prefix, String(params));
}

function parsePayload(raw) {
  const text = String(raw || "").trim();
  if (!text) throw new Error("ResellersPanel returned an empty response.");
  if (text[0] === "{" || text[0] === "[") {
    try { return JSON.parse(text); } catch {}
  }
  return phpUnserialize(text);
}

async function call(section, command, params = {}, options = {}) {
  const credentials = config();
  if (!credentials.username || !credentials.password) {
    const error = new Error("ResellersPanel API credentials are not configured.");
    error.code = "RESELLERSPANEL_NOT_CONFIGURED";
    throw error;
  }
  if (!/^[a-z_]+$/.test(String(section)) || !/^[a-z_]+$/.test(String(command))) {
    const error = new Error("Invalid ResellersPanel API command.");
    error.code = "RESELLERSPANEL_INVALID_COMMAND";
    throw error;
  }
  const body = new URLSearchParams();
  body.set("auth_username", credentials.username);
  body.set("auth_password", credentials.password);
  body.set("section", section);
  body.set("command", command);
  body.set("return_type", "serialization");
  for (const [key, value] of Object.entries(params || {})) flatten(value, key, body);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const requestUrl = credentials.host + "/" + (options.testMode === true ? "?TEST_MODE=1" : "");
    const response = await fetch(requestUrl, {
      method: "POST",
      headers: {
        "Accept": "text/plain, application/json",
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body,
      signal: controller.signal
    });
    const raw = await response.text();
    if (!response.ok) {
      const error = new Error("ResellersPanel API returned HTTP " + response.status + ".");
      error.code = "RESELLERSPANEL_HTTP_" + response.status;
      error.status = response.status;
      throw error;
    }
    let payload;
    try { payload = parsePayload(raw); }
    catch (cause) {
      const error = new Error("ResellersPanel returned an unreadable API response.");
      error.code = "RESELLERSPANEL_BAD_RESPONSE";
      error.cause = cause;
      throw error;
    }
    const errorCode = Number(payload?.error_code ?? payload?.errorCode ?? 0);
    if (Number.isFinite(errorCode) && errorCode !== 0) {
      const error = new Error(String(payload?.error_msg || "ResellersPanel API command failed."));
      error.code = "RESELLERSPANEL_API_" + errorCode;
      error.status = 502;
      throw error;
    }
    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("ResellersPanel API request timed out.");
      timeoutError.code = "RESELLERSPANEL_TIMEOUT";
      throw timeoutError;
    }
    if (!error.code) {
      const networkError = new Error("ResellersPanel API request failed.");
      networkError.code = "RESELLERSPANEL_NETWORK_ERROR";
      throw networkError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function getDomainPrices() {
  return call("products", "get_registerdomains", {
    prices: ["price"], currencies: ["USD"], offered: 1, periods_no_collapse: 1
  });
}
async function checkDomain(name, tlds) {
  return call("domains", "check", { name, ...(Array.isArray(tlds) && tlds.length ? { tlds } : {}) });
}
async function getHostingPlans() {
  return call("products", "get_plans", {
    prices: ["price"], currencies: ["USD"], offered: 1, periods_no_collapse: 1
  });
}
async function getVpsPlans(vpsType) {
  const type = String(vpsType || "").toLowerCase();
  if (!["kvm", "openvz"].includes(type)) {
    const error = new Error("Choose a supported ResellersPanel VPS type.");
    error.code = "RESELLERSPANEL_INVALID_VPS_TYPE";
    throw error;
  }
  return call("products", "get_vps", {
    vps_type: type, prices: ["price"], currencies: ["USD"],
    offered: 1, periods_no_collapse: 1
  });
}
async function getSslCertificates() {
  return call("products", "get_ssl_certificates", {
    prices: ["price"], currencies: ["USD"], offered: 1, periods_no_collapse: 1
  });
}
async function createOrder(params, { testMode = true } = {}) {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    const error = new Error("A valid ResellersPanel order payload is required.");
    error.code = "RESELLERSPANEL_INVALID_ORDER";
    throw error;
  }
  // Live mutations require a separately reviewed release gate. Default is test mode.
  const liveEnabled = process.env.VERCEL_ENV === "production" &&
    process.env.RESELLERSPANEL_LIVE_ORDERS_ENABLED === "true" &&
    process.env.RESELLERSPANEL_ADVANCED_MODE_CONFIRMED === "true";
  if (!testMode && !liveEnabled) {
    const error = new Error("ResellersPanel live ordering is not enabled.");
    error.code = "RESELLERSPANEL_LIVE_ORDER_LOCKED";
    throw error;
  }
  return call("order", "create", params, { testMode });
}

module.exports = {
  configured, config, call, phpUnserialize, getDomainPrices, checkDomain,
  getHostingPlans, getVpsPlans, getSslCertificates, createOrder
};
