"use strict";
// Support chat: Telegram forwarding, replies from Telegram, and chats that survive logout.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function mock(relative, exports) {
  const file = require.resolve(path.join(__dirname, "..", relative));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

// ---- tiny in-memory database for the queries the support code runs -------------------
const db = { conversations: [], messages: [], users: [{ id: "11111111-1111-4111-8111-111111111111", email: "ada@example.com", full_name: "Ada" }] };
let nextId = 1;
const uuid = () => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(nextId++).padStart(12, "0");
const pool = {
  async query(sql, p = []) {
    const q = String(sql);
    const open = c => c.status !== "closed";
    const pick = c => ({ id: c.id, user_id: c.user_id, status: c.status, subject: "Customer support", created_at: c.created_at, updated_at: c.updated_at });
    if (q.includes("WHERE c.user_id=$1 AND c.status <> 'closed'")) {
      const rows = db.conversations.filter(c => c.user_id === p[0] && open(c)).map(pick);
      return { rows: rows.slice(-1), rowCount: rows.length ? 1 : 0 };
    }
    if (q.includes("WHERE c.client_token_hash=$1 AND c.status <> 'closed'")) {
      const rows = db.conversations.filter(c => c.client_token_hash === p[0] && open(c)).map(pick);
      return { rows: rows.slice(-1), rowCount: rows.length ? 1 : 0 };
    }
    if (q.startsWith("UPDATE vf_support_conversations SET user_id=$2")) { db.conversations.find(c => c.id === p[0]).user_id = p[1]; return { rowCount: 1 }; }
    if (q.startsWith("UPDATE vf_support_conversations SET client_token_hash=$2")) { db.conversations.find(c => c.id === p[0]).client_token_hash = p[1]; return { rowCount: 1 }; }
    if (q.startsWith("INSERT INTO vf_support_conversations")) {
      const c = { id: uuid(), user_id: p[0], status: "ai", client_token_hash: p[1], created_at: new Date(), updated_at: new Date() };
      db.conversations.push(c); return { rows: [pick(c)], rowCount: 1 };
    }
    if (q.startsWith("INSERT INTO vf_support_messages")) {
      const role = q.includes("'customer'") ? "customer" : q.includes("'admin'") ? "admin" : "assistant";
      const message = role === "customer" ? p[2] : p[1];
      db.messages.push({ id: db.messages.length + 1, conversation_id: p[0], sender_role: role, message, created_at: new Date() });
      return { rowCount: 1 };
    }
    if (q.startsWith("SELECT id,sender_role,message,created_at FROM vf_support_messages")) {
      const rows = db.messages.filter(m => m.conversation_id === p[0]).slice().reverse();
      return { rows, rowCount: rows.length };
    }
    if (q.startsWith("SELECT sender_role,message FROM vf_support_messages")) {
      const rows = db.messages.filter(m => m.conversation_id === p[0] && m.sender_role === "customer").slice().reverse();
      return { rows, rowCount: rows.length };
    }
    if (q.startsWith("UPDATE vf_support_conversations SET status='human'")) { db.conversations.find(c => c.id === p[0]).status = "human"; return { rowCount: 1 }; }
    if (q.startsWith("UPDATE vf_support_conversations SET status='closed'")) { db.conversations.find(c => c.id === p[0]).status = "closed"; return { rowCount: 1 }; }
    if (q.startsWith("UPDATE vf_support_conversations SET last_message_at")) return { rowCount: 1 };
    if (q.startsWith("SELECT email,full_name FROM vf_users")) { const u = db.users.find(x => x.id === p[0]); return { rows: u ? [u] : [], rowCount: u ? 1 : 0 }; }
    if (q.startsWith("SELECT count(*)::int AS n")) return { rows: [{ n: 0 }], rowCount: 1 };
    if (q.startsWith("SELECT c.id,c.status,u.email,u.full_name FROM vf_support_conversations")) {
      const c = db.conversations.find(x => x.id === p[0]); if (!c) return { rows: [], rowCount: 0 };
      const u = db.users.find(x => x.id === c.user_id) || {};
      return { rows: [{ id: c.id, status: c.status, email: u.email, full_name: u.full_name }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + q.slice(0, 90));
  }
};
let sessionUser = null;
mock("lib/auth.js", {
  getPool: () => pool,
  getSessionUser: async () => sessionUser,
  sendJson: (res, status, body) => { res.statusCode = status; res.body = body; return res; },
  readJson: async req => req.body || {},
  sameOrigin: () => true
});
mock("lib/rate-limit.js", { enforceAuthRateLimit: async () => false, getClientAddress: () => "203.0.113.5" });
const sentToTelegram = [];
mock("lib/telegram.js", { sendAdminTelegramDetailed: async text => { sentToTelegram.push(text); return { ok: true }; } });

Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "123:test-token", TELEGRAM_ADMIN_CHAT_ID: "-1001", VERCEL_ENV: "development" });
const botCalls = [];
global.fetch = async (url, options) => { botCalls.push({ url: String(url), body: JSON.parse(options.body || "{}") }); return new Response(JSON.stringify({ ok: true, result: {} })); };

