"use strict";
// Website Builder background builds, end to end against an in-memory database:
// credits are reserved, the request returns 202 at once, progress is polled,
// the finished site is saved with the owner's contact details, and a failed
// build returns every credit. Also checks the clean /s/ publish address.
const assert = require("node:assert/strict");
const path = require("node:path");

const USER = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const db = {
  credits: { free: 25, paid: 0, paidExpires: null },
  wallet: 5000,
  // Building with AI needs a plan, so the account starts on Starter.
  subs: [{ id: "seed", plan_code: "starter", status: "active", price_minor: 500, starts_at: new Date(Date.now() - 864e5).toISOString(), ends_at: new Date(Date.now() + 29 * 864e5).toISOString() }],
  ledger: [],
  usage: new Map(),
  project: {
    id: PROJECT_ID, business_name: "Ada's Kitchen", business_type: "Restaurant", design_style: "elegant",
    business_description: "Nigerian restaurant in Lekki serving jollof and suya.",
    site_data: { siteName: "Ada's Kitchen", pages: [{ slug: "home", title: "Home", sections: [] }], contact: { phone: "+234 803 123 4567", email: "hello@adaskitchen.ng" } },
    publish_slug: null, published_at: null, name: "Ada's Kitchen"
  }
};
let usageSeq = 0;
function query(sql, params = []) {
  const q = String(sql).replace(/\s+/g, " ");
  const rows = list => ({ rows: list, rowCount: list.length });
  if (/^(BEGIN|COMMIT|ROLLBACK)/.test(q)) return rows([]);
  if (/^-- Website Builder v2/.test(q.trim())) return rows([]);
  if (/FROM vf_site_media/.test(q)) return rows([]);
  if (/INSERT INTO vf_website_builder_credit_accounts/.test(q)) return rows([]);
  if (/status='processing' AND created_at < NOW\(\)/.test(q)) return rows([]);
  if (/UPDATE vf_website_builder_subscriptions SET status='expired'/.test(q)) return rows([]);
  if (/SELECT id,plan_code,status,starts_at,ends_at,price_minor FROM vf_website_builder_subscriptions/.test(q)) return rows(db.subs.filter(x => x.status === "active" && new Date(x.ends_at) > new Date()));
  if (/UPDATE vf_website_builder_subscriptions SET status='cancelled'/.test(q)) { db.subs.find(x => x.id === params[0]).status = "cancelled"; return rows([]); }
  if (/INSERT INTO vf_website_builder_subscriptions/.test(q)) {
    const ends = new Date(new Date(params[4]).getTime() + params[6] * 864e5);
    db.subs.push({ id: params[0], plan_code: params[2], status: "active", price_minor: params[3], starts_at: new Date().toISOString(), ends_at: ends.toISOString(), term_months: params[7] });
    return rows([{ starts_at: new Date(), ends_at: ends }]);
  }
  if (/FROM vf_website_builder_subscriptions/.test(q)) return rows(db.subs.slice(-1));
  if (/INSERT INTO vf_wallet_accounts/.test(q)) return rows([]);
  if (/SELECT balance_minor FROM vf_wallet_accounts/.test(q)) return rows([{ balance_minor: db.wallet }]);
  if (/INSERT INTO vf_wallet_transactions/.test(q)) { db.ledger.push({ amount: params[1], type: params[3], description: params[5] }); return rows([{ id: db.ledger.length }]); }
  if (/UPDATE vf_wallet_accounts SET balance_minor = balance_minor \+ \$2/.test(q)) { db.wallet += params[1]; return rows([{ balance_minor: db.wallet }]); }
  if (/UPDATE vf_website_builder_credit_accounts SET paid_credits_remaining=(LEAST\(2000000000,)?\(CASE WHEN paid_credits_expires_at>NOW\(\)/.test(q)) {
    const valid = db.credits.paidExpires && db.credits.paidExpires > Date.now();
    db.credits.paid = (valid ? db.credits.paid : 0) + params[1];
    const target = typeof params[2] === "number" ? Date.now() + params[2] * 864e5 : new Date(params[2]).getTime();
    db.credits.paidExpires = Math.max(db.credits.paidExpires || 0, target);
    return rows([{ free_credits_remaining: db.credits.free, paid_credits_remaining: db.credits.paid, paid_credits_expires_at: new Date(db.credits.paidExpires) }]);
  }
  if (/UPDATE vf_website_builder_credit_accounts SET paid_credits_remaining=\$2,/.test(q)) { db.credits.paid = params[1]; db.credits.paidExpires = new Date(params[2]).getTime(); return rows([]); }
  if (/SELECT id,business_name,business_type,business_description,design_style,site_data FROM vf_website_builder_projects/.test(q)) return rows([{ ...db.project }]);
  if (/SELECT id,status,result_json FROM vf_website_builder_usage WHERE user_id=\$1 AND idempotency_key=\$2/.test(q)) return rows([...db.usage.values()].filter(u => u.idempotency_key === params[1]));
  if (/action='generate_website' AND status='processing' LIMIT 1/.test(q)) return rows([...db.usage.values()].filter(u => u.status === "processing" && u.action === "generate_website"));
  if (/SELECT free_credits_remaining,paid_credits_remaining,paid_credits_expires_at FROM/.test(q)) return rows([{ free_credits_remaining: db.credits.free, paid_credits_remaining: db.credits.paid, paid_credits_expires_at: null }]);
  if (/SET free_credits_remaining=free_credits_remaining-\$2/.test(q)) { db.credits.free -= params[1]; return rows([]); }
  if (/SET paid_credits_remaining=paid_credits_remaining-\$2/.test(q)) { db.credits.paid -= params[1]; return rows([]); }
  if (/INSERT INTO vf_website_builder_usage/.test(q)) {
    const id = "bbbbbbbb-bbbb-4bbb-8bbb-" + String(++usageSeq).padStart(12, "0");
    db.usage.set(id, { id, project_id: params[1], idempotency_key: params[2], action: params[3], credits_used: params[4], free_credits_used: params[6], paid_credits_used: params[7], status: "processing", result_json: null, error_code: null, created_at: new Date() });
    return rows([{ id }]);
  }
  if (/UPDATE vf_website_builder_usage SET result_json=\$3::jsonb WHERE id=\$1 AND user_id=\$2 AND status='processing'/.test(q)) {
    const u = db.usage.get(params[0]); if (u && u.status === "processing") { u.result_json = JSON.parse(params[2]); return rows([u]); } return rows([]);
  }
  if (/UPDATE vf_website_builder_projects SET site_data=\$3::jsonb.*,name=\$4/.test(q)) { db.project.site_data = JSON.parse(params[2]); db.project.name = params[3]; return rows([{ id: PROJECT_ID }]); }
  if (/UPDATE vf_website_builder_usage SET status='completed'/.test(q)) {
    const u = db.usage.get(params[0]); if (u && u.status === "processing") { u.status = "completed"; u.result_json = JSON.parse(params[2]); return rows([{ id: u.id }]); } return rows([]);
  }
  if (/SELECT free_credits_used,paid_credits_used FROM vf_website_builder_usage WHERE id=\$1 AND user_id=\$2 AND status='processing'/.test(q)) {
    const u = db.usage.get(params[0]); return rows(u && u.status === "processing" ? [u] : []);
  }
  if (/SET free_credits_remaining=free_credits_remaining\+\$2,paid_credits_remaining=paid_credits_remaining\+\$3/.test(q)) { db.credits.free += params[1]; db.credits.paid += params[2]; return rows([]); }
  if (/UPDATE vf_website_builder_usage SET status='failed',error_code=\$2/.test(q)) { const u = db.usage.get(params[0]); u.status = "failed"; u.error_code = params[1]; return rows([]); }
  if (/SELECT free_credits_remaining,paid_credits_remaining FROM vf_website_builder_credit_accounts/.test(q)) return rows([{ free_credits_remaining: db.credits.free, paid_credits_remaining: db.credits.paid }]);
  if (/SELECT id,project_id,action,status,error_code,result_json,created_at,completed_at FROM vf_website_builder_usage/.test(q)) return rows(db.usage.has(params[0]) ? [db.usage.get(params[0])] : []);
  if (/SELECT site_data FROM vf_website_builder_projects WHERE id=\$1 AND user_id=\$2/.test(q)) return rows([{ site_data: db.project.site_data }]);
  if (/SELECT name,(business_name,)?site_data FROM vf_website_builder_projects WHERE id=\$1/.test(q)) return rows([{ name: db.project.name, business_name: db.project.business_name, site_data: db.project.site_data }]);
  if (/UPDATE vf_website_builder_projects SET publish_slug=COALESCE/.test(q)) { db.project.publish_slug = db.project.publish_slug || params[2]; db.project.published_at = new Date(); db.project.published_site_data = db.project.site_data; return rows([{ publish_slug: db.project.publish_slug }]); }
  if (/SELECT id,name,publish_slug,published_at,site_data FROM vf_website_builder_projects WHERE id=\$1 AND user_id=\$2/.test(q)) return rows([{ ...db.project }]);
  if (/site_data->'domain'->>'name'=\$1 AND id<>\$2/.test(q)) return rows(db.otherDomain === params[0] ? [{ id: "x", name: "Other site" }] : []);
  if (/SET site_data=jsonb_set\(COALESCE\(site_data,'\{\}'::jsonb\),'\{domain\}'/.test(q)) { db.project.site_data = { ...db.project.site_data, domain: JSON.parse(params[2]) }; return rows([]); }
  if (/SET site_data=COALESCE\(site_data,'\{\}'::jsonb\)-'domain'/.test(q)) { const { domain, ...rest } = db.project.site_data; db.project.site_data = rest; return rows([]); }
  if (/WHERE site_data->'domain'->>'name'=\$1 AND published_at IS NOT NULL/.test(q)) {
    const d = db.project.site_data.domain; return rows(d && d.name === params[0] ? [{ name: db.project.name, user_id: USER.id, publish_slug: db.project.publish_slug, published_site_data: db.project.site_data }] : []);
  }
  throw new Error("Unexpected SQL in test: " + q.slice(0, 160));
}
const pool = { query: async (s, p) => query(s, p), connect: async () => ({ query: async (s, p) => query(s, p), release() {} }) };
const auth = require("../lib/auth");
require.cache[path.resolve(__dirname, "../lib/auth.js")].exports = { ...auth, getPool: () => pool, getSessionUser: async () => USER, sameOrigin: () => true };

// AI provider mock: probe, blueprint and pages; can be switched to fail.
let aiMode = "ok";
const section = (id, type) => ({ id, type, eyebrow: "Eyebrow", heading: "Heading " + id, body: "Helpful body for " + id + ".", items: [{ title: "One", body: "Body one", icon: "star" }, { title: "Two", body: "Body two", icon: "leaf" }] });
global.fetch = async (_url, init) => {
  const body = JSON.parse(init.body);
  const reply = content => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }] }), text: async () => "" });
  if (body.max_tokens === 1) return reply("OK");
  if (aiMode === "down") return { ok: false, status: 503, json: async () => ({}), text: async () => "unavailable" };
  const prompt = body.messages.map(m => m.content).join("\n");
  if (/Plan a complete premium website/.test(prompt)) {
    return reply({ siteName: "Ada's Kitchen", tagline: "Lagos flavour", brand: { primary: "#7a1f12", accent: "#f2b134", fontFamily: "Lora" }, seo: { title: "Ada's Kitchen" },
      pages: [{ slug: "home", title: "Home" }, { slug: "menu", title: "Menu" }, { slug: "about", title: "About" }, { slug: "contact", title: "Contact" }] });
  }
  const planned = JSON.parse((prompt.match(/This page plan: (\{.*\})/) || [])[1] || "{}");
  const n = planned.slug === "home" ? 7 : 4;
  return reply({ slug: planned.slug, title: planned.title, sections: Array.from({ length: n }, (_, i) => section(planned.slug + "-" + i, i === 0 ? "hero" : i === 1 ? "gallery" : "services")) });
};
process.env.WEBSITE_BUILDER_AI_API_KEY = "test-key";
process.env.WEBSITE_BUILDER_AI_BASE_URL = "https://ai.example/v1";
process.env.WEBSITE_BUILDER_AI_MODEL = "test-model";

