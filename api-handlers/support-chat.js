"use strict";
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../lib/auth");
const { enforceAuthRateLimit, getClientAddress } = require("../lib/rate-limit");
const crypto = require("node:crypto");
const { ensureSupportSchema } = require("../lib/support-schema");
const { forwardCustomerMessage, ensureTelegramWebhook } = require("../lib/support-telegram");
const { generateSupportReply, config: supportAiConfig } = require("../lib/support-ai");

const MAX_MESSAGE = 4000;
const HANDOFF_RE = /\b(human|real person|live agent|customer support|talk to (a |)person|speak to (a |)person|support agent|representative)\b/i;

const HELP_TOPICS = [
  [/\b(register|sign ?up|create (an? )?account|new account)\b/i,
    "To create an account, open My account / Sign in, choose Create account, enter your name and email, then follow the email-verification link or code. After verification, sign in and open the dashboard. Never share your password or verification code with support."],
  [/\b(login|log in|sign ?in|cannot access|can't access|locked out|password)\b/i,
    "To sign in, open My account and use the email and password registered with VerifyFlow. For a forgotten password, use Forgot password on the sign-in page and follow the reset email. Check your spam/junk folder too. If the reset email does not arrive, ask for a human support agent."],
  [/\b(business email|mailbox)\b/i,
    "Business Email checkout is currently unavailable while the branded webmail SSL setup is being completed. No payment will be collected. When enabled, it will use direct checkout, not wallet payment. You will need a domain registered through your VerifyFlow account."],
  [/\b(email|verify(ing|ication)?|verification link|verification code|confirm email|resend)\b/i,
    "Email verification is required before you can use account features. Open the latest VerifyFlow verification email and follow its link. Check spam/junk and make sure you are checking the same email address you registered with. Use the Resend verification email option on the account page if available. An expired link should be replaced by a newly requested one."],
  [/\b(otp|sms code|text message|sms not|code not|no code|not received|waiting for code)\b/i,
    "For an SMS verification order, first complete checkout and confirm the order appears in Dashboard → Recent orders. The assigned phone number appears on the order. The verification code and received SMS text appear there once the supplier delivers them; use Check for SMS to refresh while waiting. Some services take longer or may expire. Never send the OTP to anyone, including support. If the order stays waiting or expires, request human support with your order number."],
  [/\b(phone number|number rental|rent(al)?|long.?term|dedicated number)\b/i,
    "Open the Long-term numbers or Dedicated numbers category, choose an available country/service and review the displayed duration and price before checkout. After payment, check Recent orders for the order status and any number or activation details. Availability and permitted durations depend on the selected service."],
  [/\b(esim|e-sim|qr code|activation)\b/i,
    "eSIM purchases are not available on VerifyFlow yet. The eSIM section is coming soon, so you cannot place or pay for an eSIM order at the moment. Please check the dashboard again after the service is officially enabled."],
  [/\b(proxy|proxies|ip address|gateway)\b/i,
    "Open Mobile proxies and review each plan's type, duration, availability and price. After a successful order, use the order details in your account for any connection information supplied for that plan. Keep proxy credentials private and never post them in a public chat."],
  [/\b(smm|social media|boost|followers|likes|views|comments|subscribers|instagram|tiktok|youtube)\b/i,
    "For Social Media Boosters, choose a published service, paste the public target URL (profile, post or content link) requested on the product card, and enter a quantity within the displayed minimum and maximum. Verify the URL carefully before checkout. Pay from your VerifyFlow wallet. Once the order is paid, it is submitted to its configured fulfilment provider when live fulfilment is enabled. Progress can take time and depends on the service and target account. Do not submit private links or change the target while the order is processing."],
  [/\b(link|url|target|profile|post)\b/i,
    "For Social Media Boosters, use the public URL of the exact profile, post, video or content item requested by that service. Make sure it opens without logging in and belongs to the correct platform. A wrong or private URL can prevent a supplier from completing the order."],
  [/\b(quantity|minimum|maximum|units)\b/i,
    "Enter a whole-number quantity that is between the minimum and maximum shown on the product card. The estimated SMM total is calculated from the retail rate per 1,000 and your selected quantity. The server checks the product, quantity and final quote again during checkout."],
  [/\b(payment|pay(ment)?|card|checkout|wallet|squad|crypto|declined|failed payment)\b/i,
    "Add money to your VerifyFlow wallet by bank transfer, Flutterwave (card, bank transfer or USSD) or Crypto (NOWPayments). Once the top-up is confirmed by the payment provider, the funds appear in your wallet. Most product orders are paid from your wallet. Business Email is the exception and will use direct checkout when enabled; it is currently unavailable while branded webmail SSL is being completed. Check Wallet activity and Recent orders after checkout; check the Business Email page for mailbox-order status. Closing a payment page does not by itself prove a payment succeeded. Do not pay again while an earlier payment is still pending; ask human support to review the payment reference if the status does not update."],
  [/\b(paid|payment successful|deducted|debited|charged|money gone|not delivered|not working|stuck|pending order)\b/i,
    "A payment and a fulfilled supplier order are separate steps. VerifyFlow confirms each payment before adding wallet funds or starting Business Email fulfilment. Most product orders are paid from your wallet; Business Email is currently unavailable while branded webmail SSL is being completed and will use direct checkout when enabled. Check Wallet activity for top-ups, Dashboard → Recent orders for other services, and the Business Email page for mailbox orders. If an order remains stuck or shows failed, request a human review with your order number. Never send full card details, banking passwords or OTPs."],
  [/\b(refund|money back|reversal|reverse|cancel order|cancel)\b/i,
    "Refunds and reversals require an order/payment review. I cannot approve or promise a refund in this chat. Please request a human support agent and provide your VerifyFlow order number plus a short description. Never send full card details, banking passwords or OTPs."],
  [/\b(order history|recent orders|order status|track|tracking|where is my order)\b/i,
    "Sign in and open the dashboard. The Recent orders section shows your order number, product and current status. SMS verification orders also show their assigned number and display the OTP/SMS text when received. Use the refresh control on an SMS order if it is still waiting. For payment or fulfilment problems, share only the order number with human support."],
  [/\b(account|profile|details|change email|change name)\b/i,
    "Open My account to review your profile and account options. For account changes that are not available on the page, request human support. Support will never need your password, OTP, full card number or secret key."],
  [/\b(supplier|provider|api key|admin|backend|internal)\b/i,
    "VerifyFlow keeps supplier connections and operational credentials private. Customers only need the product, price, order status and their own delivery details. For an order issue, I can connect you to customer support without exposing internal supplier information."]
];

const HANDOFF_NOTICE = "I'm VerifyFlow's AI assistant, and I've passed this chat to the owner. They'll reply here as soon as they can. This chat stays open, even if you log out, until you end it.";

// The signed-in customer's own recent orders, for the AI assistant. No phone numbers or codes.
async function recentOrders(db, userId) {
  const result = await db.query(
    `SELECT o.order_number, o.product_name, o.status, o.currency, o.total_minor, o.created_at,
            (o.metadata#>>'{fulfilment,customerDelivery,code}') IS NOT NULL AS has_code,
            (o.metadata->'walletRefund') IS NOT NULL AS refunded,
            (SELECT j.status FROM vf_fulfilment_jobs j WHERE j.order_id=o.id LIMIT 1) AS fulfilment_status
       FROM vf_orders o WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 8`, [userId]);
  return result.rows;
}

function buildAssistantReply(message) {
  const question = String(message || "").trim();
  for (const [pattern, answer] of HELP_TOPICS) {
    if (pattern.test(question)) return answer;
  }
  return "I can guide you through VerifyFlow accounts and email verification, SMS verification, rentals, eSIM, proxies, Social Media Boosters, checkout and order tracking. Please describe the page or step where you are stuck. For a payment/order review or anything I cannot resolve, tap Talk to customer support and an admin will reply in this chat.";
}

function isAdmin(user) {
  const allowed = String(process.env.VERIFYFLOW_ADMIN_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(String(user.email || "").toLowerCase());
}
function cleanMessage(value) {
  return String(value || "").trim().slice(0, MAX_MESSAGE);
}
// Each browser keeps a random support token (localStorage) so an open chat survives
// logging out, closing the tab or switching pages. Only its SHA-256 hash is stored.
function readSupportToken(req) {
  const value = String(req.headers?.["x-support-token"] || "").trim();
  return /^[A-Za-z0-9_-]{32,64}$/.test(value) ? value : null;
}
function hashToken(token) {
  return token ? crypto.createHash("sha256").update(token).digest("hex") : null;
}
function newSupportToken() {
  return crypto.randomBytes(24).toString("base64url");
}
const OPEN_CONVERSATION_COLUMNS = "c.id,c.user_id,c.status,c.subject,c.created_at,c.updated_at";

// The open chat for this visitor: their account's chat first, otherwise the chat this
// browser started (a signed-in customer adopts a chat they began while signed out).
async function findOpenConversation(db, user, tokenHash) {
  if (user) {
    const mine = await db.query("SELECT " + OPEN_CONVERSATION_COLUMNS + " FROM vf_support_conversations c WHERE c.user_id=$1 AND c.status <> 'closed' ORDER BY c.updated_at DESC LIMIT 1", [user.id]);
    if (mine.rowCount) return mine.rows[0];
  }
  if (!tokenHash) return null;
  const byToken = await db.query("SELECT " + OPEN_CONVERSATION_COLUMNS + " FROM vf_support_conversations c WHERE c.client_token_hash=$1 AND c.status <> 'closed' ORDER BY c.updated_at DESC LIMIT 1", [tokenHash]);
  if (!byToken.rowCount) return null;
  const conversation = byToken.rows[0];
  if (user && conversation.user_id && conversation.user_id !== user.id) return null;
  if (user && !conversation.user_id) {
    await db.query("UPDATE vf_support_conversations SET user_id=$2,updated_at=NOW() WHERE id=$1 AND user_id IS NULL", [conversation.id, user.id]);
    conversation.user_id = user.id;
  }
  return conversation;
}

async function customer(req, res, deps = {}) {
  const user = await getSessionUser(req);
  const token = readSupportToken(req);
  // A visitor with no account and no chat on this browser has nothing saved yet.
  if (req.method === "GET" && !user && !token) return sendJson(res, 200, { ok:true, guest:true, conversation:null, messages:[] });
  const db = getPool();
  await ensureSupportSchema(db);
  const forward = deps.forward || forwardCustomerMessage;
  const ai = deps.ai || generateSupportReply;
  const tokenHash = hashToken(token);

  if (req.method === "GET") {
    const conversation = await findOpenConversation(db, user, tokenHash);
    if (!conversation) return sendJson(res, 200, { ok:true, guest:!user, conversation:null, messages:[] });
    const m = await db.query(
      "SELECT id,sender_role,message,created_at FROM vf_support_messages WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 100",
      [conversation.id]
    );
    const { user_id: ownerId, ...publicConversation } = conversation;
    return sendJson(res, 200, { ok:true, guest:!user, linkedToAccount:Boolean(ownerId), conversation:publicConversation, messages:m.rows.reverse() });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow","GET, POST");
    return sendJson(res,405,{ok:false,error:"Method not allowed."});
  }
  if (!sameOrigin(req)) return sendJson(res,403,{ok:false,error:"Request origin not allowed."});
  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res,400,{ok:false,error:"Please send a valid support message."}); }

  // The customer ends the chat; only then does the next message start a fresh one.
  if (body.action === "end") {
    const conversation = await findOpenConversation(db, user, tokenHash);
    if (!conversation) return sendJson(res,200,{ok:true,ended:false});
    await db.query("UPDATE vf_support_conversations SET status='closed',ended_at=NOW(),updated_at=NOW() WHERE id=$1",[conversation.id]);
    if (conversation.status === "human") await forward({ conversationId: conversation.id, customer: user, ended: true });
    return sendJson(res,200,{ok:true,ended:true});
  }

  const message = cleanMessage(body.message);
  const wantsHuman = body.handoff === true || HANDOFF_RE.test(message);
  if (!message && !wantsHuman) return sendJson(res,400,{ok:false,error:"Enter a message first."});

  if (user) {
    const recent = await db.query(
      "SELECT count(*)::int AS n FROM vf_support_messages m JOIN vf_support_conversations c ON c.id=m.conversation_id WHERE c.user_id=$1 AND m.sender_role='customer' AND m.created_at > NOW()-INTERVAL '1 minute'",
      [user.id]
    );
    if (recent.rows[0].n >= 12) return sendJson(res,429,{ok:false,error:"Please wait a moment before sending another message."});
  } else {
    const guestIdentity = getClientAddress(req) || "anonymous-support-visitor";
    if (await enforceAuthRateLimit(req,res,{scope:"support-guest-help",identifier:guestIdentity,ipLimit:30,identityLimit:30,windowSeconds:60})) return;
  }

  let conversation = await findOpenConversation(db, user, tokenHash);
  // A signed-out visitor may keep talking in a chat that belongs to an account (it was
  // opened while signed in on this browser), but a new human chat needs an account.
  if (!user && wantsHuman && !(conversation && (conversation.user_id || conversation.status === "human"))) {
    return sendJson(res,401,{
      ok:false,
      error:"Please sign in or create a VerifyFlow account to start a private conversation with a human support agent.",
      signInUrl:"/account.html"
    });
  }
  if (!message && wantsHuman && !conversation) {
    return sendJson(res,400,{ok:false,error:"Send a short message so our support team knows what you need help with."});
  }

  let issuedToken = null;
  if (!conversation) {
    issuedToken = token || newSupportToken();
    const created = await db.query(
      "INSERT INTO vf_support_conversations(user_id,status,client_token_hash) VALUES($1,'ai',$2) RETURNING id,user_id,status",
      [user ? user.id : null, hashToken(issuedToken)]
    );
    conversation = created.rows[0];
  } else if (token && !issuedToken) {
    // Remember this browser too, so the chat is still here after logging out.
    await db.query("UPDATE vf_support_conversations SET client_token_hash=$2 WHERE id=$1 AND client_token_hash IS DISTINCT FROM $2", [conversation.id, tokenHash]);
  } else if (!token) {
    issuedToken = newSupportToken();
    await db.query("UPDATE vf_support_conversations SET client_token_hash=$2 WHERE id=$1", [conversation.id, hashToken(issuedToken)]);
  }
  const tokenField = issuedToken ? { supportToken: issuedToken } : {};

  if (message) await db.query("INSERT INTO vf_support_messages(conversation_id,sender_role,sender_user_id,message) VALUES($1,'customer',$2,$3)",[conversation.id,user ? user.id : null,message]);

  if (wantsHuman || conversation.status === "human") {
    await db.query("UPDATE vf_support_conversations SET status='human',last_message_at=NOW(),updated_at=NOW() WHERE id=$1",[conversation.id]);
    let customerDetails = user;
    if (!customerDetails && conversation.user_id) {
      const owner = await db.query("SELECT email,full_name FROM vf_users WHERE id=$1",[conversation.user_id]);
      customerDetails = owner.rows[0] || null;
    }
    if (wantsHuman && conversation.status !== "human") {
      await db.query("INSERT INTO vf_support_messages(conversation_id,sender_role,message) VALUES($1,'assistant',$2)",[conversation.id,HANDOFF_NOTICE]);
      // Give the admin the earlier part of the chat too.
      const earlier = await db.query("SELECT sender_role,message FROM vf_support_messages WHERE conversation_id=$1 AND sender_role='customer' ORDER BY created_at DESC LIMIT 4",[conversation.id]);
      const context = earlier.rows.reverse().map(r => "• " + r.message).join("\n");
      await forward({ conversationId: conversation.id, customer: customerDetails, message: context || message, handoff: true });
    } else if (message) {
      await forward({ conversationId: conversation.id, customer: customerDetails, message });
    }
    return sendJson(res,200,{ok:true,status:"human",handedOff:wantsHuman && conversation.status !== "human",...tokenField,message:wantsHuman ? "Your message has been sent to human support." : "Your message has been added to the conversation."});
  }

  // The AI assistant answers first; the built-in answers are the fallback if it is off or fails.
  const ownerId = user ? user.id : conversation.user_id || null;
  let answer = null;
  if (deps.ai || supportAiConfig()) try {
    const history = await db.query("SELECT sender_role,message FROM vf_support_messages WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 12",[conversation.id]);
    const orders = ownerId ? await recentOrders(db, ownerId) : null;
    answer = await ai({ history: history.rows.slice().reverse(), orders });
  } catch (error) {
    console.error("[support-ai/context]", error.code || error.message);
  }
  const reply = answer ? answer.reply : buildAssistantReply(message);
  await db.query("INSERT INTO vf_support_messages(conversation_id,sender_role,message) VALUES($1,'assistant',$2)",[conversation.id,reply]);

  // The assistant decided this needs the owner (a request for a person in other words, a refund, a missing top-up).
  if (answer && answer.handoff && ownerId) {
    await db.query("UPDATE vf_support_conversations SET status='human',last_message_at=NOW(),updated_at=NOW() WHERE id=$1",[conversation.id]);
    let customerDetails = user;
    if (!customerDetails) {
      const owner = await db.query("SELECT email,full_name FROM vf_users WHERE id=$1",[ownerId]);
      customerDetails = owner.rows[0] || null;
    }
    const earlier = await db.query("SELECT sender_role,message FROM vf_support_messages WHERE conversation_id=$1 AND sender_role='customer' ORDER BY created_at DESC LIMIT 4",[conversation.id]);
    const context = earlier.rows.reverse().map(r => "• " + r.message).join("\n");
    await forward({ conversationId: conversation.id, customer: customerDetails, message: (context || message) + "\n\n(Passed on by the AI assistant.)", handoff: true });
    return sendJson(res,200,{ok:true,status:"human",handedOff:true,ai:true,reply,...tokenField});
  }
  await db.query("UPDATE vf_support_conversations SET last_message_at=NOW(),updated_at=NOW() WHERE id=$1",[conversation.id]);
  const guestNeedsSignIn = Boolean(answer && answer.handoff && !ownerId);
  return sendJson(res,200,{ok:true,status:user ? "ai" : "guest",guest:!user,ai:Boolean(answer),reply,...(guestNeedsSignIn ? { signInUrl:"/account.html" } : {}),...tokenField});
}

