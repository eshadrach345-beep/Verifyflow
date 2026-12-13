"use strict";

const { randomUUID } = require("node:crypto");
const { getPool, getSessionUser, sendJson, sameOrigin } = require("../lib/auth");
const { ensureWalletAccount, postWalletTransaction } = require("../lib/wallet");
const { PLANS, CREDIT_PACKS, CREDIT_PACK_DAYS, planQuote, FREE_CREDITS, WEBSITE_GENERATION_COST, SECTION_REWRITE_COST, slugify, cleanText, normalizeSite, normalizeContact, assignImages, allocateCredits, publicPlan,
  termFor, termCredits, DAYS_PER_MONTH, UNLIMITED_BUILDS_PER_30_DAYS, stockImagesForBrief } = require("../lib/website-builder");
const commerce = require("../lib/site-commerce");
const siteMedia = require("../lib/site-media");
const templates = require("../lib/site-templates");
const { ensureSiteSchema } = require("../lib/site-schema");
const websiteAi = require("../lib/website-ai");
const siteDomains = require("../lib/site-domains");
const { sendAdminTelegram } = require("../lib/telegram");
// Keeps a connected domain when a draft is saved or rebuilt (the editor never sends it).
const KEEP_DOMAIN = "||CASE WHEN site_data ? 'domain' THEN jsonb_build_object('domain',site_data->'domain') ELSE '{}'::jsonb END";
const { keepAlive } = require("../lib/memo-cache");