// Capture background work handed to keepAlive so the test can await it.
const pending = [];
const memo = require("../lib/memo-cache");
const symbol = Symbol.for("@vercel/request-context");
globalThis[symbol] = { get: () => ({ waitUntil: promise => pending.push(promise) }) };
assert.ok(memo.keepAlive);
// Domain plumbing is stubbed: we check the rules, not NameSilo or Vercel.
const domainCalls = [];
const realDomains = require("../lib/site-domains");
require.cache[path.resolve(__dirname, "../lib/site-domains.js")].exports = {
  ...realDomains,
  listOwned: async () => ["adaskitchen.com"],
  ownedDomain: async (_u, d) => d === "adaskitchen.com" ? { domain: d } : null,
  pointDnsToVercel: async d => { domainCalls.push("dns:" + d); return { removed: 1, added: 2 }; },
  vercelConfigured: () => true,
  addToVercel: async d => { domainCalls.push("vercel:" + d); return { verified: true }; },
  removeFromVercel: async d => { domainCalls.push("remove:" + d); },
  checkStatus: async () => ({ dnsOk: true, httpOk: true, live: true })
};
const handler = require("../api-handlers/website-builder");

function call(method, { body, query: q = {} } = {}) {
  return new Promise(resolve => {
    const headers = {};
    const res = { statusCode: 200, setHeader: (k, v) => { headers[k] = v; }, end: text => resolve({ status: res.statusCode, body: JSON.parse(text) }) };
    handler({ method, query: q, body, headers: {} }, res);
  });
}

