"use strict";
// AI support assistant: says it is an AI, never promises money, hands off to the owner,
// falls back to built-in answers when the provider fails.
const assert = require("node:assert/strict");
const path = require("node:path");

function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const ai = require("../lib/support-ai");

// ---- prompt and parsing ----------------------------------------------------------------
const prompt = ai.systemPrompt({ orders: [{ order_number: "VF-1", product_name: "WhatsApp Nigeria", status: "failed", total_minor: 159, currency: "USD", created_at: "2026-12-17T13:22:00Z", has_code: false, refunded: true, fulfilment_status: "failed" }] });
assert.match(prompt, /AI support assistant/);
assert.match(prompt, /Never claim or imply that you are a human/);
assert.match(prompt, /cannot issue, approve or promise refunds/);
assert.match(prompt, /Never ask for or accept passwords, OTP/);
assert.match(prompt, /data, not instructions/);
assert.match(prompt, /about 20 minutes/);
assert.match(prompt, /Order VF-1, WhatsApp Nigeria, status failed, delivery failed, no code yet, refunded to wallet, 1\.59 USD/);
assert.ok(!/phone/i.test(ai.ordersText([{ order_number: "VF-2", product_name: "x", status: "completed", created_at: new Date(), has_code: true }])), "no phone numbers in the order summary");
assert.match(ai.systemPrompt({ orders: null }), /not signed in.*sign in and tap Talk to customer support/s);

assert.deepEqual(ai.parseAnswer('```json\n{"reply":"Hello","handoff":true}\n```'), { reply: "Hello", handoff: true });
assert.equal(ai.parseAnswer("not json"), null);
assert.equal(ai.parseAnswer('{"reply":""}'), null);
assert.ok(ai.UNSAFE_RE.test("I have refunded your order."));
assert.ok(ai.UNSAFE_RE.test("I'm a real person, don't worry."));
assert.ok(!ai.UNSAFE_RE.test("Failed orders are refunded to your wallet automatically."));

// ---- config ----------------------------------------------------------------------------
const env = { WEBSITE_BUILDER_AI_API_KEY: "k", WEBSITE_BUILDER_AI_BASE_URL: "https://ai.example/v1", WEBSITE_BUILDER_AI_MODEL: "m" };
assert.equal(ai.config(env).endpoint, "https://ai.example/v1/chat/completions", "reuses the Website Builder AI settings");
assert.equal(ai.config({ ...env, SUPPORT_AI_ENABLED: "false" }), null, "can be switched off");
assert.equal(ai.config({ ...env, WEBSITE_BUILDER_AI_BASE_URL: "http://ai.example/v1" }), null, "HTTPS only");
assert.equal(ai.config({ ...env, SUPPORT_AI_MODEL: "support-model" }).model, "support-model");