// A full build runs in the background (the browser polls for progress), so a
// dropped mobile connection never loses a website. Builds stop at JOB_BUDGET_MS,
// well inside the 300s function limit; anything still "processing" after
// STALE_MINUTES is treated as lost and its credits are returned.
const JOB_BUDGET_MS = 265000;
const STALE_MINUTES = 6;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEM_RE = /^[A-Za-z0-9_-]{16,100}$/;
let aiProbeCache = { key: "", endpoint: "", model: "", expiresAt: 0, ready: false };

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const part of req) {
    raw += part.toString();
    if (raw.length > 1600 * 1024) throw new Error("Website draft is too large.");
  }
  return raw ? JSON.parse(raw) : {};
}
function currentPlan(row) {
  if (!row || row.status !== "active" || new Date(row.ends_at).getTime() <= Date.now()) return PLANS.free;
  return PLANS[row.plan_code] || PLANS.free;
}
async function ensureCredits(db, userId) {
  await db.query(
    "INSERT INTO vf_website_builder_credit_accounts (user_id,free_credits_remaining) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING",
    [userId, FREE_CREDITS]
  );
}
async function recoverStaleUsage(db, userId) {
  const stale = await db.query(
    "SELECT id,free_credits_used,paid_credits_used FROM vf_website_builder_usage WHERE user_id=$1 AND status='processing' AND created_at < NOW()-($2 * INTERVAL '1 minute') FOR UPDATE",
    [userId, STALE_MINUTES]
  );
  if (!stale.rowCount) return 0;
  const freeToRestore = stale.rows.reduce((sum, row) => sum + Number(row.free_credits_used || 0), 0);
  const paidToRestore = stale.rows.reduce((sum, row) => sum + Number(row.paid_credits_used || 0), 0);
  await db.query(
    "UPDATE vf_website_builder_credit_accounts SET free_credits_remaining=free_credits_remaining+$2,paid_credits_remaining=paid_credits_remaining+$3,updated_at=NOW() WHERE user_id=$1",
    [userId, freeToRestore, paidToRestore]
  );
  await db.query(
    "UPDATE vf_website_builder_usage SET status='failed',error_code='REQUEST_TIMEOUT',completed_at=NOW() WHERE user_id=$1 AND id=ANY($2::uuid[]) AND status='processing'",
    [userId, stale.rows.map(row => row.id)]
  );
  return stale.rowCount;
}
async function expirePlan(db, userId) {
  const expired = await db.query(
    "UPDATE vf_website_builder_subscriptions SET status='expired',updated_at=NOW() WHERE user_id=$1 AND status='active' AND ends_at<=NOW() RETURNING id",
    [userId]
  );
  if (expired.rowCount) await db.query(
    "UPDATE vf_website_builder_credit_accounts SET paid_credits_remaining=0,paid_credits_expires_at=NULL,updated_at=NOW() WHERE user_id=$1 AND (paid_credits_expires_at IS NULL OR paid_credits_expires_at<=NOW())",
    [userId]
  );
}
async function verifyAiProvider(config) {
  const now = Date.now();
  if (aiProbeCache.key === config.key && aiProbeCache.endpoint === config.base &&
      aiProbeCache.model === config.model && aiProbeCache.expiresAt > now) {
    return aiProbeCache.ready;
  }
  let ready = false;
  try {
    // Verify the same OpenAI-compatible chat endpoint used for real builds.
    // Gemini's model metadata route is not a reliable test of chat-completion access.
    const response = await fetch(config.endpoint, {
      method: "POST",
      headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: "user", content: "Reply OK." }],
        max_tokens: 1
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (response.ok) {
      const result = await response.json();
      ready = Boolean(result?.choices?.[0]?.message);
    }
  } catch {}
  aiProbeCache = {
    key: config.key, endpoint: config.base, model: config.model,
    expiresAt: now + (ready ? 60000 : 15000), ready
  };
  return ready;
}
async function providerIsReady() {
  try { return await verifyAiProvider(aiConfig()); }
  catch { return false; }
}
async function snapshot(userId) {
  const aiReady = await providerIsReady();
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    await ensureCredits(db, userId);
    await recoverStaleUsage(db, userId);
    await expirePlan(db, userId);
    // node-postgres Client connections execute one query at a time. Keep these
    // reads sequential on the transaction's checked-out client; Promise.all on
    // one client queues queries and triggers pg deprecation warnings.
    const credits = await db.query(
      "SELECT free_credits_remaining,paid_credits_remaining,paid_credits_expires_at FROM vf_website_builder_credit_accounts WHERE user_id=$1",
      [userId]
    );
    const subs = await db.query(
      "SELECT plan_code,status,starts_at,ends_at,auto_renew,price_minor,term_months FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1",
      [userId]
    );
    const projects = await db.query(
      "SELECT id,name,business_name,business_type,business_description,design_style,publish_slug,published_at,created_at,updated_at,site_data FROM vf_website_builder_projects WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 30",
      [userId]
    );
    const usage = await db.query(
      "SELECT id,project_id,action,credits_used,status,error_code,created_at,CASE WHEN status='processing' THEN result_json->'progress' END AS progress FROM vf_website_builder_usage WHERE user_id=$1 ORDER BY created_at DESC LIMIT 12",
      [userId]
    );
    await db.query("COMMIT");
    const c0 = credits.rows[0] || { free_credits_remaining: FREE_CREDITS, paid_credits_remaining: 0 };
    const paidValid = c0.paid_credits_expires_at && new Date(c0.paid_credits_expires_at).getTime() > Date.now();
    const c = { ...c0, paid_credits_remaining: paidValid ? c0.paid_credits_remaining : 0 };
    const sub = subs.rows[0] || null;
    const plan = currentPlan(sub);
    return {
      plan: publicPlan(plan),
      subscription: sub ? {
        planCode: sub.plan_code, status: plan === PLANS.free ? "expired" : sub.status,
        startsAt: sub.starts_at, endsAt: sub.ends_at, autoRenew: false, priceMinor: Number(sub.price_minor), termMonths: Number(sub.term_months || 1)
      } : null,
      credits: {
        freeRemaining: Number(c.free_credits_remaining), paidRemaining: Number(c.paid_credits_remaining),
        totalRemaining: Number(c.free_credits_remaining) + Number(c.paid_credits_remaining),
        freeInitialGrant: FREE_CREDITS, websiteGenerationCost: WEBSITE_GENERATION_COST,
        paidCreditsExpireAt: c.paid_credits_expires_at || null
      },
      aiReady,
      projects: projects.rows.map(p => ({
        id: p.id, name: p.name, businessName: p.business_name, businessType: p.business_type,
        businessDescription: p.business_description, designStyle: p.design_style,
        publishSlug: p.publish_slug, publishedAt: p.published_at, createdAt: p.created_at,
        updatedAt: p.updated_at, siteData: normalizeSite(p.site_data || {}, { maxPages: 100 }),
        domain: p.site_data && p.site_data.domain && p.site_data.domain.name ? p.site_data.domain : null
      })),
      ownedDomains: await siteDomains.listOwned(userId).catch(() => []),
      usage: usage.rows.map(x => ({ id: x.id, projectId: x.project_id, action: x.action, creditsUsed: Number(x.credits_used), status: x.status, errorCode: x.error_code || null, progress: x.progress || null, createdAt: x.created_at })),
      activeJob: (() => {
        const job = usage.rows.find(x => x.status === "processing" && x.action === "generate_website");
        return job ? { id: job.id, projectId: job.project_id, progress: job.progress || null, createdAt: job.created_at } : null;
      })(),
      plans: Object.values(PLANS).filter(p => p.code !== "free").map(p => ({ ...publicPlan(p), quote: planQuote(p.code, sub),
        terms: publicPlan(p).terms.map(t => ({ ...t, quote: planQuote(p.code, sub, Date.now(), t.months) })) })),
      creditPacks: Object.values(CREDIT_PACKS).map(p => ({ ...p }))
    };
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { db.release(); }
}
function aiConfig() {
  const key = String(process.env.WEBSITE_BUILDER_AI_API_KEY || "").trim();
  const base = String(process.env.WEBSITE_BUILDER_AI_BASE_URL || "").trim().replace(/\/+$/, "");
  const model = cleanText(process.env.WEBSITE_BUILDER_AI_MODEL || "", 100);
  if (!key || !base || !model) {
    const e = new Error("Website Builder AI requires an API key, HTTPS base URL and model name.");
    e.code = "AI_NOT_CONFIGURED"; throw e;
  }
  let parsed;
  try { parsed = new URL(base); } catch {}
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    const e = new Error("The AI provider endpoint must be a valid HTTPS base URL.");
    e.code = "AI_CONFIG_INVALID"; throw e;
  }
  return { key, base, endpoint: base + "/chat/completions", model };
}
async function reserve(userId, projectId, idempotencyKey, action = "generate_website", cost = WEBSITE_GENERATION_COST) {
  if (!["generate_website", "rewrite_section"].includes(action) || !Number.isSafeInteger(cost) || cost < 1) {
    throw new Error("Invalid Website Builder credit action.");
  }
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    await ensureCredits(db, userId);
    await recoverStaleUsage(db, userId);
    await expirePlan(db, userId);
    const project = await db.query(
      "SELECT id,business_name,business_type,business_description,design_style,site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2 FOR UPDATE",
      [projectId, userId]
    );
    if (!project.rowCount) { await db.query("ROLLBACK"); return { error: "NOT_FOUND" }; }
    const prior = await db.query("SELECT id,status,result_json FROM vf_website_builder_usage WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE", [userId, idempotencyKey]);
    if (prior.rowCount) {
      await db.query("COMMIT");
      const row = prior.rows[0];
      if (row.status === "completed") return { duplicate: true, usageId: row.id, result: row.result_json };
      if (row.status === "processing") return { error: "PROCESSING", usageId: row.id };
      return { error: "FAILED_BEFORE", usageId: row.id };
    }
    const subQ = await db.query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [userId]);
    const activePlan = currentPlan(subQ.rows[0]);
    if (!activePlan.canBuild) { await db.query("ROLLBACK"); return { error: "PLAN_REQUIRED" }; }
    if (action === "generate_website" && activePlan.unlimited) {
      const recent = await db.query("SELECT COUNT(*)::int AS n FROM vf_website_builder_usage WHERE user_id=$1 AND action='generate_website' AND status<>'failed' AND created_at>NOW()-INTERVAL '30 days'", [userId]);
      if (recent.rows[0].n >= UNLIMITED_BUILDS_PER_30_DAYS) { await db.query("ROLLBACK"); return { error: "FAIR_USE" }; }
    }
    if (action === "generate_website") {
      // One full build at a time per account keeps credits and drafts predictable.
      const running = await db.query("SELECT id,project_id FROM vf_website_builder_usage WHERE user_id=$1 AND action='generate_website' AND status='processing' LIMIT 1", [userId]);
      if (running.rowCount) { await db.query("COMMIT"); return { error: "PROCESSING", usageId: running.rows[0].id, projectId: running.rows[0].project_id }; }
    }
    const q = await db.query("SELECT free_credits_remaining,paid_credits_remaining,paid_credits_expires_at FROM vf_website_builder_credit_accounts WHERE user_id=$1 FOR UPDATE", [userId]);
    const row = q.rows[0];
    const free = Number(row.free_credits_remaining || 0);
    const paid = row.paid_credits_expires_at && new Date(row.paid_credits_expires_at).getTime() > Date.now()
      ? Number(row.paid_credits_remaining || 0) : 0;
    const allocation = allocateCredits(free, paid, cost);
    if (!allocation) { await db.query("ROLLBACK"); return { error: "NO_CREDITS", available: free + paid }; }
    if (allocation.freeUsed > 0) {
      await db.query("UPDATE vf_website_builder_credit_accounts SET free_credits_remaining=free_credits_remaining-$2,updated_at=NOW() WHERE user_id=$1", [userId, allocation.freeUsed]);
    }
    if (allocation.paidUsed > 0) {
      await db.query("UPDATE vf_website_builder_credit_accounts SET paid_credits_remaining=paid_credits_remaining-$2,updated_at=NOW() WHERE user_id=$1", [userId, allocation.paidUsed]);
    }
    const usage = await db.query(
      "INSERT INTO vf_website_builder_usage (user_id,project_id,idempotency_key,action,credits_used,credit_source,free_credits_used,paid_credits_used,status,model) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'processing',$9) RETURNING id",
      [userId, projectId, idempotencyKey, action, cost, allocation.source, allocation.freeUsed, allocation.paidUsed, cleanText(process.env.WEBSITE_BUILDER_AI_MODEL || "unknown", 100)]
    );
    await db.query("COMMIT");
    const projectRow = project.rows[0];
    return { usageId: usage.rows[0].id, project: { ...projectRow, contact: normalizeContact(projectRow.site_data && projectRow.site_data.contact) } };
  } catch (error) { await db.query("ROLLBACK").catch(() => {}); throw error; }
  finally { db.release(); }
}
async function refund(userId, usageId, reason) {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    const q = await db.query("SELECT free_credits_used,paid_credits_used FROM vf_website_builder_usage WHERE id=$1 AND user_id=$2 AND status='processing' FOR UPDATE", [usageId, userId]);
    if (q.rowCount) {
      await db.query(
        "UPDATE vf_website_builder_credit_accounts SET free_credits_remaining=free_credits_remaining+$2,paid_credits_remaining=paid_credits_remaining+$3,updated_at=NOW() WHERE user_id=$1",
        [userId, Number(q.rows[0].free_credits_used || 0), Number(q.rows[0].paid_credits_used || 0)]
      );
      await db.query("UPDATE vf_website_builder_usage SET status='failed',error_code=$2,completed_at=NOW() WHERE id=$1", [usageId, cleanText(reason || "GENERATION_FAILED", 80)]);
    }
    await db.query("COMMIT");
  } catch (e) { await db.query("ROLLBACK").catch(() => {}); throw e; }
  finally { db.release(); }
}
async function creditSummary(userId) {
  const c = await getPool().query("SELECT free_credits_remaining,paid_credits_remaining FROM vf_website_builder_credit_accounts WHERE user_id=$1", [userId]);
  const row = c.rows[0] || { free_credits_remaining: 0, paid_credits_remaining: 0 };
  return { freeRemaining: Number(row.free_credits_remaining), paidRemaining: Number(row.paid_credits_remaining), totalRemaining: Number(row.free_credits_remaining) + Number(row.paid_credits_remaining) };
}
async function planFor(userId) {
  const s = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [userId]);
  return currentPlan(s.rows[0]);
}
const FRIENDLY_FAILURE = {
  AI_RATE_LIMITED: "The AI service is busy right now. Your credits were returned; please try again in a minute.",
  AI_TIMEOUT: "The AI service took too long to answer. Your credits were returned; please try again.",
  REQUEST_TIMEOUT: "The build took too long and was stopped. Your credits were returned; please try again."
};
function failureMessage(code) {
  return FRIENDLY_FAILURE[code] || "The website could not be generated this time. Your credits were returned; please try again.";
}

