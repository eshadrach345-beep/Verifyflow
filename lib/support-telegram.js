"use strict";
// Two-way customer support over Telegram.
// - Customer messages in a human-support chat are forwarded to the admin Telegram chat.
// - The admin answers by replying (swipe-reply) to that Telegram message; the reply is
//   saved as an admin message and appears in the customer's chat widget.
// - Replying with /end closes the customer's chat. /chats lists open human chats.
// Telegram calls /api/telegram/webhook with a secret header derived from the bot token,
// so no extra setting is needed. The webhook is registered automatically on the live site.
const crypto = require("node:crypto");
const { sendAdminTelegramDetailed } = require("./telegram");

const TRANSFER_REF_RE = /^Ref: (VFWALLET_[A-F0-9]{24})$/m;
const CHAT_ID_RE = /Chat ID: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const WEBHOOK_PATH = "/api/telegram/webhook";

function botToken(env = process.env) { return String(env.TELEGRAM_BOT_TOKEN || "").trim(); }
function adminChatId(env = process.env) { return String(env.TELEGRAM_ADMIN_CHAT_ID || "").trim(); }
function configured(env = process.env) { return Boolean(botToken(env) && adminChatId(env)); }

// Telegram allows 1-256 characters of A-Z, a-z, 0-9, _ and -.
function webhookSecret(env = process.env) {
  const token = botToken(env);
  if (!token) return "";
  return crypto.createHmac("sha256", token).update("verifyflow-support-webhook-v1").digest("hex");
}

function verifyWebhookSecret(header, env = process.env) {
  const expected = webhookSecret(env);
  const given = String(header || "");
  if (!expected || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

function webhookUrl(env = process.env) {
  const base = String(env.VERIFYFLOW_TELEGRAM_WEBHOOK_BASE || "https://www.verifyflow.live").trim().replace(/\/+$/, "");
  return base + WEBHOOK_PATH;
}

async function telegramApi(method, payload, env = process.env) {
  const response = await fetch("https://api.telegram.org/bot" + botToken(env) + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload || {}),
    signal: AbortSignal.timeout(10000)
  });
  return response.json().catch(() => ({ ok: false }));
}

// Registers the webhook once per server instance, on the live site only. A webhook that
// points somewhere else (another app using the same bot) is never replaced.
let webhookReady = null;
let webhookRetryAt = 0;
// A webhook left by an earlier VerifyFlow address (for example the expired verifyflow.us.ci or an old
// Vercel deployment) is ours to replace; one pointing to an unrelated service is left alone.
function isOurOldWebhook(current) {
  try {
    const host = new URL(current).hostname.toLowerCase();
    return host.includes("verifyflow");
  } catch { return false; }
}
function ensureTelegramWebhook(env = process.env) {
  if (env.VERCEL_ENV !== "production" || !configured(env)) return Promise.resolve(false);
  // After a failure wait 10 minutes before asking Telegram again, so busy pages never pile up calls.
  if (!webhookReady && Date.now() < webhookRetryAt) return Promise.resolve(false);
  if (!webhookReady) {
    webhookReady = (async () => {
      const url = webhookUrl(env);
      const info = await telegramApi("getWebhookInfo", {}, env);
      const current = String(info?.result?.url || "");
      if (current && current !== url && !isOurOldWebhook(current)) {
        let host = "unknown";
        try { host = new URL(current).hostname; } catch {}
        console.error("[support-telegram] bot webhook points to another service (" + host + "); not replacing it");
        return false;
      }
      if (current === url) return true;
      const set = await telegramApi("setWebhook", {
        url, secret_token: webhookSecret(env), allowed_updates: ["message"], drop_pending_updates: false
      }, env);
      if (!set?.ok) throw new Error("setWebhook failed");
      console.info("[support-telegram] webhook set to " + new URL(url).hostname);
      return true;
    })().then(ok => {
      if (!ok) { webhookReady = null; webhookRetryAt = Date.now() + 10 * 60 * 1000; }
      return ok;
    }, error => {
      webhookReady = null;
      webhookRetryAt = Date.now() + 10 * 60 * 1000;
      console.error("[support-telegram/webhook]", error.message);
      return false;
    });
  }
  return webhookReady;
}

function clean(value, max = 180) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) || "Not provided";
}

function customerLabel(customer) {
  if (!customer || (!customer.email && !customer.full_name)) return "Guest (not signed in)";
  return clean(customer.full_name || "Customer", 80) + " · " + clean(customer.email, 120);
}

// Forwards one customer message. Never throws: chat must keep working if Telegram is down.
async function forwardCustomerMessage({ conversationId, customer, message, handoff = false, ended = false }) {
  try {
    if (!configured()) return false;
    ensureTelegramWebhook().catch(() => {});
    const lines = [
      ended ? "🔚 SUPPORT CHAT ENDED BY CUSTOMER" : handoff ? "🙋 NEW SUPPORT REQUEST" : "💬 SUPPORT MESSAGE",
      "From: " + customerLabel(customer),
      "",
      ended ? "The customer closed this chat." : clean(message, 3200),
      "",
      "Chat ID: " + conversationId,
      ...(ended ? [] : ["↩️ Reply to this message to answer the customer. Reply /end to close the chat."])
    ];
    const result = await sendAdminTelegramDetailed(lines.join("\n"));
    return result.ok === true;
  } catch (error) {
    console.error("[support-telegram/forward]", error.code || error.message);
    return false;
  }
}

