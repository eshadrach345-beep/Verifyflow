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
  credits: { free: 25, paid: 0 },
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
  if (/INSERT INTO vf_website_builder_credit_accounts/.test(q)) return rows([]);
  if (/status='processing' AND created_at < NOW\(\)/.test(q)) return rows([]);
  if (/UPDATE vf_website_builder_subscriptions SET status='expired'/.test(q)) return rows([]);
  if (/FROM vf_website_builder_subscriptions/.test(q)) return rows([]);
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
  if (/UPDATE vf_website_builder_projects SET site_data=\$3::jsonb,name=\$4/.test(q)) { db.project.site_data = JSON.parse(params[2]); db.project.name = params[3]; return rows([{ id: PROJECT_ID }]); }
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
  if (/SELECT name FROM vf_website_builder_projects WHERE id=\$1/.test(q)) return rows([{ name: db.project.name }]);
  if (/UPDATE vf_website_builder_projects SET publish_slug=COALESCE/.test(q)) { db.project.publish_slug = db.project.publish_slug || params[2]; return rows([{ publish_slug: db.project.publish_slug }]); }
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

  // 7. Publishing gives a clean /s/ address.
  const published = await call("POST", { body: { action: "publish", projectId: PROJECT_ID } });
  assert.equal(published.status, 200);
  assert.match(published.body.url, /^\/s\/adas-kitchen-[0-9a-f]{8}$/);

  console.log("Website Builder background build tests passed (202 + polling, no double charge, contact kept, refunds on failure, clean /s/ links).");
})().catch(error => { console.error(error); process.exit(1); });
