"use strict";

const { randomBytes } = require("node:crypto");
const { getPool, getSessionUser, sendJson, sameOrigin, readJson } = require("../../lib/auth");
const {
  getCloudzyCatalog, quotePlan, createServer, listServers, deleteServer,
  extractServerId
} = require("../../lib/cloudzy");

const MAX_COST_CENTS = 500;
const LOCK_KEY = 2026112501;

function adminEmails() {
  return String(process.env.VERIFYFLOW_ADMIN_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
}
function serverHostname(server) {
  return String(server?.hostname || server?.name || server?.label || "").trim().toLowerCase();
}
function findByHostname(servers, hostname) {
  return (Array.isArray(servers) ? servers : []).find(server => serverHostname(server) === hostname.toLowerCase()) || null;
}
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  if (process.env.VERIFYFLOW_CLOUDZY_ENABLED !== "true" || process.env.CLOUDZY_LIFECYCLE_TEST_ENABLED !== "true") {
    return sendJson(res, 404, { ok: false, error: "Cloudzy lifecycle testing is disabled." });
  }

  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Submit a valid test confirmation." }); }
  if (body.confirm !== "CREATE_AND_DELETE_ONE_TEST_SERVER") {
    return sendJson(res, 400, { ok: false, error: "Explicit test confirmation is required." });
  }

  let client;
  let locked = false;
  let serverId = "";
  let hostname = "";
  let cleanupVerified = false;
  let created = false;
  let quote = null;
  let planName = "";
  let regionName = "";

  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    const allowed = adminEmails();
    if (!allowed.length) return sendJson(res, 503, { ok: false, error: "Admin access is not configured." });
    if (!allowed.includes(String(user.email || "").toLowerCase())) {
      return sendJson(res, 403, { ok: false, error: "You do not have admin access." });
    }

    client = await getPool().connect();
    const lock = await client.query("SELECT pg_try_advisory_lock($1) AS locked", [LOCK_KEY]);
    locked = lock.rows?.[0]?.locked === true;
    if (!locked) return sendJson(res, 409, { ok: false, error: "A Cloudzy lifecycle test is already running." });

    const catalog = await getCloudzyCatalog();
    const candidate = catalog.plans
      .filter(plan => plan.inStock !== false && plan.billingCycles?.some(cycle => cycle.billingCycle === "hourly" && cycle.available === true))
      .map(plan => ({ plan, os: plan.osTemplates.find(item => item.family === "linux") || plan.osTemplates[0] }))
      .filter(item => item.os && catalog.regions.length)
      .sort((a, b) => a.plan.priceCents - b.plan.priceCents)[0];
    if (!candidate) return sendJson(res, 409, { ok: false, error: "No in-stock Cloudzy plan with hourly billing and a compatible OS is available." });

    const region = catalog.regions[0];
    planName = candidate.plan.name;
    regionName = region.name;
    quote = await quotePlan({
      planId: candidate.plan.id, region: region.id, billingCycle: "hourly", includeIpv4: true
    });
    if (quote.currency !== "USD" || quote.grandTotalCents > MAX_COST_CENTS) {
      return sendJson(res, 409, {
        ok: false, error: "The live Cloudzy hourly quote exceeds the authorised US$5 test limit.",
        quotedCostCents: quote.grandTotalCents, currency: quote.currency, maximumCostCents: MAX_COST_CENTS
      });
    }

    hostname = "vf-cleanup-" + Date.now().toString(36) + "-" + randomBytes(3).toString("hex");
    try {
      const createdServer = await createServer({
        planId: candidate.plan.id, region: region.id, hostname,
        billingCycle: "hourly", osTemplateId: candidate.os.id
      }, "vf-cloudzy-test-" + randomBytes(16).toString("hex"));
      serverId = extractServerId(createdServer);
      created = Boolean(serverId);
      if (!serverId) {
        const found = findByHostname(await listServers(), hostname);
        serverId = extractServerId(found);
        created = Boolean(serverId);
      }
    } catch (error) {
      if (error.code !== "CLOUDZY_OUTCOME_UNKNOWN") throw error;
      const found = findByHostname(await listServers(), hostname);
      serverId = extractServerId(found);
      created = Boolean(serverId);
      if (!serverId) {
        return sendJson(res, 503, {
          ok: false, error: "Cloudzy did not confirm the create result. No retry was attempted to avoid a duplicate server.",
          createOutcomeUnknown: true, cleanupVerified: false
        });
      }
    }

    if (!serverId) {
      return sendJson(res, 502, { ok: false, error: "Cloudzy did not return a server ID; creation could not be safely reconciled." });
    }

    try {
      await deleteServer(serverId);
    } catch (error) {
      return sendJson(res, 502, {
        ok: false, error: "The test server was created, but Cloudzy did not confirm deletion. Remove it in the Cloudzy dashboard.",
        serverId, hostname, cleanupVerified: false, providerCode: error.code || "CLOUDZY_DELETE_FAILED"
      });
    }

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const remaining = await listServers();
      if (!remaining.some(item => extractServerId(item) === serverId || serverHostname(item) === hostname.toLowerCase())) {
        cleanupVerified = true;
        break;
      }
      await wait(1500);
    }

    return sendJson(res, cleanupVerified ? 200 : 502, {
      ok: cleanupVerified, created, deleted: cleanupVerified, cleanupVerified,
      ...(cleanupVerified ? {} : { error: "Cloudzy accepted deletion but the server is still listed. Remove it manually in the Cloudzy dashboard.", serverId, hostname }),
      planName, regionName, billingCycle: "hourly",
      quotedCostCents: quote.grandTotalCents, currency: quote.currency,
      maximumCostCents: MAX_COST_CENTS
    });
  } catch (error) {
    console.error("[admin/cloudzy-lifecycle-test]", error.code || "CLOUDZY_TEST_FAILED");
    return sendJson(res, error.status === 400 ? 400 : error.status === 409 ? 409 : 503, {
      ok: false, error: "Cloudzy lifecycle test could not be completed safely.",
      providerCode: error.code || "CLOUDZY_TEST_FAILED",
      ...(serverId && !cleanupVerified ? { serverId, hostname, cleanupVerified: false } : {})
    });
  } finally {
    if (locked && client) await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    client?.release();
  }
};