async function sendToAdminChat(text, replyTo) {
  return telegramApi("sendMessage", {
    chat_id: adminChatId(), text: String(text).slice(0, 3900), disable_web_page_preview: true,
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {})
  }).catch(() => null);
}

// Handles one Telegram update. Returns a short status for logs/tests.
async function handleTelegramUpdate(update, db) {
  const message = update?.message;
  if (!message || String(message.chat?.id) !== adminChatId()) return "ignored";
  if (message.from?.is_bot) return "ignored";
  const text = String(message.text || "").trim();
  const quoted = String(message.reply_to_message?.text || "");
  const match = quoted.match(CHAT_ID_RE);

  // Bank transfer alerts: reply /confirm or /reject to settle the deposit from Telegram.
  const transfer = quoted.match(TRANSFER_REF_RE);
  if (transfer && /^\/(confirm|reject)\b/i.test(text)) {
    const action = text.slice(1).split(/\s/)[0].toLowerCase();
    const { settleBankTransfer } = require("./bank-transfer");
    try {
      const result = await settleBankTransfer(transfer[1], action, "telegram-admin", { pool: db });
      await sendToAdminChat(result.alreadyDone ? "ℹ️ This transfer was already confirmed earlier; nothing was changed."
        : result.status === "paid" ? "✅ Confirmed. The customer's wallet has been credited and they have been emailed."
          : "❌ Rejected. The customer's payment page now says the transfer was not found.", message.message_id);
      return action === "confirm" ? "transfer_confirmed" : "transfer_rejected";
    } catch (error) {
      await sendToAdminChat("⚠️ Could not update this transfer: " + (error.code === "PAYMENT_NOT_FOUND" ? "it was not found." : "please try again or use the admin page."), message.message_id);
      return "transfer_error";
    }
  }
  if (transfer) {
    await sendToAdminChat("Reply /confirm once the money is in your account, or /reject if it never arrived.", message.message_id);
    return "help";
  }

  if (!match) {
    if (/^\/chats\b/i.test(text)) {
      const open = await db.query(
        "SELECT c.id,c.last_message_at,u.email,u.full_name FROM vf_support_conversations c LEFT JOIN vf_users u ON u.id=c.user_id " +
        "WHERE c.status='human' ORDER BY c.last_message_at DESC LIMIT 15"
      );
      const body = open.rowCount
        ? open.rows.map(r => "• " + customerLabel(r) + "\n  Chat ID: " + r.id).join("\n")
        : "No open human-support chats.";
      await sendToAdminChat("Open support chats (reply to a customer's forwarded message to answer):\n\n" + body, message.message_id);
      return "listed";
    }
    if (message.reply_to_message || /^\/(help|start)\b/i.test(text)) {
      await sendToAdminChat("To answer a customer, swipe-reply to their forwarded support message (it shows a Chat ID). Commands: /chats lists open chats; reply /end to close one.", message.message_id);
      return "help";
    }
    return "ignored";
  }

  const conversationId = match[1].toLowerCase();
  const found = await db.query(
    "SELECT c.id,c.status,u.email,u.full_name FROM vf_support_conversations c LEFT JOIN vf_users u ON u.id=c.user_id WHERE c.id=$1 LIMIT 1",
    [conversationId]
  );
  if (!found.rowCount) {
    await sendToAdminChat("⚠️ That support chat was not found.", message.message_id);
    return "not_found";
  }
  const conversation = found.rows[0];
  if (conversation.status === "closed") {
    await sendToAdminChat("⚠️ This chat has already ended, so the customer will not see replies. They can start a new chat from the website.", message.message_id);
    return "closed";
  }
  if (!text) {
    await sendToAdminChat("⚠️ Only text replies can be sent to customers.", message.message_id);
    return "not_text";
  }
  if (/^\/end\b/i.test(text)) {
    await db.query("INSERT INTO vf_support_messages(conversation_id,sender_role,message) VALUES($1,'assistant',$2)",
      [conversationId, "Our support team has marked this conversation as resolved. Send a new message any time if you need more help."]);
    await db.query("UPDATE vf_support_conversations SET status='closed',ended_at=NOW(),updated_at=NOW() WHERE id=$1", [conversationId]);
    await sendToAdminChat("✅ Chat closed for " + customerLabel(conversation) + ".", message.message_id);
    return "ended";
  }
  await db.query("INSERT INTO vf_support_messages(conversation_id,sender_role,message) VALUES($1,'admin',$2)",
    [conversationId, text.slice(0, 4000)]);
  await db.query("UPDATE vf_support_conversations SET status='human',last_message_at=NOW(),updated_at=NOW() WHERE id=$1", [conversationId]);
  await sendToAdminChat("✅ Sent to " + customerLabel(conversation) + ".", message.message_id);
  return "replied";
}

module.exports = {
  CHAT_ID_RE, WEBHOOK_PATH, webhookSecret, verifyWebhookSecret, webhookUrl, ensureTelegramWebhook,
  forwardCustomerMessage, handleTelegramUpdate, customerLabel
};
