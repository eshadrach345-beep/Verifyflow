"use strict";

const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { readProvider } = require("../../lib/smm-catalog");
const proxycheap = require("../../lib/proxycheap");
const dynadot = require("../../lib/dynadot");
const openprovider = require("../../lib/openprovider");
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
async function readDynadot() {
  if (!dynadot.configured()) {
    return { provider: "dynadot", label: "Dynadot", connected: false, balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Domain extensions",
      message: "Dynadot production API credentials are not configured." };
  }
  try {
    const result = await dynadot.getTldPrices({ currency: "usd", page: 0, pageSize: 1 });
    const rows = Array.isArray(result?.data?.tld_price_list) ? result.data.tld_price_list :
      Array.isArray(result?.data?.tldPriceList) ? result.data.tldPriceList : [];
    return { provider: "dynadot", label: "Dynadot", connected: true, balance: null, currency: "USD",
      eligibleCount: rows.length, totalServices: rows.length, catalogueLabel: "Domain pricing sample",
      message: "Dynadot authenticated and returned its domain pricing catalogue. Account balance is not displayed because no verified balance endpoint is configured here." };
  } catch (error) {
    return { provider: "dynadot", label: "Dynadot", connected: false, balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Domain extensions",
      message: error.status === 401 ? "Dynadot rejected the configured API key." : "Dynadot API connection could not be verified." };
  }
}
async function readOpenprovider() {
  if (!openprovider.configured()) {
    return { provider: "openprovider", label: "Openprovider", connected: false, balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Business email domains",
      message: "Openprovider Business Email API credentials are not configured." };
  }
  try {
    const inventory = await openprovider.request("GET", "mailcow/domains/list", { query: { limit: 1, offset: 0 } });
    const total = Number.isSafeInteger(Number(inventory?.total)) ? Number(inventory.total) : 0;
    return { provider: "openprovider", label: "Openprovider", connected: true, balance: null, currency: "USD",
      eligibleCount: total, totalServices: total, catalogueLabel: "Business email domains",
      message: "Openprovider authenticated and its Business Email domain inventory was checked. Account balance is not displayed because no verified balance endpoint is configured here." };
  } catch (error) {
    return { provider: "openprovider", label: "Openprovider", connected: false, balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Business email domains",
      message: error.status === 401 ? "Openprovider rejected the configured API credentials." : "Openprovider Business Email API connection could not be verified." };
  }
}
async function readProxyCheap() {
  if (!process.env.PROXYCHEAP_API_KEY || !process.env.PROXYCHEAP_API_SECRET) {
    return { provider: "proxycheap", label: "ProxyCheap", connected: false, supportsFundingSettings: false,
      message: "Both ProxyCheap API credentials are required.", balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Mobile proxy packages" };
  }
  try {
    const [catalogue, account] = await Promise.all([proxycheap.getServices(), proxycheap.getBalance()]);
    const rows = Array.isArray(catalogue) ? catalogue : Array.isArray(catalogue?.items) ? catalogue.items :
      Array.isArray(catalogue?.services) ? catalogue.services : Array.isArray(catalogue?.data) ? catalogue.data : [];
    const balance = Number(account?.balance);
    return { provider: "proxycheap", label: "ProxyCheap", connected: true, supportsFundingSettings: false,
      message: "ProxyCheap API connected. Service catalogue and account balance verified.",
      balance: Number.isFinite(balance) ? balance : null, currency: account?.currency || null,
      eligibleCount: rows.length, totalServices: rows.length, catalogueLabel: "Proxy services" };
  } catch (error) {
    return { provider: "proxycheap", label: "ProxyCheap", connected: false, supportsFundingSettings: false,
      message: error.status === 401 ? "ProxyCheap rejected the API credentials." : "ProxyCheap API or catalogue could not be verified.",
      balance: null, currency: "USD", eligibleCount: 0, totalServices: null, catalogueLabel: "Mobile proxy packages" };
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
    const [dynadotStatus, openproviderStatus, jap, proxycheapProvider, settings] = await Promise.all([
      readDynadot(),
      readOpenprovider(),
      readProvider("justanotherpanel"),
      readProxyCheap(),
      pool.query(
        "SELECT provider, minimum_deposit_minor FROM vf_supplier_funding_settings WHERE provider = ANY($1::text[])",
        [["justanotherpanel"]]
      )
    ]);
    const providers = [
      dynadotStatus,
      {
        provider: "openprovider", label: "Openprovider", connected: openproviderStatus.connected,
        supportsFundingSettings: false, message: openproviderStatus.message, balance: null, currency: "USD",
        eligibleCount: openproviderStatus.eligibleCount, totalServices: openproviderStatus.totalServices,
        catalogueLabel: openproviderStatus.catalogueLabel
      },
      {
        provider: "justanotherpanel", label: "JustAnotherPanel", connected: jap.connected, supportsFundingSettings: true,
        message: jap.message, balance: jap.balance, currency: jap.currency,
        eligibleCount: jap.eligibleCount, totalServices: jap.totalServices, catalogueLabel: "Social and marketing services"
      },
      proxycheapProvider
    ];
    const minimumDeposits = Object.fromEntries(settings.rows.map(row => [
      row.provider, row.minimum_deposit_minor == null ? null : Number(row.minimum_deposit_minor)
    ]));
    return sendJson(res, 200, { ok: true, updatedAt: new Date().toISOString(), providers, minimumDeposits });
  } catch (error) {
    console.error("[admin/suppliers]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Supplier report is temporarily unavailable." });
  }
};