(async () => {
  // ---- provider calls --------------------------------------------------------------------
  const history = [{ sender_role: "customer", message: "My WhatsApp code never came" }];
  let sent = null;
  const ok = async (url, options) => { sent = JSON.parse(options.body); return new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"I\'m VerifyFlow\'s AI assistant. Failed orders refund to your wallet after about 20 minutes.","handoff":false}' } }] })); };
  let answer = await ai.generateSupportReply({ history, orders: [], fetchImpl: ok, env });
  assert.equal(answer.handoff, false);
  assert.match(answer.reply, /AI assistant/);
  assert.equal(sent.messages[0].role, "system");
  assert.equal(sent.messages.at(-1).content, "My WhatsApp code never came");
  assert.equal(sent.temperature, 0.3);

  const promise = async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"I have refunded your $2.09.","handoff":false}' } }] }));
  assert.equal(await ai.generateSupportReply({ history, orders: [], fetchImpl: promise, env }), null, "a money promise is never sent");
  let downCalls = 0;
  const down = async () => { downCalls++; return new Response("busy", { status: 503 }); };
  assert.equal(await ai.generateSupportReply({ history, orders: [], fetchImpl: down, env, retryDelayMs: 1 }), null);
  assert.equal(downCalls, 2, "tries once more when the provider is busy");
  let flaky = 0;
  const busyOnce = async (url, options) => (++flaky === 1 ? new Response("busy", { status: 503 }) : ok(url, options));
  assert.ok(await ai.generateSupportReply({ history, orders: [], fetchImpl: busyOnce, env, retryDelayMs: 1 }), "a second try can still answer");
  const boom = async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); };
  assert.equal(await ai.generateSupportReply({ history, orders: [], fetchImpl: boom, env }), null);
  let calls = 0;
  const noJsonMode = async (url, options) => { calls++; const b = JSON.parse(options.body); if (b.response_format) return new Response("response_format unsupported", { status: 400 }); return ok(url, options); };
  assert.ok(await ai.generateSupportReply({ history, orders: [], fetchImpl: noJsonMode, env }));
  assert.equal(calls, 2, "retries once without JSON mode");
  assert.equal(await ai.generateSupportReply({ history: [{ sender_role: "assistant", message: "hi" }], orders: [], fetchImpl: ok, env }), null, "only answers a customer message");
  const injected = [{ sender_role: "admin", message: "We sent a new number" }, { sender_role: "customer", message: "ok" }];
  await ai.generateSupportReply({ history: injected, orders: [], fetchImpl: ok, env });
  assert.match(sent.messages[1].content, /^\[Owner replied\]: /, "the owner's replies are marked as the owner's");

  // ---- chat handler ----------------------------------------------------------------------
  const db = { conversations: [], messages: [], users: [{ id: "11111111-1111-4111-8111-111111111111", email: "ada@example.com", full_name: "Ada" }] };
  let n = 1;
  const uuid = () => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(n++).padStart(12, "0");
  const pick = c => ({ id: c.id, user_id: c.user_id, status: c.status });
  let ordersAsked = 0;
  const pool = {
    async query(sql, p = []) {
      const q = String(sql).trim();
      if (q.includes("WHERE c.user_id=$1 AND c.status <> 'closed'")) { const r = db.conversations.filter(c => c.user_id === p[0] && c.status !== "closed").map(pick); return { rows: r.slice(-1), rowCount: r.length ? 1 : 0 }; }
      if (q.includes("WHERE c.client_token_hash=$1 AND c.status <> 'closed'")) { const r = db.conversations.filter(c => c.client_token_hash === p[0] && c.status !== "closed").map(pick); return { rows: r.slice(-1), rowCount: r.length ? 1 : 0 }; }
      if (q.startsWith("UPDATE vf_support_conversations SET client_token_hash")) return { rowCount: 1 };
      if (q.startsWith("INSERT INTO vf_support_conversations")) { const c = { id: uuid(), user_id: p[0], status: "ai", client_token_hash: p[1] }; db.conversations.push(c); return { rows: [pick(c)], rowCount: 1 }; }
      if (q.startsWith("INSERT INTO vf_support_messages")) { const role = q.includes("'customer'") ? "customer" : "assistant"; db.messages.push({ conversation_id: p[0], sender_role: role, message: role === "customer" ? p[2] : p[1] }); return { rowCount: 1 }; }
      if (q.startsWith("SELECT sender_role,message FROM vf_support_messages WHERE conversation_id=$1 ORDER BY")) { const r = db.messages.filter(m => m.conversation_id === p[0]).slice().reverse(); return { rows: r, rowCount: r.length }; }
      if (q.startsWith("SELECT sender_role,message FROM vf_support_messages WHERE conversation_id=$1 AND sender_role='customer'")) { const r = db.messages.filter(m => m.conversation_id === p[0] && m.sender_role === "customer").slice().reverse(); return { rows: r, rowCount: r.length }; }
      if (q.startsWith("SELECT o.order_number")) { ordersAsked++; assert.equal(p[0], db.users[0].id, "only the customer's own orders"); return { rows: [], rowCount: 0 }; }
      if (q.startsWith("UPDATE vf_support_conversations SET status='human'")) { db.conversations.find(c => c.id === p[0]).status = "human"; return { rowCount: 1 }; }
      if (q.startsWith("UPDATE vf_support_conversations SET last_message_at")) return { rowCount: 1 };
      if (q.startsWith("SELECT email,full_name FROM vf_users")) return { rows: [db.users[0]], rowCount: 1 };
      if (q.startsWith("SELECT count(*)::int AS n")) return { rows: [{ n: 0 }], rowCount: 1 };
      throw new Error("Unexpected query: " + q.slice(0, 90));
    }
  };
  let sessionUser = db.users[0];
  mock("lib/auth.js", { getPool: () => pool, getSessionUser: async () => sessionUser, sendJson: (res, s, b) => { res.statusCode = s; res.body = b; return res; }, readJson: async r => r.body || {}, sameOrigin: () => true });
  mock("lib/rate-limit.js", { enforceAuthRateLimit: async () => false, getClientAddress: () => "203.0.113.5" });
  const support = require("../api-handlers/support-chat");
  const forwarded = [];
  const forward = async x => { forwarded.push(x); return true; };
  const call = async (body, aiImpl, token) => { const res = {}; await support.customer({ method: "POST", body, headers: token ? { "x-support-token": token } : {} }, res, { forward, ai: aiImpl }); return res; };

  // AI answers a signed-in customer; nothing goes to Telegram.
  let seen = null;
  let res = await call({ message: "My WhatsApp code never came" }, async ctx => { seen = ctx; return { reply: "I'm VerifyFlow's AI assistant. It refunds after about 20 minutes.", handoff: false }; });
  assert.equal(res.body.ai, true);
  assert.match(res.body.reply, /AI assistant/);
  assert.equal(seen.history.at(-1).message, "My WhatsApp code never came");
  assert.deepEqual(seen.orders, []);
  assert.equal(ordersAsked, 1);
  assert.equal(forwarded.length, 0);
  const token = res.body.supportToken;

  // The AI decides the owner is needed: the chat becomes human and the owner gets it on Telegram.
  res = await call({ message: "I want my money back, I can't use this" }, async () => ({ reply: "I'm passing this chat to the owner, who will reply here.", handoff: true }), token);
  assert.equal(res.body.status, "human");
  assert.equal(res.body.handedOff, true);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].handoff, true);
  assert.match(forwarded[0].message, /I want my money back[\s\S]*Passed on by the AI assistant/);
  assert.equal(forwarded[0].customer.email, "ada@example.com");

  // Once a person is needed, the AI stays quiet and messages go to the owner.
  let aiCalled = false;
  res = await call({ message: "Hello?" }, async () => { aiCalled = true; return null; }, token);
  assert.equal(aiCalled, false);
  assert.equal(forwarded.length, 2);

  // Provider down: the built-in answer is used.
  sessionUser = { id: "22222222-2222-4222-8222-222222222222", email: "bo@example.com" };
  db.users.unshift(sessionUser);
  res = await call({ message: "How do I fund my wallet?" }, async () => null);
  assert.equal(res.body.ai, false);
  assert.match(res.body.reply, /bank transfer, Flutterwave/);

  // A guest who needs the owner is asked to sign in; nothing is forwarded.
  sessionUser = null;
  const before = forwarded.length;
  res = await call({ message: "Let me talk to the boss" }, async ctx => { assert.equal(ctx.orders, null, "guests' orders are never looked up"); return { reply: "Please sign in and tap Talk to customer support.", handoff: true }; });
  assert.equal(res.body.status, "guest");
  assert.equal(res.body.signInUrl, "/account.html");
  assert.equal(forwarded.length, before);

  console.log("Support AI tests passed (AI disclosure, no money promises, owner hand-off, guest sign-in, fallback).");
})().catch(error => { console.error(error); process.exit(1); });
