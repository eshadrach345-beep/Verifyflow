"use strict";

const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { readProvider } = require("../../lib/smm-catalog");
const proxycheap = require("../../lib/proxycheap");
const fivesim = require("../../lib/fivesim");
const namesilo = require("../../lib/namesilo");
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
async function readProxyCheap() {
  if (!process.env.PROXYCHEAP_API_KEY || !process.env.PROXYCHEAP_API_SECRET) {
    return { provider: "proxycheap", label: "Proxy-Cheap", connected: false, supportsFundingSettings: false,
      message: "Both Proxy-Cheap API credentials are required.", balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Proxy services" };
  }

  // The catalogue endpoint is the primary connection check. Account balance
  // is optional: a balance permission/endpoint failure must not mark a valid
  // catalogue connection as disconnected.
  let catalogue;
  try {
    catalogue = await proxycheap.getServices();
  } catch (error) {
    const errorCode = String(error?.code || "PROXYCHEAP_CATALOGUE_UNAVAILABLE").slice(0, 80);
    return { provider: "proxycheap", label: "Proxy-Cheap", connected: false, supportsFundingSettings: false,
      message: error.status === 401
        ? "Proxy-Cheap rejected the API credentials."
        : "Proxy-Cheap catalogue request failed (" + errorCode + ").",
      balance: null, currency: "USD", eligibleCount: 0, totalServices: null, catalogueLabel: "Proxy services" };
  }

  const rows = Array.isArray(catalogue) ? catalogue : Array.isArray(catalogue?.items) ? catalogue.items :
    Array.isArray(catalogue?.services) ? catalogue.services : Array.isArray(catalogue?.data) ? catalogue.data : [];
  let account = null;
  let balanceErrorCode = null;
  try {
    account = await proxycheap.getBalance();
  } catch (balanceError) {
    balanceErrorCode = String(balanceError?.code || "PROXYCHEAP_BALANCE_UNAVAILABLE").slice(0, 80);
  }
  const balance = Number(account?.balance);
  const balanceAvailable = Number.isFinite(balance);
  const message = balanceErrorCode
    ? "Proxy-Cheap API and catalogue connected; balance unavailable (" + balanceErrorCode + ")."
    : balanceAvailable
      ? "Proxy-Cheap API connected. Service catalogue and account balance verified."
      : "Proxy-Cheap API and service catalogue connected; no numeric account balance was returned.";
  return { provider: "proxycheap", label: "Proxy-Cheap", connected: true, supportsFundingSettings: false,
    message, balance: balanceAvailable ? balance : null, currency: "USD",
    eligibleCount: rows.length, totalServices: rows.length, catalogueLabel: "Proxy services" };
}

async function readFiveSim() {
  if (!process.env.FIVESIM_API_KEY) {
    return { provider: "fivesim", label: "FiveSIM", connected: false, supportsFundingSettings: false,
      message: "FiveSIM API credentials are not configured.", balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "OTP offers" };
  }
  try {
    // Authenticated profile + read-only live catalogue checks. No number is purchased.
    // Keep catalogue reachability separate from the authenticated account
    // profile check. Public catalogue endpoints can be healthy even when the
    // supplier account endpoint has a transient network problem.
    const [profileResult, countriesResult] = await Promise.allSettled([
      fivesim.request("/user/profile"),
      fivesim.getCountries()
    ]);
    if (countriesResult.status === "rejected") throw countriesResult.reason;
    const countries = countriesResult.value;
    const market = countries.find(country => country.code === "ng") || countries[0] || null;
    const offers = market ? await fivesim.getOtpOffers(market.providerCountry) : [];
    if (profileResult.status === "rejected") {
      const code = String(profileResult.reason?.code || "FIVESIM_PROFILE_CHECK_FAILED").slice(0, 80);
      return {
        provider: "fivesim", label: "FiveSIM", connected: false, supportsFundingSettings: false,
        message: "FiveSIM catalogue is reachable (" + offers.length + " live offers), but authenticated account verification failed (" + code + ").",
        balance: null, currency: "USD", eligibleCount: offers.length, totalServices: offers.length,
        catalogueLabel: market?.code === "ng" ? "Nigeria OTP offers" : "OTP offers"
      };
    }
    const profilePayload = profileResult.value;
    const profileData = profilePayload?.data && typeof profilePayload.data === "object"
      ? profilePayload.data : profilePayload;
    const profile = profileData?.user && typeof profileData.user === "object"
      ? profileData.user : profileData;
    const balanceValue = Number(profile?.balance);
    const balanceAvailable = Number.isFinite(balanceValue);
    return {
      provider: "fivesim", label: "FiveSIM", connected: true, supportsFundingSettings: false,
      message: balanceAvailable
        ? "FiveSIM authentication, account balance and live OTP catalogue verified."
        : "FiveSIM authentication and live OTP catalogue verified; no numeric balance was returned.",
      balance: balanceAvailable ? balanceValue : null, currency: "USD",
      eligibleCount: offers.length, totalServices: offers.length,
      catalogueLabel: market?.code === "ng" ? "Nigeria OTP offers" : "OTP offers"
    };
  } catch (error) {
    const code = String(error?.code || "FIVESIM_CONNECTION_FAILED").slice(0, 80);
    return {
      provider: "fivesim", label: "FiveSIM", connected: false, supportsFundingSettings: false,
      message: "FiveSIM connection check failed (" + code + ").",
      balance: null, currency: "USD", eligibleCount: 0, totalServices: null, catalogueLabel: "OTP offers"
    };
  }
}

async function readNameSilo() {
  if (!namesilo.configured()) {
    return { provider: "namesilo", label: "NameSilo", connected: false, supportsFundingSettings: false,
      message: "The domain registrar connection is not configured.", balance: null, currency: "USD",
      eligibleCount: 0, totalServices: null, catalogueLabel: "Domain extensions" };
  }
  try {
    const prices = await namesilo.getPrices();
    const cacheInfo = namesilo.getPriceCacheInfo();
    const registrationCount = prices.filter(item => Number(item.registrationUsd) > 0).length;
    return {
      provider: "namesilo", label: "NameSilo", connected: Array.isArray(prices) && prices.length > 0,
      supportsFundingSettings: false,
      message: cacheInfo.stale
        ? "Domain pricing loaded from the last verified cache; refresh the live registrar connection."
        : "Domain registrar authentication and pricing catalogue verified.",
      balance: null, currency: "USD", eligibleCount: registrationCount,
      totalServices: prices.length, catalogueLabel: "Domain extensions"
    };
  } catch (error) {
    const code = String(error?.code || "NAMESILO_CONNECTION_FAILED").slice(0, 80);
    return {
      provider: "namesilo", label: "NameSilo", connected: false, supportsFundingSettings: false,
      message: "Domain registrar connection check failed (" + code + ").",
      balance: null, currency: "USD", eligibleCount: 0, totalServices: null, catalogueLabel: "Domain extensions"
    };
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
    const [jap, proxycheapProvider, fivesimProvider, namesiloProvider, settings] = await Promise.all([
      readProvider("justanotherpanel"),
      readProxyCheap(),
      readFiveSim(),
      readNameSilo(),
      pool.query(
        "SELECT provider, minimum_deposit_minor FROM vf_supplier_funding_settings WHERE provider = ANY($1::text[])",
        [["justanotherpanel"]]
      )
    ]);
    const providers = [
      fivesimProvider,
      namesiloProvider,
      {
        provider: "justanotherpanel", label: "JustAnotherPanel", connected: jap.connected, supportsFundingSettings: true,
        message: jap.message, balance: jap.balance, currency: jap.currency,
        eligibleCount: jap.eligibleCount, totalServices: jap.totalServices,
        catalogueLabel: "SMM services"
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
