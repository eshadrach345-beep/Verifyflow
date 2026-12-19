"use strict";

const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { readProvider } = require("../../lib/smm-catalog");
const proxycheap = require("../../lib/proxycheap");
const fivesim = require("../../lib/fivesim");
const herosms = require("../../lib/herosms");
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

async function readHeroSms() {
  const services = herosms.enabledServices().map(herosms.serviceName).join(", ");
  const base = { provider: "herosms", label: "HeroSMS", supportsFundingSettings: false, currency: "USD",
    eligibleCount: herosms.enabledServices().length, totalServices: null, catalogueLabel: "Services sold" };
  if (!process.env.HEROSMS_API_KEY) {
    return { ...base, connected: false, statusLabel: "API key missing", statusClass: "failed", balance: null,
      message: "HEROSMS_API_KEY is not available to this deployment." };
  }
  const selling = process.env.HEROSMS_FULFILMENT_ENABLED === "true" && process.env.HEROSMS_AUTOBUY_CONFIRMED === "true";
  try {
    const cents = await herosms.getBalanceCents();
    return { ...base, connected: true, statusLabel: "Account verified", statusClass: "completed", balance: cents / 100,
      message: "HeroSMS account and balance verified. " + (selling ? "Selling: " + services + "." : "Switched off; not selling.") };
  } catch (error) {
    const code = String(error?.code || "HEROSMS_BALANCE_UNAVAILABLE").slice(0, 80);
    return { ...base, connected: false, statusLabel: "Not connected", statusClass: "failed", balance: null,
      message: "HeroSMS balance check failed (" + code + ")." };
  }
}

async function readFiveSim() {
  if (!process.env.FIVESIM_API_KEY) {
    return { provider: "fivesim", label: "FiveSIM", connected: false, catalogueConnected: false,
      authenticationVerified: false, statusLabel: "API key missing", statusClass: "failed",
      supportsFundingSettings: false, message: "FIVESIM_API_KEY is not available to this deployment.",
      balance: null, currency: "USD", eligibleCount: 0, totalServices: null, catalogueLabel: "OTP offers" };
  }

  // Keep the authenticated account/profile check separate from the public
  // guest catalogue. A guest-catalogue success must never be reported as proof
  // that the private account credential works, and a profile network failure
  // must not hide the fact that the public OTP catalogue is reachable.
  const [profileResult, countriesResult] = await Promise.allSettled([
    fivesim.request("/user/profile"),
    fivesim.getCountries()
  ]);

  const profileError = profileResult.status === "rejected" ? profileResult.reason : null;
  const countriesError = countriesResult.status === "rejected" ? countriesResult.reason : null;
  const countries = countriesResult.status === "fulfilled" ? countriesResult.value : [];
  const market = countries.find(country => country.code === "ng") || countries[0] || null;

  let offers = [];
  let catalogueError = countriesError;
  if (!catalogueError && market) {
    try {
      offers = await fivesim.getOtpOffers(market.providerCountry);
    } catch (error) {
      catalogueError = error;
    }
  } else if (!catalogueError && !market) {
    catalogueError = Object.assign(new Error("FiveSIM returned no usable countries."), {
      code: "FIVESIM_COUNTRIES_EMPTY"
    });
  }

  const authenticationVerified = profileResult.status === "fulfilled";
  const catalogueConnected = !catalogueError;
  let profile = null;
  if (authenticationVerified) {
    const profilePayload = profileResult.value;
    const profileData = profilePayload?.data && typeof profilePayload.data === "object"
      ? profilePayload.data : profilePayload;
    profile = profileData?.user && typeof profileData.user === "object"
      ? profileData.user : profileData;
  }

  const balanceValue = Number(profile?.balance);
  const balanceAvailable = authenticationVerified && Number.isFinite(balanceValue);
  const eligibleCount = offers.length;
  let message;
  if (authenticationVerified && catalogueConnected) {
    message = balanceAvailable
      ? "FiveSIM account authentication, balance and live OTP catalogue verified."
      : "FiveSIM account authentication and live OTP catalogue verified; no numeric balance was returned.";
  } else if (authenticationVerified) {
    const code = String(catalogueError?.code || "FIVESIM_CATALOGUE_UNAVAILABLE").slice(0, 80);
    message = "FiveSIM account authentication verified, but the public OTP catalogue check failed (" + code + ").";
  } else if (catalogueConnected) {
    const code = String(profileError?.code || "FIVESIM_PROFILE_CHECK_FAILED").slice(0, 80);
    message = "Public OTP catalogue reachable (" + eligibleCount + " Nigeria offers); authenticated account/profile check failed (" + code + "). The catalogue response does not verify that the API key can purchase numbers.";
  } else {
    const profileCode = String(profileError?.code || "FIVESIM_PROFILE_CHECK_FAILED").slice(0, 80);
    const catalogueCode = String(catalogueError?.code || "FIVESIM_CATALOGUE_UNAVAILABLE").slice(0, 80);
    message = "FiveSIM account authentication failed (" + profileCode + ") and the OTP catalogue check failed (" + catalogueCode + ").";
  }

  return {
    provider: "fivesim", label: "FiveSIM", connected: authenticationVerified,
    catalogueConnected, authenticationVerified,
    statusLabel: authenticationVerified ? "Account verified" : catalogueConnected ? "Catalogue only" : "Not connected",
    statusClass: authenticationVerified ? "completed" : catalogueConnected ? "warning" : "failed",
    supportsFundingSettings: false,
    message,
    balance: balanceAvailable ? balanceValue : null, currency: "USD",
    eligibleCount, totalServices: catalogueConnected ? eligibleCount : null,
    catalogueLabel: market?.code === "ng" ? "Nigeria OTP offers" : "OTP offers"
  };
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
    const [jap, proxycheapProvider, fivesimProvider, namesiloProvider, settings, herosmsProvider] = await Promise.all([
      readProvider("justanotherpanel"),
      readProxyCheap(),
      readFiveSim(),
      readNameSilo(),
      pool.query(
        "SELECT provider, minimum_deposit_minor FROM vf_supplier_funding_settings WHERE provider = ANY($1::text[])",
        [["justanotherpanel"]]
      ),
      readHeroSms()
    ]);
    const providers = [
      herosmsProvider,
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