// Runs a full build. Progress is written to the usage row so any device can follow it.
async function runGenerationJob({ config, userId, projectId, usageId, project }) {
  const startedAt = Date.now();
  const writeProgress = progress => getPool().query(
    "UPDATE vf_website_builder_usage SET result_json=$3::jsonb WHERE id=$1 AND user_id=$2 AND status='processing'",
    [usageId, userId, JSON.stringify({ progress: { ...progress, startedAt } })]
  ).catch(() => {});
  try {
    const plan = await planFor(userId);
    const media = await siteMedia.mediaForBuild(getPool(), userId, projectId).catch(() => null);
    const generated = await websiteAi.generateWebsite({
      config, project, plan, media, onProgress: writeProgress, deadline: startedAt + JOB_BUDGET_MS
    });
    const brief = [project.business_type, project.business_description].join(" ");
    const previous = project.site_data || {};
    const site = { ...generated, contact: project.contact, domain: undefined };
    if (media && media.logo) site.brand = { ...(site.brand || {}), logo: media.logo.ref };
    // A store keeps the owner's real products, ordering and payment settings when it is rebuilt.
    if (previous.store && Array.isArray(previous.store.products) && previous.store.products.some(p => !p.sample)) {
      site.store = { ...previous.store };
    } else if (site.store) {
      const stock = stockImagesForBrief(brief, generated.kind);
      site.store = { ...(previous.store || {}), ...site.store, products: (site.store.products || []).slice(0, plan.maxProducts).map((p, i) => ({ ...p, images: p.images && p.images.length ? p.images : (stock.length ? [stock[i % stock.length].url] : []) })) };
      if (!site.store.ordering && project.contact && project.contact.whatsapp) site.store.ordering = { cart: true, whatsapp: true, whatsappNumber: project.contact.whatsapp };
    }
    const illustrated = assignImages(site, brief, { kind: generated.kind, photos: generated.photos || [], allowedMedia: media && media.logo ? [media.logo.ref] : [] });
    const data = normalizeSite(illustrated, { maxPages: plan.maxPages });
    // Remember what the AI saw in each photo, so the owner can see it and later builds reuse it.
    for (const photo of generated.photos || []) {
      const id = String(photo.ref || "").slice(6);
      if (siteMedia.UUID_RE.test(id) && (photo.alt || photo.use)) {
        await getPool().query("UPDATE vf_site_media SET ai_caption=$3,ai_use=$4 WHERE id=$1 AND user_id=$2", [id, userId, cleanText(photo.alt, 300), cleanText(photo.use, 40)]).catch(() => {});
      }
    }
    const db = await getPool().connect();
    try {
      await db.query("BEGIN");
      const saved = await db.query(
        "UPDATE vf_website_builder_projects SET site_data=$3::jsonb" + KEEP_DOMAIN + ",name=$4,updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING id",
        [projectId, userId, JSON.stringify(data), data.siteName]
      );
      if (!saved.rowCount) throw Object.assign(new Error("Website project disappeared during generation."), { code: "PROJECT_NOT_FOUND" });
      const completed = await db.query(
        "UPDATE vf_website_builder_usage SET status='completed',result_json=$3::jsonb,completed_at=NOW() WHERE id=$1 AND user_id=$2 AND status='processing' RETURNING id",
        [usageId, userId, JSON.stringify(data)]
      );
      if (!completed.rowCount) throw Object.assign(new Error("Website generation credit record could not be completed."), { code: "USAGE_CLOSED" });
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { db.release(); }
    return data;
  } catch (error) {
    await refund(userId, usageId, error.code || "AI_FAILED").catch(() => {});
    console.error("[website-builder/generate]", error.code || "AI_FAILED", cleanText(error.message, 200));
    return null;
  }
}

async function generate(user, body, res) {
  const projectId = String(body.projectId || ""), key = String(body.idempotencyKey || "");
  if (!UUID_RE.test(projectId) || !IDEM_RE.test(key)) return sendJson(res, 400, { ok: false, error: "Refresh the builder and try again." });
  let config;
  try { config = aiConfig(); } catch (e) { return sendJson(res, 503, { ok: false, code: e.code || "AI_CONFIG_INVALID", error: e.message }); }
  if (!(await verifyAiProvider(config))) {
    return sendJson(res, 503, { ok: false, code: "AI_PROVIDER_UNAVAILABLE", error: "The AI website service could not be reached. No credits were used; please try again shortly." });
  }
  const reservation = await reserve(user.id, projectId, key, "generate_website", WEBSITE_GENERATION_COST);
  if (reservation.error === "NOT_FOUND") return sendJson(res, 404, { ok: false, error: "Website project not found." });
  if (reservation.error === "PLAN_REQUIRED") return sendJson(res, 402, { ok: false, code: "PLAN_REQUIRED", error: "Choose a Website Builder plan to build with AI. Plans start from $5." });
  if (reservation.error === "FAIR_USE") return sendJson(res, 429, { ok: false, code: "FAIR_USE", error: "You've reached the Unlimited plan's fair-use limit of " + UNLIMITED_BUILDS_PER_30_DAYS + " full builds in 30 days. You can still edit, improve sections and publish." });
  if (reservation.error === "PROCESSING") return sendJson(res, 202, { ok: true, status: "processing", jobId: reservation.usageId, projectId: reservation.projectId || projectId, message: "A website build is already running." });
  if (reservation.error === "FAILED_BEFORE") return sendJson(res, 409, { ok: false, error: "That build already finished. Start a new build." });
  if (reservation.error === "NO_CREDITS") return sendJson(res, 402, { ok: false, code: "INSUFFICIENT_CREDITS", requiredCredits: WEBSITE_GENERATION_COST, availableCredits: reservation.available, error: "You need " + WEBSITE_GENERATION_COST + " AI credits for a full website build. Your draft is safe and manual editing stays free. Buy a credit pack or choose a plan to keep building with AI." });
  if (reservation.duplicate) return sendJson(res, 200, { ok: true, status: "completed", reused: true, jobId: reservation.usageId, siteData: reservation.result });
  const job = runGenerationJob({ config, userId: user.id, projectId, usageId: reservation.usageId, project: reservation.project });
  keepAlive(job);
  return sendJson(res, 202, { ok: true, status: "processing", jobId: reservation.usageId, projectId, credits: await creditSummary(user.id).catch(() => null) });
}

async function jobStatus(user, jobId, res) {
  if (!UUID_RE.test(jobId)) return sendJson(res, 400, { ok: false, error: "Invalid build reference." });
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    await recoverStaleUsage(db, user.id);
    await db.query("COMMIT");
  } catch { await db.query("ROLLBACK").catch(() => {}); }
  finally { db.release(); }
  const q = await getPool().query(
    "SELECT id,project_id,action,status,error_code,result_json,created_at,completed_at FROM vf_website_builder_usage WHERE id=$1 AND user_id=$2",
    [jobId, user.id]
  );
  if (!q.rowCount) return sendJson(res, 404, { ok: false, error: "Build not found." });
  const row = q.rows[0];
  const job = { id: row.id, projectId: row.project_id, action: row.action, status: row.status, createdAt: row.created_at, completedAt: row.completed_at };
  if (row.status === "processing") job.progress = row.result_json && row.result_json.progress || null;
  if (row.status === "failed") { job.errorCode = row.error_code || "AI_FAILED"; job.error = failureMessage(row.error_code); }
  const payload = { ok: true, job, credits: await creditSummary(user.id) };
  if (row.status === "completed" && row.action === "generate_website") {
    const project = await getPool().query("SELECT site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [row.project_id, user.id]);
    payload.siteData = normalizeSite((project.rows[0] && project.rows[0].site_data) || row.result_json || {}, { maxPages: 100 });
  }
  return sendJson(res, 200, payload);
}
async function rewriteSection(user, body, res) {
  const projectId = String(body.projectId || "");
  const key = String(body.idempotencyKey || "");
  const sectionId = cleanText(body.sectionId, 64).replace(/[^a-zA-Z0-9_-]/g, "");
  const instruction = cleanText(body.instruction, 300);
  if (!UUID_RE.test(projectId) || !IDEM_RE.test(key) || !sectionId) {
    return sendJson(res, 400, { ok: false, error: "Select a website section and try again." });
  }
  let config;
  try { config = aiConfig(); }
  catch (error) { return sendJson(res, 503, { ok: false, code: error.code || "AI_CONFIG_INVALID", error: error.message }); }
  if (!(await verifyAiProvider(config))) {
    return sendJson(res, 503, { ok: false, code: "AI_PROVIDER_UNAVAILABLE", error: "The configured AI key or model could not be verified. No credits were used." });
  }
  const reservation = await reserve(user.id, projectId, key, "rewrite_section", SECTION_REWRITE_COST);
  if (reservation.error === "NOT_FOUND") return sendJson(res, 404, { ok: false, error: "Website project not found." });
  if (reservation.error === "PLAN_REQUIRED") return sendJson(res, 402, { ok: false, code: "PLAN_REQUIRED", error: "Choose a Website Builder plan to use AI. Plans start from $5." });
  if (reservation.error === "PROCESSING") return sendJson(res, 409, { ok: false, error: "This AI edit is already processing. Refresh your project." });
  if (reservation.error === "NO_CREDITS") {
    return sendJson(res, 402, {
      ok: false, code: "INSUFFICIENT_CREDITS", requiredCredits: SECTION_REWRITE_COST,
      availableCredits: reservation.available,
      error: "You need 3 AI credits to improve a section. Your draft is safe and manual editing remains available; choose a plan for more AI help."
    });
  }
  if (reservation.duplicate) return sendJson(res, 200, { ok: true, reused: true, section: reservation.result?.section });
  try {
    const originalSite = normalizeSite(reservation.project.site_data || {}, { maxPages: 100 });
    const originalSection = originalSite.pages.flatMap(p => p.sections).find(s => s.id === sectionId);
    if (!originalSection) {
      await refund(user.id, reservation.usageId, "SECTION_NOT_FOUND");
      return sendJson(res, 404, { ok: false, error: "That section no longer exists. Refresh the editor and try again." });
    }
    const raw = await websiteAi.rewriteSection({ config, project: reservation.project, section: originalSection, instruction });
    const merged = { ...originalSection, ...raw, id: originalSection.id, type: originalSection.type, imageUrl: originalSection.imageUrl, imageAlt: originalSection.imageAlt };
    if (Array.isArray(raw.items)) {
      // Keep the pictures already placed on cards; the AI only writes words.
      merged.items = raw.items.map((item, index) => ({ ...(originalSection.items[index] || {}), ...(item || {}), imageUrl: (originalSection.items[index] || {}).imageUrl || "", imageAlt: (originalSection.items[index] || {}).imageAlt || "" }));
    }
    const updatedSection = normalizeSite({ siteName: "Section", brand: {}, pages: [{ title: "Section", sections: [merged] }] }, { maxPages: 1 }).pages[0].sections[0];
    const db = await getPool().connect();
    try {
      await db.query("BEGIN");
      const latest = await db.query("SELECT site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2 FOR UPDATE", [projectId, user.id]);
      if (!latest.rowCount) {
        await db.query("ROLLBACK");
        await refund(user.id, reservation.usageId, "PROJECT_NOT_FOUND");
        return sendJson(res, 404, { ok: false, error: "Website project not found." });
      }
      const siteData = normalizeSite(latest.rows[0].site_data || {}, { maxPages: 100 });
      const target = siteData.pages.flatMap(p => p.sections).find(s => s.id === sectionId);
      if (!target) {
        await db.query("ROLLBACK");
        await refund(user.id, reservation.usageId, "SECTION_NOT_FOUND");
        return sendJson(res, 409, { ok: false, error: "That section changed while the AI edit was running. Your credits were returned; refresh and try again." });
      }
      Object.assign(target, updatedSection, { id: target.id, type: target.type });
      await db.query(
        "UPDATE vf_website_builder_projects SET site_data=$3::jsonb,updated_at=NOW() WHERE id=$1 AND user_id=$2",
        [projectId, user.id, JSON.stringify(siteData)]
      );
      await db.query(
        "UPDATE vf_website_builder_usage SET status='completed',result_json=$3::jsonb,completed_at=NOW() WHERE id=$1 AND user_id=$2",
        [reservation.usageId, user.id, JSON.stringify({ section: updatedSection })]
      );
      const credits = await db.query(
        "SELECT free_credits_remaining,paid_credits_remaining FROM vf_website_builder_credit_accounts WHERE user_id=$1",
        [user.id]
      );
      await db.query("COMMIT");
      return sendJson(res, 200, {
        ok: true, section: updatedSection, siteData, cost: SECTION_REWRITE_COST,
        credits: {
          freeRemaining: Number(credits.rows[0].free_credits_remaining),
          paidRemaining: Number(credits.rows[0].paid_credits_remaining),
          totalRemaining: Number(credits.rows[0].free_credits_remaining) + Number(credits.rows[0].paid_credits_remaining)
        }
      });
    } catch (error) {
      await db.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { db.release(); }
  } catch (error) {
    await refund(user.id, reservation.usageId, error.code || "SECTION_REWRITE_FAILED").catch(() => {});
    console.error("[website-builder/rewrite]", error.code || error.message);
    return sendJson(res, error.status === 429 ? 503 : 502, {
      ok: false, code: "AI_REWRITE_FAILED", error: "The section could not be improved. Any reserved credits have been returned."
    });
  }
}

// Buy, renew early, or upgrade a plan from the wallet. Unused credits are kept.
async function subscribe(user, body, res) {
  const plan = PLANS[String(body.planCode || "").toLowerCase()];
  if (!plan || plan.code === "free") return sendJson(res, 400, { ok: false, error: "Choose a paid plan." });
  const term = termFor(body.months || 1);
  if (!term) return sendJson(res, 400, { ok: false, error: "Choose 1, 3, 6, 12 or 24 months." });
  const days = term.months * DAYS_PER_MONTH, credits = termCredits(plan, term.months);
  let config;
  try { config = aiConfig(); }
  catch {
    return sendJson(res, 503, { ok: false, code: "AI_NOT_CONFIGURED", error: "Premium upgrades are temporarily unavailable until VerifyFlow connects its AI website service. Your wallet will not be charged." });
  }
  if (!(await verifyAiProvider(config))) {
    return sendJson(res, 503, { ok: false, code: "AI_PROVIDER_UNAVAILABLE", error: "The AI website service could not be reached. Your wallet will not be charged; please try again shortly." });
  }
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Plan purchases are available on the live website only." });
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    await ensureWalletAccount(db, user.id);
    await ensureCredits(db, user.id);
    await recoverStaleUsage(db, user.id);
    await expirePlan(db, user.id);
    const activeQ = await db.query("SELECT id,plan_code,status,starts_at,ends_at,price_minor FROM vf_website_builder_subscriptions WHERE user_id=$1 AND status='active' AND ends_at>NOW() FOR UPDATE", [user.id]);
    const active = activeQ.rows[0] || null;
    const quote = planQuote(plan.code, active, Date.now(), term.months);
    if (quote.kind === "downgrade") { await db.query("ROLLBACK"); return sendJson(res, 409, { ok: false, error: "You can move to a smaller plan when your current plan ends." }); }
    const charge = quote.chargeMinor;
    const w = await db.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE", [user.id]);
    const balance = Number(w.rows[0]?.balance_minor || 0);
    if (balance < charge) { await db.query("ROLLBACK"); return sendJson(res, 402, { ok: false, code: "WALLET_INSUFFICIENT_FUNDS", balanceMinor: balance, requiredMinor: charge, error: "Your wallet needs $" + (charge / 100).toFixed(2) + " for this. Top up your wallet and try again." }); }
    if (active) await db.query("UPDATE vf_website_builder_subscriptions SET status='cancelled',updated_at=NOW() WHERE id=$1", [active.id]);
    const id = randomUUID(), reference = "VFWB_" + id.replace(/-/g, "").toUpperCase();
    // Early renewal stacks the new term on top of the current end date; buying or upgrading starts now.
    const startEnd = quote.kind === "renew" ? new Date(active.ends_at) : new Date();
    const inserted = await db.query(
      "INSERT INTO vf_website_builder_subscriptions (id,user_id,plan_code,status,price_minor,starts_at,ends_at,auto_renew,payment_reference,term_months) VALUES ($1,$2,$3,'active',$4,NOW(),$5::timestamptz+($7 * INTERVAL '1 day'),FALSE,$6,$8) RETURNING starts_at,ends_at",
      [id, user.id, plan.code, charge, startEnd.toISOString(), reference, days, term.months]
    );
    const label = quote.kind === "renew" ? "renewal" : quote.kind === "upgrade" ? "upgrade" : "plan";
    const debit = await postWalletTransaction(db, {
      userId: user.id, amountMinor: -charge, type: "purchase",
      referenceType: "website_builder_subscription", referenceId: id,
      description: "Website Builder " + plan.name + " " + label + " (" + term.label + ")",
      metadata: { planCode: plan.code, months: term.months, subscriptionId: id, paymentReference: reference, currency: "USD", kind: quote.kind, creditMinor: quote.creditMinor || 0 }
    });
    if (!debit.applied) throw new Error("Duplicate Website Builder wallet transaction.");
    // Keep any unused paid credits (plan or credit packs) and add this term's credits.
    // Unlimited plans get a balance that cannot run out (fair use is checked per build).
    await db.query(
      "UPDATE vf_website_builder_credit_accounts SET paid_credits_remaining=" + (plan.unlimited ? "$2" : "LEAST(2000000000,(CASE WHEN paid_credits_expires_at>NOW() THEN paid_credits_remaining ELSE 0 END)+$2)") + "," +
      "paid_credits_expires_at=GREATEST(COALESCE(paid_credits_expires_at,$3::timestamptz),$3::timestamptz),updated_at=NOW() WHERE user_id=$1",
      [user.id, credits, inserted.rows[0].ends_at]
    );
    await db.query("COMMIT");
    const creditText = plan.unlimited ? "unlimited AI credits" : credits.toLocaleString("en-US") + " AI credits";
    const message = quote.kind === "renew" ? plan.name + " renewed — " + term.label + " added, with " + creditText + "."
      : quote.kind === "upgrade" ? "Upgraded to " + plan.name + " for " + term.label + ". The unused part of your old plan was taken off the price."
      : plan.name + " is active for " + term.label + " with " + creditText + ".";
    return sendJson(res, 200, { ok: true, message, chargedMinor: charge, subscription: { planCode: plan.code, status: "active", startsAt: inserted.rows[0].starts_at, endsAt: inserted.rows[0].ends_at, autoRenew: false }, plan: publicPlan(plan), walletBalanceMinor: balance - charge });
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    console.error("[website-builder/subscribe]", e.code || e.message);
    return sendJson(res, 503, { ok: false, error: "The plan could not be activated. Your wallet was not charged; please try again." });
  } finally { db.release(); }
}

// One-time credit top-up from the wallet.
async function buyCredits(user, body, res) {
  const pack = CREDIT_PACKS[String(body.packCode || "").toLowerCase()];
  if (!pack) return sendJson(res, 400, { ok: false, error: "Choose a credit pack." });
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Credit purchases are available on the live website only." });
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    await ensureWalletAccount(db, user.id);
    await ensureCredits(db, user.id);
    await expirePlan(db, user.id);
    const w = await db.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE", [user.id]);
    const balance = Number(w.rows[0]?.balance_minor || 0);
    if (balance < pack.priceMinor) { await db.query("ROLLBACK"); return sendJson(res, 402, { ok: false, code: "WALLET_INSUFFICIENT_FUNDS", balanceMinor: balance, requiredMinor: pack.priceMinor, error: "Your wallet needs $" + (pack.priceMinor / 100).toFixed(2) + " for " + pack.name + ". Top up your wallet and try again." }); }
    const id = randomUUID();
    const debit = await postWalletTransaction(db, {
      userId: user.id, amountMinor: -pack.priceMinor, type: "purchase",
      referenceType: "website_builder_credits", referenceId: id,
      description: "Website Builder " + pack.name,
      metadata: { packCode: pack.code, credits: pack.credits, currency: "USD" }
    });
    if (!debit.applied) throw new Error("Duplicate Website Builder credit purchase.");
    const updated = await db.query(
      "UPDATE vf_website_builder_credit_accounts SET paid_credits_remaining=(CASE WHEN paid_credits_expires_at>NOW() THEN paid_credits_remaining ELSE 0 END)+$2," +
      "paid_credits_expires_at=GREATEST(COALESCE(paid_credits_expires_at,NOW()),NOW()+($3 * INTERVAL '1 day')),updated_at=NOW() WHERE user_id=$1 RETURNING free_credits_remaining,paid_credits_remaining,paid_credits_expires_at",
      [user.id, pack.credits, CREDIT_PACK_DAYS]
    );
    await db.query("COMMIT");
    const row = updated.rows[0];
    return sendJson(res, 200, {
      ok: true, message: pack.credits + " AI credits added.", chargedMinor: pack.priceMinor, walletBalanceMinor: balance - pack.priceMinor,
      credits: { freeRemaining: Number(row.free_credits_remaining), paidRemaining: Number(row.paid_credits_remaining), totalRemaining: Number(row.free_credits_remaining) + Number(row.paid_credits_remaining), paidCreditsExpireAt: row.paid_credits_expires_at }
    });
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    console.error("[website-builder/buy-credits]", e.code || e.message);
    return sendJson(res, 503, { ok: false, error: "The credits could not be added. Your wallet was not charged; please try again." });
  } finally { db.release(); }
}
// ---------- Custom domains (only domains bought on VerifyFlow) ----------
async function projectWithPlan(userId, projectId) {
  const q = await getPool().query("SELECT id,name,publish_slug,published_at,site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [projectId, userId]);
  const sub = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [userId]);
  return { project: q.rows[0] || null, plan: currentPlan(sub.rows[0]) };
}
async function saveDomainState(userId, projectId, domain) {
  const value = domain ? JSON.stringify(domain) : null;
  await getPool().query(
    value
      ? "UPDATE vf_website_builder_projects SET site_data=jsonb_set(COALESCE(site_data,'{}'::jsonb),'{domain}',$3::jsonb,true),published_site_data=CASE WHEN published_site_data IS NULL THEN NULL ELSE jsonb_set(published_site_data,'{domain}',$3::jsonb,true) END,updated_at=NOW() WHERE id=$1 AND user_id=$2"
      : "UPDATE vf_website_builder_projects SET site_data=COALESCE(site_data,'{}'::jsonb)-'domain',published_site_data=CASE WHEN published_site_data IS NULL THEN NULL ELSE published_site_data-'domain' END,updated_at=NOW() WHERE id=$1 AND user_id=$2",
    value ? [projectId, userId, value] : [projectId, userId]
  );
}
async function connectDomain(user, body, res) {
  const projectId = String(body.projectId || ""), domain = siteDomains.normalizeDomain(body.domain);
  if (!UUID_RE.test(projectId) || !domain) return sendJson(res, 400, { ok: false, error: "Choose a website and one of your domains." });
  if (process.env.VERCEL_ENV === "preview") return sendJson(res, 503, { ok: false, error: "Domains can be connected on the live website only." });
  const { project, plan } = await projectWithPlan(user.id, projectId);
  if (!project) return sendJson(res, 404, { ok: false, error: "Website project not found." });
  if (!plan.customDomain) return sendJson(res, 402, { ok: false, code: "PLAN_REQUIRED", error: "Connecting your own domain is included in the Starter, Pro and Business plans." });
  if (!project.published_at) return sendJson(res, 409, { ok: false, error: "Publish your website first, then connect your domain." });
  if (!(await siteDomains.ownedDomain(user.id, domain))) {
    return sendJson(res, 403, { ok: false, code: "DOMAIN_NOT_OWNED", error: "Only domains bought on VerifyFlow can be connected. Get " + domain + " or another name from our domain store first." });
  }
  const clash = await getPool().query("SELECT id,name FROM vf_website_builder_projects WHERE site_data->'domain'->>'name'=$1 AND id<>$2 LIMIT 1", [domain, projectId]);
  if (clash.rowCount) return sendJson(res, 409, { ok: false, error: domain + " is already connected to “" + clash.rows[0].name + "”. Disconnect it there first." });
  const previous = project.site_data && project.site_data.domain && project.site_data.domain.name;
  try {
    if (previous && previous !== domain && siteDomains.vercelConfigured()) await siteDomains.removeFromVercel(previous).catch(() => {});
    await siteDomains.pointDnsToVercel(domain);
    let automatic = false;
    if (siteDomains.vercelConfigured()) { await siteDomains.addToVercel(domain); automatic = true; }
    else {
      await sendAdminTelegram("🌐 Website Builder domain to activate\n\nCustomer site: " + project.name + "\nDomain: " + domain +
        "\n\nDNS is already pointed at Vercel. In Vercel → verifyflow project → Settings → Domains, add " + domain +
        " and www." + domain + " (redirect to " + domain + "). Adding VERCEL_API_TOKEN makes this automatic.").catch(() => {});
    }
    const state = { name: domain, status: "connecting", automatic, connectedAt: new Date().toISOString() };
    await saveDomainState(user.id, projectId, state);
    return sendJson(res, 200, { ok: true, domain: state, message: "Connecting " + domain + ". It usually goes live within 10–60 minutes while the internet updates and a security certificate is issued." });
  } catch (error) {
    console.error("[website-builder/connect-domain]", error.code || error.message);
    return sendJson(res, 502, { ok: false, error: "We couldn't connect " + domain + " right now. Nothing was changed on your website; please try again in a few minutes." });
  }
}
async function domainStatus(user, body, res) {
  const projectId = String(body.projectId || "");
  if (!UUID_RE.test(projectId)) return sendJson(res, 400, { ok: false, error: "Refresh the builder and try again." });
  const { project } = await projectWithPlan(user.id, projectId);
  const domain = project && project.site_data && project.site_data.domain;
  if (!domain || !domain.name) return sendJson(res, 200, { ok: true, domain: null });
  const check = await siteDomains.checkStatus(domain.name);
  const next = { ...domain, status: check.live ? "live" : "connecting", checkedAt: new Date().toISOString(), dnsOk: check.dnsOk };
  if (next.status !== domain.status) await saveDomainState(user.id, projectId, next);
  return sendJson(res, 200, { ok: true, domain: next });
}
async function disconnectDomain(user, body, res) {
  const projectId = String(body.projectId || "");
  if (!UUID_RE.test(projectId)) return sendJson(res, 400, { ok: false, error: "Refresh the builder and try again." });
  const { project } = await projectWithPlan(user.id, projectId);
  const domain = project && project.site_data && project.site_data.domain;
  if (domain && domain.name && siteDomains.vercelConfigured() && process.env.VERCEL_ENV !== "preview") await siteDomains.removeFromVercel(domain.name).catch(() => {});
  await saveDomainState(user.id, projectId, null);
  return sendJson(res, 200, { ok: true, domain: null, message: "Domain disconnected. Your website is still live on its VerifyFlow link." });
}
async function siteResponse(res, row) {
  const sub = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [row.user_id]);
  const plan = currentPlan(sub.rows[0]);
  return sendJson(res, 200, {
    ok: true, name: row.name, slug: row.publish_slug,
    siteData: normalizeSite(row.published_site_data, { maxPages: 100 }),
    branding: { showPoweredBy: !plan.removeBranding }
  });
}