const support = require("../api-handlers/support-chat");
const st = require("../lib/support-telegram");
const webhook = require("../api-handlers/telegram-webhook");

const call = async (method, { body, token } = {}) => {
  const res = {};
  await support.customer({ method, body, headers: token ? { "x-support-token": token } : {} }, res);
  return res;
};

(async () => {
  // 1. A signed-in customer asks for a human: the admin gets it on Telegram, with the chat ID to reply to.
  sessionUser = db.users[0];
  let res = await call("POST", { body: { message: "My OTP did not arrive, order VF-123" } });
  assert.equal(res.body.status, "ai");
  const token = res.body.supportToken;
  assert.match(token, /^[A-Za-z0-9_-]{32,64}$/, "the browser receives a support token");
  assert.equal(sentToTelegram.length, 0, "help-assistant questions are not forwarded");
  res = await call("POST", { body: { message: "", handoff: true }, token });
  assert.equal(res.body.status, "human");
  assert.equal(sentToTelegram.length, 1);
  assert.match(sentToTelegram[0], /NEW SUPPORT REQUEST/);
  assert.match(sentToTelegram[0], /Ada · ada@example\.com/);
  assert.match(sentToTelegram[0], /My OTP did not arrive, order VF-123/, "the admin sees what the customer asked");
  const conversationId = db.conversations[0].id;
  assert.match(sentToTelegram[0], new RegExp("Chat ID: " + conversationId));
  res = await call("POST", { body: { message: "Any update?" }, token });
  assert.match(sentToTelegram[1], /SUPPORT MESSAGE[\s\S]*Any update\?/, "every later message is forwarded");

  // 2. The admin replies from Telegram; the reply reaches the customer's chat.
  const secret = st.webhookSecret();
  const hook = async (update, header = secret) => { const r = { setHeader() {} }; await webhook({ method: "POST", body: update, headers: { "x-telegram-bot-api-secret-token": header } }, r); return r; };
  assert.equal((await hook({}, "wrong")).statusCode, 401, "only Telegram (with the secret) can post replies");
  const reply = { message: { message_id: 9, chat: { id: -1001 }, from: { is_bot: false }, text: "Hi Ada, a new code is on its way.", reply_to_message: { text: sentToTelegram[1] } } };
  assert.equal((await hook(reply)).body.status, "replied");
  assert.ok(db.messages.some(m => m.sender_role === "admin" && m.message === "Hi Ada, a new code is on its way."));
  assert.ok(botCalls.some(c => c.url.endsWith("/sendMessage") && /Sent to Ada/.test(c.body.text)), "Telegram confirms the reply was sent");
  const stranger = { message: { ...reply.message, chat: { id: 555 } } };
  assert.equal((await hook(stranger)).body.status, "ignored", "messages from other Telegram chats are ignored");

  // 3. Logging out keeps the chat: the same browser still sees it and can keep talking.
  sessionUser = null;
  res = await call("GET", { token });
  assert.equal(res.body.conversation.id, conversationId);
  assert.ok(res.body.messages.some(m => m.sender_role === "admin"), "the admin's reply is still visible after logout");
  res = await call("POST", { body: { message: "Thanks, got it" }, token });
  assert.equal(res.body.status, "human", "a signed-out customer continues the same human chat");
  assert.match(sentToTelegram.at(-1), /Ada · ada@example\.com[\s\S]*Thanks, got it/);
  assert.equal((await call("GET")).body.conversation, null, "another browser without the token sees nothing");

  // 4. Signing back in shows the same chat; only ending it starts fresh.
  sessionUser = db.users[0];
  assert.equal((await call("GET")).body.conversation.id, conversationId);
  res = await call("POST", { body: { action: "end" }, token });
  assert.equal(res.body.ended, true);
  assert.match(sentToTelegram.at(-1), /ENDED BY CUSTOMER/);
  assert.equal((await call("GET", { token })).body.conversation, null);
  const late = { message: { ...reply.message, text: "Hello?" } };
  assert.equal((await hook(late)).body.status, "closed", "replies to an ended chat are refused, and the admin is told");

  // 5. Guests keep their help chat between pages but need an account for a new human chat.
  sessionUser = null;
  res = await call("POST", { body: { message: "How do I fund my wallet?" } });
  assert.equal(res.body.status, "guest");
  const guestToken = res.body.supportToken;
  assert.ok((await call("GET", { token: guestToken })).body.messages.length >= 2, "the guest chat is kept");
  res = await call("POST", { body: { message: "talk to a human", handoff: true }, token: guestToken });
  assert.equal(res.statusCode, 401);

  // 6. Admin can close from Telegram with /end; the webhook is registered with the secret, live site only.
  sessionUser = db.users[0];
  await call("POST", { body: { message: "Need help", handoff: true }, token: "t".repeat(40) });
  const second = db.conversations.at(-1);
  const endCmd = { message: { message_id: 10, chat: { id: -1001 }, from: {}, text: "/end", reply_to_message: { text: "Chat ID: " + second.id } } };
  assert.equal((await hook(endCmd)).body.status, "ended");
  assert.equal(second.status, "closed");
  assert.equal(await st.ensureTelegramWebhook({ ...process.env, VERCEL_ENV: "preview" }), false, "never registered from preview deployments");
  botCalls.length = 0;
  assert.equal(await st.ensureTelegramWebhook({ ...process.env, VERCEL_ENV: "production" }), true);
  const set = botCalls.find(c => c.url.endsWith("/setWebhook"));
  assert.equal(set.body.url, "https://www.verifyflow.live/api/telegram/webhook");
  assert.equal(set.body.secret_token, secret);

  // 7. Schema: migration and runtime SQL match; the route exists.
  assert.equal(require("../lib/support-schema").SQL, fs.readFileSync(path.join(__dirname, "../db/migrations/042_support_chat_persistence.sql"), "utf8"));
  assert.match(fs.readFileSync(path.join(__dirname, "../api/index.js"), "utf8"), /"telegram\/webhook": require\("\.\.\/api-handlers\/telegram-webhook"\)/);
  const widget = fs.readFileSync(path.join(__dirname, "../support-widget.js"), "utf8");
  assert.ok(widget.includes("X-Support-Token") && widget.includes('action:"end"'), "the widget keeps its token and can end the chat");

  assert.ok(widget.includes('WHATSAPP_NUMBER="2347010984750"') && widget.includes("https://wa.me/"), "the support panel offers WhatsApp chat");
  console.log("Support Telegram tests passed (forwarding, replies from Telegram, chats survive logout until ended, guest limits, webhook secret).");
})().catch(error => { console.error(error); process.exit(1); });
