"use strict";

const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { readProvider } = require("../../lib/smm-catalog");
const proxycheap = require("../../lib/proxycheap");
const { getRdpCatalog } = require("../../lib/cloudzy");
const SUPPLIERS = new Set(["justanotherpanel"]);

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
}
async function requireAdmin(req, res) {
  const user = await getSessionUser(req);
  if (!user) { sendJson(res, 401, { ok: false, error: "Please sign in." }); return false; }
  const allowed = adminEmails();
  if (!allowed.length) { sendJson(res, 503, { ok: false, error: "Admin access is not configured." }); return false; }
  if (!allowed.includes(String(user.email || "").toLowerCase())) { sendJson(res, 403, { ok: false, error: "You do not have admin access." }); return false; }
  return true;
}
async function readCloudzy() {
  if (!String(process.env.CLOUDZY_API_TOKEN || "").trim()) {
    return { provider: "cloudzy", label: "Cloudzy", configured: false, connected: false,
      eligibleCount: 0, totalServices: null, regionsCount: 0, osTemplatesCount: 0,
      message: "Cloudzy API token is not configured in this deployment." };
  }
  try {
    const catalog = await getRdpCatalog();
    const plans = Array.isArray(catalog.plans) ? catalog.plans : [];
    const regions = Array.isArray(catalog.regions) ? catalog.regions : [];
    const osTemplates = Array.isArray(catalog.osTemplates) ? catalog.osTemplates : [];
    return { provider: "cloudzy", label: "Cloudzy", configured: true, connected: true,
      eligibleCount: plans.length, totalServices: plans.length,
      regionsCount: regions.length, osTemplatesCount: osTemplates.length,
      message: "Cloudzy authenticated successfully. Live RDP catalogue checked." };
  } catch (error) {
    const status = Number(error.status || 0);
    const message = status === 401 ? "Cloudzy rejected the configured API token." :
      status === 403 ? "Cloudzy authenticated the request but denied this API scope." :
      status === 404 ? "Cloudzy API route was not found. Check the configured API base URL." :
      status >= 500 ? "Cloudzy returned a server error while loading the RDP catalogue." :
      error.code === "CLOUDZY_NETWORK_ERROR" ? "Could not reach the Cloudzy API from this deployment." :
      "Cloudzy API connection could not be verified.";
    return { provider: "cloudzy", label: "Cloudzy", configured: true, connected: false,
      eligibleCount: 0, totalServices: null, regionsCount: 0, osTemplatesCount: 0,
      status: status || null, errorCode: error.code || null, message };
  }
}

async function readProxyCheap() {
  if (!process.env.PROXYCHEAP_API_KEY || !process.env.PROXYCHEAP_API_SECRET) {
    return { provider: "proxycheap", label: "Proxy-Cheap", connected: false, supportsFundingSettings: false,
      message: "Both Proxy-Cheap API credentials are required.", balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Proxy services" };
  }
  try {
    const [catalogue, account] = await Promise.all([proxycheap.getServices(), proxycheap.getBalance()]);
    const rows = Array.isArray(catalogue) ? catalogue : Array.isArray(catalogue?.items) ? catalogue.items :
      Array.isArray(catalogue?.services) ? catalogue.services : Array.isArray(catalogue?.data) ? catalogue.data : [];
    const balance = Number(account?.balance);
    return { provider: "proxycheap", label: "Proxy-Cheap", connected: true, supportsFundingSettings: false,
      message: "Proxy-Cheap API connected. Service catalogue and account balance verified.",
      balance: Number.isFinite(balance) ? balance : null, currency: null,
      eligibleCount: rows.length, totalServices: rows.length, catalogueLabel: "Proxy services" };
  } catch (error) {
    return { provider: "proxycheap", label: "Proxy-Cheap", connected: false, supportsFundingSettings: false,
      message: error.status === 401 ? "Proxy-Cheap rejected the API credentials." : "Proxy-Cheap API or catalogue could not be verified.",
      balance: null, currency: "USD", eligibleCount: 0, totalServices: null, catalogueLabel: "Proxy services" };
  }
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (req.method === "POST" && !sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  try {
    if (!await requireAdmin(req, res)) return;
    const pool = getPool();
    if (req.method === "POST") {
      let body;
      try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Submit valid supplier funding settings." }); }
      const provider = String(body.provider || "").toLowerCase(), amount = Number(body.minimumDeposit);
      if (!SUPPLIERS.has(provider) || !Number.isFinite(amount) || amount < 0 || amount > 1000000 ||
          (amount !== 0 && !Number.isSafeInteger(Math.round(amount * 100)))) {
        return sendJson(res, 400, { ok: false, error: "Enter a valid minimum deposit in USD. Use 0 if the supplier has no minimum." });
      }
      const minor = amount === 0 ? null : Math.round(amount * 100);
      await pool.query(
        "INSERT INTO vf_supplier_funding_settings (provider, minimum_deposit_minor, currency, updated_at) VALUES ($1,$2,'USD',NOW()) " +
        "ON CONFLICT (provider) DO UPDATE SET minimum_deposit_minor=EXCLUDED.minimum_deposit_minor,updated_at=NOW()",
        [provider, minor]
      );
      return sendJson(res, 200, { ok: true, provider, minimumDepositMinor: minor });
    }
    const [jap, proxycheapProvider, cloudzyStatus, settings] = await Promise.all([
      readProvider("justanotherpanel"),
      readProxyCheap(),
      readCloudzy(),
      pool.query(
        "SELECT provider, minimum_deposit_minor FROM vf_supplier_funding_settings WHERE provider = ANY($1::text[])",
        [["justanotherpanel"]]
      )
    ]);
    const providers = [{
      provider: "justanotherpanel", label: "JustAnotherPanel", connected: jap.connected, supportsFundingSettings: true,
      message: jap.message, balance: jap.balance, currency: jap.currency,
      eligibleCount: jap.eligibleCount, totalServices: jap.totalServices,
      catalogueLabel: "SMM services"
    }, proxycheapProvider];
    const minimumDeposits = Object.fromEntries(settings.rows.map(row => [
      row.provider, row.minimum_deposit_minor == null ? null : Number(row.minimum_deposit_minor)
    ]));
    return sendJson(res, 200, { ok: true, updatedAt: new Date().toISOString(), providers, minimumDeposits, cloudzy: cloudzyStatus });
  } catch (error) {
    console.error("[admin/suppliers]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Supplier report is temporarily unavailable." });
  }
};