// ---------- Owner tools: orders, form inbox and shipment tracking ----------
// Media refs in a draft must be the owner's own uploads.
async function keepOwnMedia(userId, site) {
  const refs = new Set();
  const visit = value => { if (typeof value === "string" && value.startsWith("media:")) refs.add(value.slice(6)); };
  visit(site.brand.logo);
  for (const page of site.pages) for (const sec of page.sections) { visit(sec.imageUrl); for (const item of sec.items || []) visit(item.imageUrl); }
  for (const product of site.store.products) for (const img of product.images) visit(img);
  if (!refs.size) return;
  const ids = [...refs].filter(id => siteMedia.UUID_RE.test(id));
  const q = await getPool().query("SELECT id FROM vf_site_media WHERE user_id=$1 AND id=ANY($2::uuid[]) AND role<>'reference'", [userId, ids]);
  const ok = new Set(q.rows.map(r => r.id));
  const keep = value => typeof value === "string" && value.startsWith("media:") && !ok.has(value.slice(6)) ? "" : value;
  site.brand.logo = keep(site.brand.logo);
  for (const page of site.pages) for (const sec of page.sections) { sec.imageUrl = keep(sec.imageUrl); for (const item of sec.items || []) item.imageUrl = keep(item.imageUrl); }
  for (const product of site.store.products) product.images = product.images.map(keep).filter(Boolean);
}
async function ownsProject(userId, projectId) {
  if (!UUID_RE.test(String(projectId || ""))) return false;
  const q = await getPool().query("SELECT 1 FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [projectId, userId]);
  return q.rowCount > 0;
}
const ORDER_STATUSES = ["new", "confirmed", "paid", "shipped", "delivered", "cancelled"];
const SHIPMENT_STATUSES = ["received", "in_transit", "arrived", "out_for_delivery", "delivered", "on_hold", "returned"];
const OWNER_ACTIONS = {
  async orders(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    const q = await getPool().query("SELECT id,order_number,status,channel,currency,subtotal_minor,delivery_minor,total_minor,payment_method,customer,items,note,created_at,updated_at FROM vf_site_orders WHERE project_id=$1 ORDER BY created_at DESC LIMIT 300", [body.projectId]);
    return sendJson(res, 200, { ok: true, orders: q.rows.map(r => ({ id: r.id, number: r.order_number, status: r.status, channel: r.channel, currency: r.currency, subtotal: Number(r.subtotal_minor), delivery: Number(r.delivery_minor), total: Number(r.total_minor), paymentMethod: r.payment_method, customer: r.customer, items: r.items, note: r.note, createdAt: r.created_at, updatedAt: r.updated_at })) });
  },
  async order_status(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    if (!UUID_RE.test(String(body.orderId || "")) || !ORDER_STATUSES.includes(body.status)) return sendJson(res, 400, { ok: false, error: "Choose an order and status." });
    const q = await getPool().query("UPDATE vf_site_orders SET status=$3,updated_at=NOW() WHERE id=$1 AND project_id=$2 RETURNING id", [body.orderId, body.projectId, body.status]);
    return sendJson(res, q.rowCount ? 200 : 404, { ok: Boolean(q.rowCount) });
  },
  async entries(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    const q = await getPool().query("SELECT id,kind,status,data,created_at FROM vf_site_entries WHERE project_id=$1 ORDER BY created_at DESC LIMIT 300", [body.projectId]);
    return sendJson(res, 200, { ok: true, entries: q.rows.map(r => ({ id: r.id, kind: r.kind, status: r.status, data: r.data, createdAt: r.created_at })) });
  },
  async entry_status(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    if (!UUID_RE.test(String(body.entryId || "")) || !["new", "read", "done"].includes(body.status)) return sendJson(res, 400, { ok: false, error: "Choose a message and status." });
    const q = await getPool().query("UPDATE vf_site_entries SET status=$3 WHERE id=$1 AND project_id=$2 RETURNING id", [body.entryId, body.projectId, body.status]);
    return sendJson(res, q.rowCount ? 200 : 404, { ok: Boolean(q.rowCount) });
  },
  async shipments(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    const q = await getPool().query("SELECT id,tracking_number,origin,destination,service,status,eta,events,created_at,updated_at FROM vf_site_shipments WHERE project_id=$1 ORDER BY updated_at DESC LIMIT 500", [body.projectId]);
    return sendJson(res, 200, { ok: true, shipments: q.rows.map(r => ({ id: r.id, trackingNumber: r.tracking_number, origin: r.origin, destination: r.destination, service: r.service, status: r.status, eta: r.eta, events: r.events, createdAt: r.created_at, updatedAt: r.updated_at })) });
  },
  // Creates or updates a shipment. A status change adds a dated event to its history.
  async shipment_save(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    const status = SHIPMENT_STATUSES.includes(body.status) ? body.status : "received";
    const fields = { origin: cleanText(body.origin, 120), destination: cleanText(body.destination, 120), service: cleanText(body.service, 80), eta: /^\d{4}-\d{2}-\d{2}$/.test(String(body.eta || "")) ? body.eta : null };
    const note = cleanText(body.note, 200), location = cleanText(body.location, 120);
    if (commerce.PAY_TO_RELEASE_RE.test(note)) return sendJson(res, 400, { ok: false, code: "PAYMENT_DEMAND", error: "Tracking updates can't ask customers to pay fees to release a parcel. Contact your customer directly about any charges." });
    const event = { at: new Date().toISOString(), status, location, note };
    if (body.id) {
      if (!UUID_RE.test(String(body.id))) return sendJson(res, 400, { ok: false, error: "Choose a shipment." });
      const q = await getPool().query(
        "UPDATE vf_site_shipments SET origin=$3,destination=$4,service=$5,eta=$6,status=$7,events=CASE WHEN status<>$7 OR $9 THEN (events || $8::jsonb) ELSE events END,updated_at=NOW() WHERE id=$1 AND project_id=$2 RETURNING id",
        [body.id, body.projectId, fields.origin, fields.destination, fields.service, fields.eta, status, JSON.stringify([event]), Boolean(note || location)]
      );
      return sendJson(res, q.rowCount ? 200 : 404, { ok: Boolean(q.rowCount) });
    }
    let number = String(body.trackingNumber || "").toUpperCase().replace(/\s+/g, "");
    if (!number) number = "VF" + Math.random().toString(36).slice(2, 8).toUpperCase() + Date.now().toString(36).slice(-4).toUpperCase();
    if (!/^[A-Z0-9-]{4,40}$/.test(number)) return sendJson(res, 400, { ok: false, error: "Tracking numbers use letters, numbers and dashes (4–40 characters)." });
    const q = await getPool().query(
      "INSERT INTO vf_site_shipments (project_id,tracking_number,origin,destination,service,eta,status,events) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT (project_id,tracking_number) DO NOTHING RETURNING id",
      [body.projectId, number, fields.origin, fields.destination, fields.service, fields.eta, status, JSON.stringify([event])]
    );
    if (!q.rowCount) return sendJson(res, 409, { ok: false, error: "That tracking number already exists." });
    return sendJson(res, 201, { ok: true, id: q.rows[0].id, trackingNumber: number });
  },
  async shipment_delete(user, body, res) {
    if (!(await ownsProject(user.id, body.projectId))) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    if (!UUID_RE.test(String(body.id || ""))) return sendJson(res, 400, { ok: false, error: "Choose a shipment." });
    await getPool().query("DELETE FROM vf_site_shipments WHERE id=$1 AND project_id=$2", [body.id, body.projectId]);
    return sendJson(res, 200, { ok: true });
  },
  // Replaces the draft with a ready-made design for this kind of business (no AI credits).
  async apply_template(user, body, res) {
    if (!templates.KINDS.includes(body.template)) return sendJson(res, 400, { ok: false, error: "Choose a template." });
    const q = await getPool().query("SELECT business_name,business_type,business_description,site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [String(body.projectId || ""), user.id]);
    if (!UUID_RE.test(String(body.projectId || "")) || !q.rowCount) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    const plan = await planFor(user.id);
    if (!plan.canBuild) return sendJson(res, 402, { ok: false, code: "PLAN_REQUIRED", error: "Choose a Website Builder plan to use templates. Plans start from $5." });
    const row = q.rows[0], old = row.site_data || {};
    const built = templates.buildTemplate(body.template, { name: row.business_name, description: row.business_description, type: row.business_type, contact: old.contact, currency: old.store && old.store.currency });
    if (old.store && Array.isArray(old.store.products) && old.store.products.some(p => !p.sample)) built.store = old.store;
    if (old.brand && old.brand.logo) built.brand = { ...built.brand, logo: old.brand.logo };
    const data = normalizeSite(built, { maxPages: Math.max(plan.maxPages, 4) });
    await getPool().query("UPDATE vf_website_builder_projects SET site_data=$3::jsonb" + KEEP_DOMAIN + ",updated_at=NOW() WHERE id=$1 AND user_id=$2", [body.projectId, user.id, JSON.stringify(data)]);
    return sendJson(res, 200, { ok: true, siteData: data });
  }
};

module.exports = async function websiteBuilderHandler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method === "GET" && req.query?.host) {
    const domain = siteDomains.normalizeDomain(req.query.host);
    if (!domain) return sendJson(res, 400, { ok: false, error: "Invalid website address." });
    try {
      const q = await getPool().query("SELECT name,user_id,publish_slug,published_site_data FROM vf_website_builder_projects WHERE site_data->'domain'->>'name'=$1 AND published_at IS NOT NULL AND published_site_data IS NOT NULL LIMIT 1", [domain]);
      if (!q.rowCount) return sendJson(res, 404, { ok: false, error: "This website is not published." });
      return await siteResponse(res, q.rows[0]);
    } catch (e) { return sendJson(res, 503, { ok: false, error: "This website is unavailable." }); }
  }
  if (req.method === "GET" && req.query?.site) {
    const slug = String(req.query.site || "");
    if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) return sendJson(res, 400, { ok: false, error: "Invalid website link." });
    try {
      const q = await getPool().query("SELECT name,user_id,published_site_data FROM vf_website_builder_projects WHERE publish_slug=$1 AND published_at IS NOT NULL AND published_site_data IS NOT NULL LIMIT 1", [slug]);
      if (!q.rowCount) return sendJson(res, 404, { ok: false, error: "This website is not published." });
      const sub = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [q.rows[0].user_id]);
      const plan = currentPlan(sub.rows[0]);
      return sendJson(res, 200, {
        ok: true, name: q.rows[0].name,
        siteData: normalizeSite(q.rows[0].published_site_data, { maxPages: 100 }),
        branding: { showPoweredBy: !plan.removeBranding }
      });
    } catch (e) { return sendJson(res, 503, { ok: false, error: "This published website is unavailable." }); }
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to use Website Builder." });
    if (req.method === "GET" && req.query?.job) return await jobStatus(user, String(req.query.job), res);
    if (req.method === "GET") return sendJson(res, 200, { ok: true, ...await snapshot(user.id) });
    if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
    await ensureSiteSchema(getPool());
    const body = await readJson(req), action = String(body.action || "");
    if (OWNER_ACTIONS[action]) return await OWNER_ACTIONS[action](user, body, res);
    if (action === "generate") return await generate(user, body, res);
    if (action === "rewrite_section") return await rewriteSection(user, body, res);
    if (action === "subscribe") return await subscribe(user, body, res);
    if (action === "buy_credits") return await buyCredits(user, body, res);
    if (action === "connect_domain") return await connectDomain(user, body, res);
    if (action === "domain_status") return await domainStatus(user, body, res);
    if (action === "disconnect_domain") return await disconnectDomain(user, body, res);
    if (action === "update_brief") {
      const id = String(body.projectId || ""), name = cleanText(body.businessName, 100), description = cleanText(body.description, 2000);
      const type = cleanText(body.businessType, 80) || "General business";
      const style = ["modern","minimal","bold","elegant","playful","professional"].includes(body.style) ? body.style : "modern";
      if (!UUID_RE.test(id) || name.length < 2 || description.length < 3) return sendJson(res, 400, { ok: false, error: "Enter a website name and a short business brief." });
      const contact = normalizeContact(body.contact);
      const ordering = body.ordering && typeof body.ordering === "object" ? commerce.normalizeStore({ ordering: body.ordering }).ordering : null;
      const updated = await getPool().query(
        "UPDATE vf_website_builder_projects SET name=$3,business_name=$3,business_type=$5,business_description=$4,design_style=$6,site_data=jsonb_set(COALESCE(site_data,'{}'::jsonb),'{contact}',$7::jsonb,true)" +
        (ordering ? "||jsonb_build_object('store',COALESCE(site_data->'store','{}'::jsonb)||jsonb_build_object('ordering',$8::jsonb))" : "") +
        ",updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING id,name,business_name,business_type,business_description,design_style,site_data,publish_slug,published_at,created_at,updated_at",
        ordering ? [id,user.id,name,description,type,style,JSON.stringify(contact),JSON.stringify(ordering)] : [id,user.id,name,description,type,style,JSON.stringify(contact)]
      );
      if (!updated.rowCount) return sendJson(res,404,{ok:false,error:"Website project not found."});
      const row = updated.rows[0];
      return sendJson(res,200,{ok:true,project:{id:row.id,name:row.name,businessName:row.business_name,businessType:row.business_type,businessDescription:row.business_description,designStyle:row.design_style,publishSlug:row.publish_slug,publishedAt:row.published_at,siteData:normalizeSite(row.site_data||{},{maxPages:100}),createdAt:row.created_at,updatedAt:row.updated_at}});
    }
    if (action === "create") {
      const name = cleanText(body.businessName, 100), type = cleanText(body.businessType, 80) || "General business", description = cleanText(body.description, 2000);
      const style = ["modern","minimal","bold","elegant","playful","professional"].includes(body.style) ? body.style : "modern";
      if (name.length < 2 || description.length < 3) return sendJson(res, 400, { ok: false, error: "Enter your business name and describe your website in a few words." });
      const db = await getPool().connect();
      try {
        await db.query("BEGIN");
        await db.query("SELECT id FROM vf_users WHERE id=$1 FOR UPDATE", [user.id]);
        const q = await db.query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [user.id]);
        const plan = currentPlan(q.rows[0]);
        if (!plan.canBuild) { await db.query("ROLLBACK"); return sendJson(res, 402, { ok: false, code: "PLAN_REQUIRED", error: "Choose a Website Builder plan to create your website. Plans start from $5." }); }
        const count = await db.query("SELECT COUNT(*)::int AS count FROM vf_website_builder_projects WHERE user_id=$1", [user.id]);
        if (Number(count.rows[0].count) >= plan.maxWebsites) { await db.query("ROLLBACK"); return sendJson(res, 402, { ok: false, code: "WEBSITE_LIMIT_REACHED", error: "Your " + plan.name + " plan includes " + plan.maxWebsites + " website project(s). Upgrade to create more." }); }
        const contact = normalizeContact(body.contact);
        const template = templates.KINDS.includes(body.template) ? templates.buildTemplate(body.template, { name, description, type, contact, currency: body.currency }) : null;
        const orderingIn = body.ordering && typeof body.ordering === "object" ? body.ordering : null;
        if (template && orderingIn && template.store) template.store.ordering = { ...orderingIn, whatsappNumber: orderingIn.whatsappNumber || contact.whatsapp };
        const siteData = template ? normalizeSite(template, { maxPages: plan.maxPages }) : normalizeSite({
          siteName: name, tagline: "A clear, confident first impression for your business.", brand: {}, contact,
          pages: [{ slug: "home", title: "Home", sections: [
            { id: "welcome", type: "hero", layout: "split", eyebrow: type, heading: "Welcome to " + name, body: description, buttonLabel: "Get in touch", buttonUrl: "#contact" },
            { id: "about", type: "about", layout: "split", eyebrow: "About us", heading: "Why customers choose " + name, body: description },
            { id: "contact", type: "contact", eyebrow: "Contact", heading: "Let's talk", body: "Reach out and we will get back to you as soon as we can." }
          ] }]
        }, { maxPages: plan.maxPages });
        if (!template && orderingIn) siteData.store = commerce.normalizeStore({ ...siteData.store, ordering: { ...orderingIn, whatsappNumber: orderingIn.whatsappNumber || contact.whatsapp } });
        await db.query("INSERT INTO vf_website_builder_credit_accounts (user_id,free_credits_remaining) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING", [user.id, FREE_CREDITS]);
        const id = randomUUID();
        const inserted = await db.query(
          "INSERT INTO vf_website_builder_projects (id,user_id,name,business_name,business_type,business_description,design_style,site_data) VALUES ($1,$2,$3,$3,$4,$5,$6,$7::jsonb) RETURNING created_at,updated_at",
          [id, user.id, name, type, description, style, JSON.stringify(siteData)]
        );
        await db.query("COMMIT");
        return sendJson(res, 201, { ok: true, project: { id, name, businessName: name, businessType: type, siteData, createdAt: inserted.rows[0].created_at, updatedAt: inserted.rows[0].updated_at } });
      } catch (e) { await db.query("ROLLBACK").catch(() => {}); throw e; }
      finally { db.release(); }
    }
    if (action === "save") {
      const id = String(body.projectId || "");
      if (!UUID_RE.test(id)) return sendJson(res, 400, { ok: false, error: "Select a valid project." });
      const current = await getPool().query("SELECT site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [id, user.id]);
      if (!current.rowCount) return sendJson(res, 404, { ok: false, error: "Website project not found." });
      const raw = JSON.stringify(body.siteData || {});
      if (raw.length > 1500000) return sendJson(res, 413, { ok: false, error: "Website draft is too large." });
      const q = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [user.id]);
      const plan = currentPlan(q.rows[0]), previousPages = Array.isArray(current.rows[0].site_data?.pages) ? current.rows[0].site_data.pages.length : 1;
      const data = normalizeSite(body.siteData, { maxPages: Math.max(plan.maxPages, previousPages) });
      const previousProducts = Array.isArray(current.rows[0].site_data?.store?.products) ? current.rows[0].site_data.store.products.length : 0;
      if (data.store.products.length > Math.max(plan.maxProducts, previousProducts)) return sendJson(res, 402, { ok: false, code: "PRODUCT_LIMIT", error: "Your plan allows " + plan.maxProducts + " products per store. Upgrade to add more." });
      await keepOwnMedia(user.id, data);
      const updated = await getPool().query("UPDATE vf_website_builder_projects SET name=$3,site_data=$4::jsonb" + KEEP_DOMAIN + ",updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING updated_at,publish_slug,published_at", [id, user.id, data.siteName, JSON.stringify(data)]);
      return sendJson(res, 200, { ok: true, siteData: data, updatedAt: updated.rows[0].updated_at, publishSlug: updated.rows[0].publish_slug, publishedAt: updated.rows[0].published_at });
    }
    if (action === "publish") {
      const id = String(body.projectId || "");
      if (!UUID_RE.test(id)) return sendJson(res, 400, { ok: false, error: "Select a valid project." });
      const q = await getPool().query("SELECT name,business_name,site_data FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [id, user.id]);
      if (!q.rowCount) return sendJson(res, 404, { ok: false, error: "Website project not found." });
      const pq = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [user.id]);
      if (!currentPlan(pq.rows[0]).canBuild) return sendJson(res, 402, { ok: false, code: "PLAN_REQUIRED", error: "Choose a Website Builder plan to publish. Plans start from $5." });
      const draft = normalizeSite(q.rows[0].site_data || {}, { maxPages: 100 });
      const problems = commerce.publishProblems(draft, [q.rows[0].business_name]);
      const blocking = problems.filter(p => !p.soft);
      if (blocking.length) return sendJson(res, 422, { ok: false, code: blocking[0].code, problems, error: blocking[0].message });
      const liveDomain = q.rows[0].site_data && q.rows[0].site_data.domain && q.rows[0].site_data.domain.status === "live" ? q.rows[0].site_data.domain.name : "";
      const slug = slugify(q.rows[0].name) + "-" + randomUUID().slice(0, 8);
      const saved = await getPool().query("UPDATE vf_website_builder_projects SET publish_slug=COALESCE(publish_slug,$3),published_site_data=site_data,published_at=NOW(),updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING publish_slug", [id, user.id, slug]);
      return sendJson(res, 200, { ok: true, warnings: problems.filter(p => p.soft).map(p => p.message), publishSlug: saved.rows[0].publish_slug, url: liveDomain ? "https://" + liveDomain : "/s/" + encodeURIComponent(saved.rows[0].publish_slug), message: liveDomain ? "Your website is updated on " + liveDomain + "." : "Your website is published on its VerifyFlow link." });
    }
    return sendJson(res, 400, { ok: false, error: "Choose a valid Website Builder action." });
  } catch (e) {
    console.error("[website-builder]", e.code || e.message);
    if (["42P01","42703"].includes(e.code)) return sendJson(res, 503, { ok: false, error: "Website Builder database setup is not deployed yet. Other VerifyFlow services are unaffected." });
    return sendJson(res, 503, { ok: false, error: "Website Builder is temporarily unavailable." });
  }
};