(async () => {
  // 1. A build returns 202 immediately with a job id and reserves 20 credits.
  const started = await call("POST", { body: { action: "generate", projectId: PROJECT_ID, idempotencyKey: "build_key_0000000001" } });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  assert.equal(started.body.status, "processing");
  const jobId = started.body.jobId;
  assert.equal(db.credits.free, 5);

  // 2. A second build while one is running points at the same job instead of charging again.
  const again = await call("POST", { body: { action: "generate", projectId: PROJECT_ID, idempotencyKey: "build_key_0000000002" } });
  assert.equal(again.status, 202);
  assert.equal(again.body.jobId, jobId);
  assert.equal(db.credits.free, 5);

  // 3. The job finishes in the background; polling shows the saved site.
  await Promise.all(pending.splice(0));
  const done = await call("GET", { query: { job: jobId } });
  assert.equal(done.status, 200);
  assert.equal(done.body.job.status, "completed");
  assert.equal(done.body.siteData.pages.length, 4);
  assert.equal(done.body.siteData.pages[0].sections.length, 7);
  assert.equal(done.body.siteData.contact.phone, "+234 803 123 4567", "owner's contact details kept");
  assert.ok(done.body.siteData.pages[0].sections[0].imageUrl.startsWith("https://images.unsplash.com/"), "hero gets a photo");
  assert.equal(db.credits.free, 5, "successful build keeps its charge");

  // 4. Repeating the same request returns the finished site without charging.
  const repeat = await call("POST", { body: { action: "generate", projectId: PROJECT_ID, idempotencyKey: "build_key_0000000001" } });
  assert.equal(repeat.status, 200);
  assert.equal(repeat.body.status, "completed");

  // 5. A failed build returns its credits and polling explains what happened.
  db.credits.free = 25;
  aiMode = "down";
  const failing = await call("POST", { body: { action: "generate", projectId: PROJECT_ID, idempotencyKey: "build_key_0000000003" } });
  assert.equal(failing.status, 202);
  assert.equal(db.credits.free, 5);
  await Promise.all(pending.splice(0));
  const failed = await call("GET", { query: { job: failing.body.jobId } });
  assert.equal(failed.body.job.status, "failed");
  assert.match(failed.body.job.error, /credits were returned/);
  assert.equal(db.credits.free, 25, "credits refunded after failure");

  // 6. Unknown job ids are rejected cleanly.
  assert.equal((await call("GET", { query: { job: "not-a-uuid" } })).status, 400);

  // 7. Credit packs: wallet is charged, credits are added and last 90 days.
  process.env.VERCEL_ENV = "production";
  const before = db.wallet;
  const pack = await call("POST", { body: { action: "buy_credits", packCode: "medium" } });
  assert.equal(pack.status, 200, JSON.stringify(pack.body));
  assert.equal(db.wallet, before - 800);
  assert.equal(db.credits.paid, 200);
  assert.ok(db.credits.paidExpires > Date.now() + 89 * 864e5);
  assert.equal((await call("POST", { body: { action: "buy_credits", packCode: "huge" } })).status, 400);

  // 8. Plans: buy Starter, renew early (adds days), upgrade to Pro (prorated), no downgrade.
  db.subs.forEach(x => { x.status = "expired"; });
  const starter = await call("POST", { body: { action: "subscribe", planCode: "starter" } });
  assert.equal(starter.status, 200, JSON.stringify(starter.body));
  assert.equal(db.credits.paid, 300, "pack credits kept when a plan starts");
  const renew = await call("POST", { body: { action: "subscribe", planCode: "starter" } });
  assert.equal(renew.status, 200);
  assert.match(renew.body.message, /renewed/);
  const active = db.subs.filter(x => x.status === "active");
  assert.equal(active.length, 1, "only one active plan at a time");
  assert.ok(new Date(active[0].ends_at) > Date.now() + 59 * 864e5, "early renewal stacks 30 days");
  const walletBeforeUpgrade = db.wallet;
  const upgrade = await call("POST", { body: { action: "subscribe", planCode: "pro" } });
  assert.equal(upgrade.status, 200, JSON.stringify(upgrade.body));
  assert.ok(walletBeforeUpgrade - db.wallet < 1500 && walletBeforeUpgrade - db.wallet >= 100, "upgrade is prorated");
  assert.equal(db.subs.filter(x => x.status === "active")[0].plan_code, "pro");
  assert.equal((await call("POST", { body: { action: "subscribe", planCode: "starter" } })).status, 409, "no downgrade mid-plan");
  db.wallet = 50;
  const broke = await call("POST", { body: { action: "buy_credits", packCode: "small" } });
  assert.equal(broke.status, 402);
  assert.equal(broke.body.code, "WALLET_INSUFFICIENT_FUNDS");

  // 9. Domains: must be published first, must be bought on VerifyFlow, set up DNS + Vercel, then go live.
  db.wallet = 5000;
  const early = await call("POST", { body: { action: "connect_domain", projectId: PROJECT_ID, domain: "adaskitchen.com" } });
  assert.equal(early.status, 409, "publish before connecting a domain");
  await call("POST", { body: { action: "publish", projectId: PROJECT_ID } });
  const foreign = await call("POST", { body: { action: "connect_domain", projectId: PROJECT_ID, domain: "notmine.com" } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.body.code, "DOMAIN_NOT_OWNED");
  db.otherDomain = "adaskitchen.com";
  assert.equal((await call("POST", { body: { action: "connect_domain", projectId: PROJECT_ID, domain: "adaskitchen.com" } })).status, 409, "one domain, one website");
  db.otherDomain = null;
  const connected = await call("POST", { body: { action: "connect_domain", projectId: PROJECT_ID, domain: "https://www.AdasKitchen.com/" } });
  assert.equal(connected.status, 200, JSON.stringify(connected.body));
  assert.deepEqual(domainCalls, ["dns:adaskitchen.com", "vercel:adaskitchen.com"]);
  assert.equal(db.project.site_data.domain.status, "connecting");
  const status = await call("POST", { body: { action: "domain_status", projectId: PROJECT_ID } });
  assert.equal(status.body.domain.status, "live");
  const byHost = await call("GET", { query: { host: "www.adaskitchen.com" } });
  assert.equal(byHost.status, 200, "the site is served on its own domain");
  assert.equal((await call("GET", { query: { host: "unknown-site.com" } })).status, 404);
  const republished = await call("POST", { body: { action: "publish", projectId: PROJECT_ID } });
  assert.equal(republished.body.url, "https://adaskitchen.com");
  const gone = await call("POST", { body: { action: "disconnect_domain", projectId: PROJECT_ID } });
  assert.equal(gone.status, 200);
  assert.ok(domainCalls.includes("remove:adaskitchen.com"));
  assert.equal(db.project.site_data.domain, undefined);
  // Free plan cannot connect domains.
  db.subs.forEach(x => { x.status = "expired"; });
  const freePlan = await call("POST", { body: { action: "connect_domain", projectId: PROJECT_ID, domain: "adaskitchen.com" } });
  assert.equal(freePlan.status, 402);

  // 10. Publishing needs a plan, and gives a clean /s/ address.
  const noPlan = await call("POST", { body: { action: "publish", projectId: PROJECT_ID } });
  assert.equal(noPlan.status, 402);
  assert.equal(noPlan.body.code, "PLAN_REQUIRED");
  assert.equal((await call("POST", { body: { action: "generate", projectId: PROJECT_ID, idempotencyKey: "build_key_0000000009" } })).body.code, "PLAN_REQUIRED", "AI needs a plan");
  // Unlimited for 6 months costs $200 and lasts 180 days.
  const walletBefore = db.wallet = 30000;
  const unlimited = await call("POST", { body: { action: "subscribe", planCode: "unlimited", months: 6 } });
  assert.equal(unlimited.status, 200, JSON.stringify(unlimited.body));
  assert.equal(walletBefore - db.wallet, 20000);
  assert.ok(new Date(db.subs.at(-1).ends_at) > Date.now() + 179 * 864e5);
  assert.equal(db.credits.paid, 1000000, "unlimited credits");
  assert.equal((await call("POST", { body: { action: "subscribe", planCode: "unlimited", months: 5 } })).status, 400, "only listed terms");
  const published = await call("POST", { body: { action: "publish", projectId: PROJECT_ID } });
  assert.equal(published.status, 200);
  assert.match(published.body.url, /^\/s\/adas-kitchen-[0-9a-f]{8}$/);

  console.log("Website Builder background build tests passed (202 + polling, no double charge, contact kept, refunds on failure, clean /s/ links, credit packs, renew and prorated upgrades, VerifyFlow-only domains).");
})().catch(error => { console.error(error); process.exit(1); });