async function admin(req,res) {
  const user = await getSessionUser(req);
  if (!user) return sendJson(res,401,{ok:false,error:"Please sign in."});
  if (!isAdmin(user)) return sendJson(res,403,{ok:false,error:"Not authorized."});
  const db = getPool();
  await ensureSupportSchema(db);
  ensureTelegramWebhook().catch(() => {});
  if (req.method === "GET") {
    const id = String(req.query?.conversationId || "");
    if (id) {
      const result = await db.query(
        "SELECT c.id,c.status,c.subject,c.created_at,c.updated_at,u.email,u.full_name FROM vf_support_conversations c LEFT JOIN vf_users u ON u.id=c.user_id WHERE c.id=$1 LIMIT 1",[id]
      );
      if (!result.rowCount) return sendJson(res,404,{ok:false,error:"Conversation not found."});
      const messages = await db.query("SELECT id,sender_role,message,created_at FROM vf_support_messages WHERE conversation_id=$1 ORDER BY created_at ASC LIMIT 100",[id]);
      return sendJson(res,200,{ok:true,conversation:result.rows[0],messages:messages.rows});
    }
    const rows = await db.query(
      "SELECT c.id,c.status,c.subject,c.last_message_at,c.created_at,u.email,u.full_name,(SELECT message FROM vf_support_messages m WHERE m.conversation_id=c.id ORDER BY created_at DESC LIMIT 1) AS last_message FROM vf_support_conversations c LEFT JOIN vf_users u ON u.id=c.user_id WHERE c.status <> 'closed' ORDER BY CASE c.status WHEN 'human' THEN 0 ELSE 1 END,c.last_message_at DESC LIMIT 100"
    );
    return sendJson(res,200,{ok:true,conversations:rows.rows});
  }
  if (req.method !== "POST") {
    res.setHeader("Allow","GET, POST");
    return sendJson(res,405,{ok:false,error:"Method not allowed."});
  }
  if (!sameOrigin(req)) return sendJson(res,403,{ok:false,error:"Request origin not allowed."});
  let body;
  try { body=await readJson(req); } catch { return sendJson(res,400,{ok:false,error:"Please submit a valid reply."}); }
  const id=String(body.conversationId||""), message=cleanMessage(body.message);
  if (!id || !message) return sendJson(res,400,{ok:false,error:"Conversation and reply are required."});
  const exists=await db.query("SELECT id FROM vf_support_conversations WHERE id=$1 AND status <> 'closed'",[id]);
  if (!exists.rowCount) return sendJson(res,404,{ok:false,error:"Open conversation not found."});
  await db.query("INSERT INTO vf_support_messages(conversation_id,sender_role,sender_user_id,message) VALUES($1,'admin',$2,$3)",[id,user.id,message]);
  await db.query("UPDATE vf_support_conversations SET status='human',last_message_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
  return sendJson(res,200,{ok:true,message:"Reply sent."});
}
module.exports = async function handler(req,res) {
  try {
    if ((req.query && String(req.query.path || "").startsWith("admin/support")) || (req.url && new URL(String(req.url),"https://verifyflow.invalid").pathname.includes("/admin/support"))) return await admin(req,res);
    return await customer(req,res);
  } catch(error) {
    console.error("[support]",error.code||error.message);
    return sendJson(res,503,{ok:false,error:"Customer support is temporarily unavailable."});
  }
};
module.exports.buildAssistantReply = buildAssistantReply;
module.exports.customer = customer;
