"use strict";

const { getPool } = require("./auth");
const fivesim = require("./fivesim");
const herosms = require("./herosms");
const voidmob = require("./voidmob");
const { placeSmmOrder, getSmmOrderStatus, getSmmBalance } = require("./smm-service");
const { refundFailedOrder, postWalletTransaction } = require("./wallet");
const cloudzy = require("./cloudzy");
const { encryptPassword, decryptPassword } = require("./cloudzy-credentials");
const proxycheap = require("./proxycheap");
const { notifySupplierOrder } = require("./telegram");
const { queueOrderEmail } = require("./customer-emails");

function eventDetails(values) {
  return JSON.stringify(values || {});
}

async function provisionProxyCheapMobile(orderId, supplierInput) {
  const serviceId = proxycheap.safeId(supplierInput?.serviceId, "service ID");
  const config = proxycheap.buildProxyConfig(serviceId, supplierInput?.config || {});
  const created = await proxycheap.executeOrder(serviceId, config);
  const supplierOrderId = proxycheap.extractOrderId(created);
  if (!supplierOrderId) { const error = new Error("Proxy-Cheap did not return a valid order reference."); error.code = "PROXYCHEAP_OUTCOME_UNKNOWN"; throw error; }
  try {
    await getPool().query("UPDATE vf_fulfilment_jobs SET supplier_order_id=$2, supplier_status='pending', updated_at=NOW() WHERE order_id=$1", [orderId, supplierOrderId]);
    await getPool().query("UPDATE vf_orders SET supplier_order_id=$2, updated_at=NOW() WHERE id=$1", [orderId, supplierOrderId]);
  } catch (cause) {
    const error = new Error("Proxy-Cheap order was created but its reference could not be saved locally.");
    error.code = "PROXYCHEAP_OUTCOME_UNKNOWN";
    error.cause = cause;
    throw error;
  }
  let detail = created, proxies = [];
  try { [detail, proxies] = await Promise.all([proxycheap.getOrder(supplierOrderId), proxycheap.getOrderProxies(supplierOrderId)]); }
  catch (error) { console.error("[proxycheap/credential-fetch]", error.code || "PROXYCHEAP_CREDENTIALS_PENDING"); }
  const supplierData = proxycheap.summarizeProxies(detail, proxies);
  return { supplierOrderId, status: supplierData.status || "pending", chargedPriceCents: null, supplierData };
}

function secureBusinessEmailWebmailUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" &&
      url.hostname.toLowerCase() === "mail.verifyflow.us.ci" &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

function fulfilmentEnabledForOrder(provider, metadata = {}, env = process.env, productType = "") {
  // Final supplier-purchase gate: sandbox and unapproved live orders never buy inventory.
  if (metadata?.sandboxTest === true || metadata?.noFulfilment === true) return false;
  // Manual hosting, SSL, VPS and RDP orders stay in the admin queue; they never trigger supplier auto-buy.
  if (provider === "manual" && productType === "manual_service") return false;
  if (String(env.SQUAD_ENVIRONMENT || "").toUpperCase() !== "LIVE") return false;
  if (env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") return false;
  if (provider === "openprovider") {
    return productType === "business_email" &&
      env.VERIFYFLOW_BUSINESS_EMAIL_ENABLED === "true" &&
      secureBusinessEmailWebmailUrl(env.NEXT_PUBLIC_WEBMAIL_URL) &&
      Boolean(env.OPENPROVIDER_API_URL && env.OPENPROVIDER_USERNAME && env.OPENPROVIDER_PASSWORD &&
        env.OPENPROVIDER_RESELLER_HANDLE && env.OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR &&
        env.BUSINESS_EMAIL_ENCRYPTION_KEY);
  }
  // Bitcall is retired. Historical orders require manual reconciliation; never contact the old supplier.
  if (provider === "bitcall") return false;
  if (provider === "fivesim") return productType === "sms_otp" && Boolean(env.FIVESIM_API_KEY) && env.FIVESIM_FULFILMENT_ENABLED === "true" && env.FIVESIM_AUTOBUY_CONFIRMED === "true";
  if (provider === "herosms") return productType === "sms_otp" && Boolean(env.HEROSMS_API_KEY) && env.HEROSMS_FULFILMENT_ENABLED === "true" && env.HEROSMS_AUTOBUY_CONFIRMED === "true";
  if (provider === "voidmob") return ["long_term_number", "dedicated_number"].includes(productType) && Boolean(env.VOIDMOB_API_KEY) && env.VOIDMOB_FULFILMENT_ENABLED === "true" && env.VOIDMOB_AUTOBUY_CONFIRMED === "true";
  if (provider === "cloudzy") return env.VERIFYFLOW_CLOUDZY_ENABLED === "true" && productType === "rdp_server" && env.CLOUDZY_FULFILMENT_ENABLED === "true" && env.CLOUDZY_AUTOBUY_CONFIRMED === "true" && env.CLOUDZY_RENEWAL_MANAGEMENT_CONFIRMED === "true" && Boolean(env.CRON_SECRET);
  if (provider === "proxycheap") return productType === "mobile_proxy" && Boolean(env.PROXYCHEAP_API_KEY && env.PROXYCHEAP_API_SECRET) && env.PROXYCHEAP_FULFILMENT_ENABLED === "true" && env.PROXYCHEAP_AUTOBUY_CONFIRMED === "true";
  if (provider === "justanotherpanel") {
    return productType === "smm_service" &&
      Boolean(env.JUSTANOTHERPANEL_API_KEY) &&
      env.JUSTANOTHERPANEL_FULFILMENT_ENABLED === "true" &&
      env.JUSTANOTHERPANEL_AUTOBUY_CONFIRMED === "true";
  }
  return false;
}

function isFiveSimUncertainError(error = {}) {
  const code = String(error?.code || "");
  return /^FIVESIM_(?:TIMEOUT|NETWORK_ERROR(?:_|$))/.test(code) || Number(error?.status || 0) >= 500;
}

function mapSupplierState(productType, supplierStatus, delivery = null) {
  const status = String(supplierStatus || "").toLowerCase();
  const failedStatuses = ["cancelled", "canceled", "failed", "refunded", "rejected", "error", "timeout", "banned"];
  if (productType === "hlr_lookup") {
    if (["completed", "partially_completed"].includes(status)) return "completed";
    if (failedStatuses.includes(status) || status === "cancelled") return "failed";
    return "submitted";
  }
  if (productType === "sms_otp") {
    // 5SIM's RECEIVED means "number issued, waiting for the SMS". An SMS order is only
    // delivered once a code exists, so it stays open (and refundable on TIMEOUT) until then.
    if (delivery?.code) return "completed";
    if (status === "code_received" || status === "completed" || status === "success" || status === "finished") return "completed";
    if (failedStatuses.includes(status) || status === "expired") return "failed";
    return "submitted";
  }
  if (productType === "long_term_number" || productType === "dedicated_number") {
    if (status === "active" || status === "expired") return "completed";
    if (failedStatuses.includes(status)) return "failed";
    return "submitted";
  }
  if (productType === "esim") {
    if (["completed", "active", "ready", "installed", "delivered", "partially_delivered"].includes(status)) return "completed";
    if (failedStatuses.includes(status)) return "failed";
    return "submitted";
  }
  if (productType === "mobile_proxy") {
    if (["active", "expired", "exhausted", "completed"].includes(status)) return "completed";
    if (failedStatuses.includes(status)) return "failed";
    return "submitted";
  }
  if (productType === "business_email") {
    if (["active", "completed"].includes(status)) return "completed";
    if (["dns_pending", "propagating", "pending", "provisioning"].includes(status)) return "submitted";
    if (failedStatuses.includes(status)) return "failed";
    return "submitted";
  }
  if (productType === "rdp_server") {
    if (["active", "running", "ready", "completed"].includes(status)) return "completed";
    if (failedStatuses.includes(status)) return "failed";
    return "submitted";
  }
  if (productType === "smm_service") {
    if (status === "completed") return "completed";
    if (failedStatuses.includes(status)) return "failed";
    return "submitted";
  }
  return "failed";
}

function extractOtpCode(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  if (/^[A-Za-z0-9]{4,10}$/.test(text)) return text;
  const labelled = text.match(/(?:\botp(?:\s+code)?\b|one[ -]?time(?: password)?|verification(?:\s+|-)code|security code|passcode|\bcode\b)\s*(?:(?:is|:|=|#|-)\s*)?([A-Z0-9]{4,10})\b/i);
  if (labelled) return labelled[1];
  const numeric = text.match(/\b(\d{4,8})\b/);
  return numeric ? numeric[1] : null;
}

function customerOtpDelivery(serviceData = {}, fallbackStatus = "") {
  const payload = serviceData && typeof serviceData === "object" ? serviceData : {};
  const smsSource = payload.sms ?? payload.messages ?? payload.sms_messages ?? payload.message ?? payload.text ?? null;
  const messages = Array.isArray(smsSource) ? smsSource : (smsSource && typeof smsSource === "object" ? [smsSource] : []);
  const latest = messages.length ? messages[messages.length - 1] : null;
  const messageText = typeof smsSource === "string" ? smsSource :
    typeof latest === "string" ? latest :
    latest && typeof latest === "object" ? String(latest.text ?? latest.body ?? latest.message ?? latest.sms ?? "") : "";
  const explicitCode = payload.code ?? payload.otp ?? payload.verificationCode ??
    (latest && typeof latest === "object" ? latest.code ?? latest.otp ?? latest.verificationCode : null);
  const code = extractOtpCode(explicitCode) || extractOtpCode(messageText) || extractOtpCode(typeof smsSource === "string" ? smsSource : "");
  const phoneRaw = payload.phoneNumber ?? payload.phone_number ?? payload.phone ?? payload.number ?? payload.msisdn ??
    (latest && typeof latest === "object" ? latest.phoneNumber ?? latest.phone ?? null : null);
  const phoneNumber = phoneRaw && /^\+?[0-9 ()-]{6,24}$/.test(String(phoneRaw).trim()) ? String(phoneRaw).trim() : null;
  const stateRaw = String(payload.status ?? payload.statusCode ?? fallbackStatus ?? "").toLowerCase();
  const received = Boolean(code) || /code_received|status_ok|completed|success/.test(stateRaw);
  return {
    phoneNumber, code,
    message: messageText && messageText !== code ? messageText.slice(0, 1500) : null,
    received, status: received ? "received" : /cancel|expired|failed/.test(stateRaw) ? "expired" : "waiting"
  };
}
async function enqueuePaidOrder(client, orderId) {
  const result = await client.query(
    "SELECT id, provider, status, metadata FROM vf_orders WHERE id = $1 FOR UPDATE",
    [orderId]
  );
  if (!result.rowCount) return false;
  const order = result.rows[0];
  const metadata = order.metadata || {};
  if (!["fivesim", "herosms", "voidmob", "justanotherpanel", "cloudzy", "proxycheap", "openprovider", "manual"].includes(order.provider) || order.status !== "paid" ||
      metadata.sandboxTest === true || metadata.noFulfilment === true) return false;
  const supplierInput = metadata.checkout?.supplierInput;
  if (!supplierInput || typeof supplierInput !== "object") {
    await client.query(
      "INSERT INTO vf_order_events (order_id, event_type, message, details) " +
      "VALUES ($1, 'fulfilment_blocked', 'The order is missing its verified server-side supplier quote.', '{}'::jsonb)",
      [orderId]
    );
    return false;
  }
  const key = "vf-order-" + String(orderId).replace(/-/g, "");
  await client.query(
    "UPDATE vf_orders SET idempotency_key = COALESCE(idempotency_key, $2) WHERE id = $1",
    [orderId, key]
  );
  const job = await client.query(
    "INSERT INTO vf_fulfilment_jobs (order_id, provider, idempotency_key, supplier_cost_minor, supplier_currency) " +
    "VALUES ($1, $2, $3, $4, $5) ON CONFLICT (order_id) DO NOTHING RETURNING id",
    [orderId, order.provider, key,
      order.provider === "manual" || metadata.checkout.supplierPriceCents == null
        ? null : Number(metadata.checkout.supplierPriceCents),
      String(metadata.checkout.supplierCurrency || "USD").slice(0, 3).toUpperCase()]
  );
  if (job.rowCount) {
    await client.query(
      "INSERT INTO vf_order_events (order_id, event_type, message, details) " +
      "VALUES ($1, 'fulfilment_queued', $2, '{}'::jsonb)",
      [orderId, order.provider === "manual" ? "Payment verified. This order is waiting for VerifyFlow manual fulfilment." : "Payment verified. Supplier fulfilment has been queued."]
    );
  }
  return true;
}


async function provisionCloudzyRdp(orderId, supplierInput, idempotencyKey) {
  const hostname = "vf-" + String(orderId).replace(/-/g, "").slice(0, 12).toLowerCase();
  const created = await cloudzy.createServer({ ...supplierInput, hostname }, idempotencyKey);
  const serverId = cloudzy.extractServerId(created);
  if (!serverId) {
    const error = new Error("Cloudzy did not return a server ID.");
    error.code = "CLOUDZY_OUTCOME_UNKNOWN";
    throw error;
  }
  let detail = await cloudzy.getServer(serverId);
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Poll during initial provisioning; customer order refresh continues checking if still pending.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (["active","running","ready"].includes(cloudzy.extractServerState(detail))) break;
    try {
      const status = await cloudzy.getServerStatus(serverId);
      detail = { ...detail, ...(status && typeof status === "object" ? status : {}) };
      if (!["active","running","ready"].includes(cloudzy.extractServerState(detail))) {
        await pause(1200);
        detail = { ...detail, ...(await cloudzy.getServer(serverId)) };
      }
    } catch (error) {
      if (attempt === 3) console.error("[cloudzy/provision-poll]", error.code || "CLOUDZY_STATUS_PENDING");
    }
  }
  let providerAutoRenew = cloudzy.extractAutoRenew(detail);
  if (providerAutoRenew !== false) {
    await cloudzy.updateServer(serverId, { autoRenew: false });
    detail = await cloudzy.getServer(serverId);
    providerAutoRenew = cloudzy.extractAutoRenew(detail);
  }
  if (providerAutoRenew !== false) {
    const error = new Error("Cloudzy auto-renew could not be disabled and verified.");
    error.code = "CLOUDZY_AUTORENEW_UNVERIFIED";
    throw error;
  }
  const nextRenewalAt = cloudzy.extractNextRenewalAt(detail) || cloudzy.extractNextRenewalAt(created) || null;
  const monthlyRenewalEnabled = String(supplierInput.billingCycle || "monthly").toLowerCase() === "monthly";
  const retailPriceCents = monthlyRenewalEnabled ? Number(supplierInput.renewalPriceCents) : null;
  if (monthlyRenewalEnabled && (!Number.isSafeInteger(retailPriceCents) || retailPriceCents <= 0)) {
    const error = new Error("The monthly RDP retail renewal price is missing.");
    error.code = "CLOUDZY_RETAIL_PRICE_MISSING";
    throw error;
  }
  const state = cloudzy.extractServerState(detail) || cloudzy.extractServerState(created) || "provisioning";
  const ipAddress = cloudzy.extractIpAddress(detail) || cloudzy.extractIpAddress(created);
  const isLinux = String(supplierInput.osTemplateFamily || "").toLowerCase().includes("linux");
  const username = isLinux ? "root" : "Administrator";
  const connectionPort = isLinux ? 22 : 3389;
  let password = cloudzy.extractPassword(created) || cloudzy.extractPassword(detail);
  if (!password && ["active", "running", "ready"].includes(state)) {
    try { password = cloudzy.extractPassword(await cloudzy.resetServerPassword(serverId)); }
    catch (error) { console.error("[cloudzy/rdp-password]", error.code || "CLOUDZY_PASSWORD_PENDING"); }
  }
  let encrypted;
  try {
    encrypted = password ? encryptPassword(password) : null;
    await getPool().query(
      "INSERT INTO vf_cloudzy_servers (order_id, server_id, hostname, region, os_template_id, server_state, ip_address, username, rdp_port, password_ciphertext, password_iv, password_auth_tag, next_renewal_at, monthly_retail_price_cents, auto_renew_enabled, renewal_state, provider_auto_renew) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$13,$14,$8,$9,$10,$11,$12,FALSE,'idle',FALSE) " +
      "ON CONFLICT (order_id) DO UPDATE SET server_id=EXCLUDED.server_id, server_state=EXCLUDED.server_state, username=EXCLUDED.username, rdp_port=EXCLUDED.rdp_port, " +
      "ip_address=COALESCE(EXCLUDED.ip_address,vf_cloudzy_servers.ip_address), " +
      "password_ciphertext=COALESCE(EXCLUDED.password_ciphertext,vf_cloudzy_servers.password_ciphertext), " +
      "password_iv=COALESCE(EXCLUDED.password_iv,vf_cloudzy_servers.password_iv), " +
      "password_auth_tag=COALESCE(EXCLUDED.password_auth_tag,vf_cloudzy_servers.password_auth_tag), " +
      "next_renewal_at=EXCLUDED.next_renewal_at, monthly_retail_price_cents=EXCLUDED.monthly_retail_price_cents, " +
      "provider_auto_renew=FALSE, updated_at=NOW()",
      [orderId, serverId, hostname, supplierInput.region, supplierInput.osTemplateId, state,
        ipAddress || null, encrypted?.ciphertext || null, encrypted?.iv || null, encrypted?.authTag || null,
        nextRenewalAt, retailPriceCents, username, connectionPort]
    );
  } catch (error) {
    error.code = "CLOUDZY_OUTCOME_UNKNOWN";
    throw error;
  }
  const ready = Boolean(encrypted) && ["active", "running", "ready"].includes(state);
  return {
    supplierOrderId: serverId, status: ready ? "active" : state, chargedPriceCents: null,
    supplierData: {
      serverId, hostname, region: supplierInput.region, osTemplateId: supplierInput.osTemplateId,
      billingCycle: supplierInput.billingCycle, state, ipAddress: ipAddress || null,
      osTemplateFamily: supplierInput.osTemplateFamily || "", nextRenewalAt,
      billingCycle: supplierInput.billingCycle || "monthly",
      autoRenew: false, monthlyRenewalEnabled,
      username, rdpPort: connectionPort, connectionType: isLinux ? "SSH" : "RDP", credentialsReady: ready
    }
  };
}
async function refreshCloudzyRdpOrder(orderId, userId) {
  const pool = getPool();
  const found = await pool.query(
    "SELECT o.id,o.status,o.order_number,o.metadata,s.server_id,s.hostname,s.region,s.os_template_id,s.server_state,s.ip_address,s.username,s.rdp_port,s.password_ciphertext,s.password_iv,s.password_auth_tag,s.next_renewal_at,s.monthly_retail_price_cents,s.auto_renew_enabled,s.renewal_charged_for,s.renewal_state " +
    "FROM vf_orders o JOIN vf_cloudzy_servers s ON s.order_id=o.id WHERE o.id=$1 AND o.user_id=$2 AND o.provider='cloudzy' AND o.product_type='rdp_server' LIMIT 1",
    [orderId, userId]
  );
  if (!found.rowCount) {
    const error = new Error("Order not found.");
    error.code = "ORDER_NOT_FOUND";
    throw error;
  }
  const row = found.rows[0];
  let detail = await cloudzy.getServer(row.server_id);
  const savedInput = row.metadata?.checkout?.supplierInput || {};
  const isLinux = String(savedInput.osTemplateFamily || "").toLowerCase().includes("linux");
  const username = isLinux ? "root" : (row.username || "Administrator");
  const connectionPort = isLinux ? 22 : Number(row.rdp_port || 3389);
  const remoteNextRenewalAt = cloudzy.extractNextRenewalAt(detail);
  const remoteAutoRenew = cloudzy.extractAutoRenew(detail);
  const paidForCurrentTerm = row.renewal_charged_for && row.next_renewal_at &&
    Math.abs(new Date(row.renewal_charged_for).getTime() - new Date(row.next_renewal_at).getTime()) < 60000;
  if (remoteNextRenewalAt && row.next_renewal_at &&
      new Date(remoteNextRenewalAt).getTime() > new Date(row.next_renewal_at).getTime() + 60000) {
    if (remoteAutoRenew !== false) {
      await cloudzy.updateServer(row.server_id, { autoRenew: false });
      detail = await cloudzy.getServer(row.server_id);
      if (cloudzy.extractAutoRenew(detail) !== false) {
        const error = new Error("Cloudzy auto-renew could not be disabled after the paid period.");
        error.code = "CLOUDZY_AUTORENEW_UNVERIFIED";
        throw error;
      }
    }
    await pool.query(
      "UPDATE vf_cloudzy_servers SET next_renewal_at=$2,renewal_charged_for=NULL,provider_auto_renew=FALSE," +
      "renewal_state=CASE WHEN auto_renew_enabled THEN 'scheduled' ELSE 'idle' END,renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
      [orderId, remoteNextRenewalAt]
    );
    row.next_renewal_at = remoteNextRenewalAt;
    row.renewal_charged_for = null;
  } else if (remoteAutoRenew === true && !paidForCurrentTerm) {
    await cloudzy.updateServer(row.server_id, { autoRenew: false });
    detail = await cloudzy.getServer(row.server_id);
    if (cloudzy.extractAutoRenew(detail) !== false) {
      const error = new Error("Unexpected Cloudzy auto-renew could not be disabled.");
      error.code = "CLOUDZY_AUTORENEW_UNVERIFIED";
      throw error;
    }
  }
  const status = cloudzy.extractServerState(detail) || row.server_state || "provisioning";
  const ipAddress = cloudzy.extractIpAddress(detail) || row.ip_address || null;
  let encrypted = row.password_ciphertext ? {
    ciphertext: row.password_ciphertext, iv: row.password_iv, authTag: row.password_auth_tag
  } : null;

  if (!encrypted && ["active", "running", "ready"].includes(status)) {
    const claim = await pool.query(
      "UPDATE vf_cloudzy_servers SET password_reset_requested_at=NOW(), updated_at=NOW() " +
      "WHERE order_id=$1 AND password_ciphertext IS NULL AND (password_reset_requested_at IS NULL OR password_reset_requested_at < NOW()-INTERVAL '2 minutes') RETURNING order_id",
      [orderId]
    );
    if (claim.rowCount) {
      try {
        const reset = await cloudzy.resetServerPassword(row.server_id);
        const password = cloudzy.extractPassword(reset);
        if (password) {
          encrypted = encryptPassword(password);
          await pool.query(
            "UPDATE vf_cloudzy_servers SET password_ciphertext=$2,password_iv=$3,password_auth_tag=$4,password_reset_requested_at=NULL,server_state=$5,ip_address=COALESCE($6,ip_address),updated_at=NOW() WHERE order_id=$1",
            [orderId, encrypted.ciphertext, encrypted.iv, encrypted.authTag, status, ipAddress]
          );
        } else {
          await pool.query("UPDATE vf_cloudzy_servers SET password_reset_requested_at=NULL,updated_at=NOW() WHERE order_id=$1", [orderId]);
        }
      } catch (error) {
        await pool.query("UPDATE vf_cloudzy_servers SET password_reset_requested_at=NULL,updated_at=NOW() WHERE order_id=$1", [orderId]).catch(() => {});
        console.error("[cloudzy/rdp-password-refresh]", error.code || "CLOUDZY_PASSWORD_PENDING");
      }
    }
  }
  const credentials = encrypted ? decryptPassword({
    password_ciphertext: encrypted.ciphertext, password_iv: encrypted.iv, password_auth_tag: encrypted.authTag
  }) : null;
  const ready = Boolean(credentials) && ["active", "running", "ready"].includes(status);
  const nextStatus = ready ? "completed" : "submitted";
  await pool.query(
    "UPDATE vf_cloudzy_servers SET server_state=$2,ip_address=COALESCE($3,ip_address),updated_at=NOW() WHERE order_id=$1",
    [orderId, status, ipAddress]
  );
  await pool.query(
    "UPDATE vf_fulfilment_jobs SET status=$2,supplier_status=$3,completed_at=CASE WHEN $2='completed' THEN COALESCE(completed_at,NOW()) ELSE completed_at END,updated_at=NOW() WHERE order_id=$1",
    [orderId, nextStatus, status]
  );
  await pool.query(
    "UPDATE vf_orders SET status=$2,updated_at=NOW() WHERE id=$1 AND status IN ('paid','processing','completed')",
    [orderId, ready ? "completed" : "processing"]
  );
  return {
    orderStatus: ready ? "completed" : "processing", delivery: null,
    customerService: {
      status, server_id: row.server_id, hostname: row.hostname, region: row.region,
      ip_address: ipAddress, username,
      password: credentials, rdp_port: connectionPort, connection_type: isLinux ? "SSH" : "RDP",
      os_template_id: row.os_template_id, next_renewal_at: row.next_renewal_at,
      monthly_price_cents: Number(row.monthly_retail_price_cents || 0),
      auto_renew_enabled: row.auto_renew_enabled === true, renewal_state: row.renewal_state || "idle"
    }
  };
}

async function processFulfilmentForOrder(orderId, options = {}) {
  const pool = getPool();
  const client = await pool.connect();
  let job;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT j.id AS job_id, j.status AS job_status, j.idempotency_key, j.last_error_code AS previous_error_code, " +
      "o.id AS order_id, o.provider, o.product_type, o.status AS order_status, o.metadata, " +
      "p.status AS payment_status, p.provider AS payment_provider, p.verified_at " +
      "FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id = j.order_id " +
      "LEFT JOIN LATERAL (SELECT status, provider, verified_at FROM vf_payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE " +
      "WHERE j.order_id = $1 FOR UPDATE OF j, o",
      [orderId]
    );
    if (!found.rowCount) {
      await client.query("COMMIT");
      return { status: "not_queued" };
    }
    const row = found.rows[0];
    if (row.provider === "bitcall" && !["submitted", "completed", "failed", "skipped", "unknown"].includes(row.job_status)) {
      await client.query(
        "UPDATE vf_fulfilment_jobs SET status='unknown',locked_at=NULL,last_error_code='SUPPLIER_RETIRED',last_error_message='Bitcall was retired. Manual reconciliation is required; do not retry supplier purchase.',updated_at=NOW() WHERE id=$1",
        [row.job_id]
      );
      await client.query("COMMIT");
      return { status: "unknown", supplierRetired: true, manualReviewRequired: true };
    }
    const enabled = fulfilmentEnabledForOrder(row.provider, row.metadata, process.env, row.product_type);
    if (!enabled) {
      await client.query("COMMIT");
      return { status: "pending", disabled: true };
    }
    if (row.payment_status !== "paid" || row.order_status === "failed" || row.order_status === "refunded" ||
        row.metadata?.sandboxTest === true || row.metadata?.noFulfilment === true ||
        (row.provider === "openprovider" &&
          (!row.verified_at || !["squad", "nowpayments", "wallet"].includes(String(row.payment_provider || "").toLowerCase())))) {
      await client.query("COMMIT");
      return { status: "not_eligible" };
    }
    if (["submitted", "completed", "failed", "skipped"].includes(row.job_status) ||
        (row.job_status === "unknown" && options.retryUnknown !== true)) {
      await client.query("COMMIT");
      return { status: row.job_status };
    }
    if (row.job_status === "submitting") {
      if (["fivesim", "herosms", "voidmob", "proxycheap", "justanotherpanel", "openprovider"].includes(row.provider)) {
        await client.query("UPDATE vf_fulfilment_jobs SET status = 'unknown', locked_at = NULL, last_error_code = $2, last_error_message = 'Supplier purchase outcome must be reconciled before retrying.', updated_at = NOW() WHERE id = $1", [row.job_id, row.provider === "proxycheap" ? "PROXYCHEAP_OUTCOME_UNKNOWN" : row.provider === "justanotherpanel" ? "SMM_OUTCOME_UNKNOWN" : row.provider === "openprovider" ? "OPENPROVIDER_OUTCOME_UNKNOWN" : row.provider === "fivesim" ? "FIVESIM_OUTCOME_UNKNOWN" : row.provider === "herosms" ? "HEROSMS_OUTCOME_UNKNOWN" : "VOIDMOB_OUTCOME_UNKNOWN"]);
        await client.query("COMMIT");
        return { status: "unknown", reconciliationRequired: true };
      }
      const lease = await client.query(
        "SELECT locked_at < NOW() - INTERVAL '3 minutes' AS expired " +
        "FROM vf_fulfilment_jobs WHERE id = $1",
        [row.job_id]
      );
      if (!lease.rows[0]?.expired) {
        await client.query("COMMIT");
        return { status: "submitting" };
      }
    }

    const claimed = await client.query(
      "UPDATE vf_fulfilment_jobs SET status = 'submitting', attempts = attempts + 1, " +
      "locked_at = NOW(), last_error_code = NULL, last_error_message = NULL, updated_at = NOW() " +
      "WHERE id = $1 RETURNING idempotency_key, attempts",
      [row.job_id]
    );
    job = { ...row, ...claimed.rows[0] };
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  const supplierInput = job.metadata?.checkout?.supplierInput;
  if (!supplierInput) {
    await markFailure(orderId, "SUPPLIER_SNAPSHOT_MISSING", "The saved supplier product details are missing.", false);
    return { status: "failed" };
  }

  try {
    // Keep the customer's paid order in the queue when supplier funds are low.
    // This check runs before any supplier purchase and before exposing OTP data.
    if (job.provider === "fivesim" && job.product_type === "sms_otp") {
      let profile;
      try { profile = await fivesim.getProfile(); }
      catch (cause) {
        const error = new Error("FiveSIM balance could not be verified. The paid order is held for admin review and retry.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        error.cause = cause;
        throw error;
      }
      const requiredCents = Number(job.metadata?.checkout?.supplierPriceCents);
      if (!Number.isSafeInteger(requiredCents) || requiredCents <= 0) {
        const error = new Error("The saved FiveSIM supplier cost is invalid; balance coverage cannot be verified.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        throw error;
      }
      if (profile.availableBalanceCents < requiredCents) {
        const error = new Error("FiveSIM has insufficient available balance for this activation.");
        error.code = "SUPPLIER_INSUFFICIENT_BALANCE";
        throw error;
      }
    }
    if (job.provider === "herosms" && job.product_type === "sms_otp") {
      let balanceCents;
      try { balanceCents = await herosms.getBalanceCents(); }
      catch (cause) {
        const error = new Error("HeroSMS balance could not be verified. The paid order is held for admin review and retry.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        error.cause = cause;
        throw error;
      }
      const requiredCents = Number(job.metadata?.checkout?.supplierPriceCents);
      if (!Number.isSafeInteger(requiredCents) || requiredCents <= 0) {
        const error = new Error("The saved HeroSMS supplier cost is invalid; balance coverage cannot be verified.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        throw error;
      }
      if (balanceCents < requiredCents) {
        const error = new Error("HeroSMS has insufficient available balance for this activation.");
        error.code = "SUPPLIER_INSUFFICIENT_BALANCE";
        throw error;
      }
    }
    if (job.provider === "justanotherpanel" && job.product_type === "smm_service") {
      let balance;
      try { balance = await getSmmBalance(job.provider); }
      catch (cause) {
        const error = new Error("JAP supplier balance could not be verified. The paid order is held for admin review and retry.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        error.cause = cause;
        throw error;
      }
      // Orders saved the supplier rate in the product snapshot; supplierInput is
      // checked first for orders created after that was corrected.
      const rate = Number(supplierInput.supplierRate ?? job.metadata?.checkout?.productSnapshot?.supplierRate);
      const quantity = Number(supplierInput.quantity);
      const required = rate * quantity / 1000;
      const currency = String(supplierInput.supplierRateCurrency || "").trim().toUpperCase();
      if (!Number.isFinite(required) || required <= 0 || !currency || balance.currency !== currency) {
        const error = new Error("JAP supplier balance and saved order cost could not be matched.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        throw error;
      }
      if (balance.balance + 1e-9 < required) {
        const error = new Error("JAP has insufficient available balance for this order.");
        error.code = "SUPPLIER_INSUFFICIENT_BALANCE";
        throw error;
      }
    }
    if (job.provider === "proxycheap" && job.product_type === "mobile_proxy") {
      let account;
      try { account = await proxycheap.getBalance(); }
      catch (cause) {
        const error = new Error("Proxy-Cheap balance could not be verified. The paid order is held for admin review and retry.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        error.cause = cause;
        throw error;
      }
      const availableBalance = Number(account?.balance ?? account?.availableBalance ?? account?.available_balance);
      const requiredCents = Number(job.metadata?.checkout?.supplierPriceCents);
      const currency = String(account?.currency || "USD").trim().toUpperCase();
      if (!Number.isFinite(availableBalance) || availableBalance < 0 ||
          !Number.isSafeInteger(requiredCents) || requiredCents <= 0 || currency !== "USD") {
        const error = new Error("Proxy-Cheap supplier balance and saved USD order cost could not be matched.");
        error.code = "SUPPLIER_BALANCE_UNVERIFIED";
        throw error;
      }
      if (availableBalance * 100 + 1e-7 < requiredCents) {
        const error = new Error("Proxy-Cheap has insufficient available balance for this order.");
        error.code = "SUPPLIER_INSUFFICIENT_BALANCE";
        throw error;
      }
    }
    const result = job.provider === "openprovider" && job.product_type === "business_email"
      ? await require("./business-email").provisionBusinessEmailOrder(orderId)
      : job.provider === "cloudzy" && job.product_type === "rdp_server"
      ? await provisionCloudzyRdp(orderId, supplierInput, job.idempotency_key)
      : job.provider === "proxycheap" && job.product_type === "mobile_proxy"
      ? await provisionProxyCheapMobile(orderId, supplierInput)
      : job.provider === "fivesim" && job.product_type === "sms_otp"
      ? await (async () => {
          const retailCents = Number(job.metadata?.checkout?.retailPriceCents);
          const activation = await fivesim.createOtpActivation(
            String(supplierInput.country || ""), String(supplierInput.operator || "any"),
            String(supplierInput.product || ""), supplierInput.maxPriceCents,
            { anyCapCents: Number.isSafeInteger(retailCents) && retailCents > 0 ? retailCents : null }
          );
          const activationId = String(activation?.id || activation?.orderId || "");
          if (!/^[0-9]{1,24}$/.test(activationId)) {
            console.error("[fivesim/buy-unclear]", JSON.stringify({ type: typeof activation, keys: activation && typeof activation === "object" ? Object.keys(activation).slice(0, 20) : null,
              text: typeof activation === "string" ? activation.slice(0, 120) : null }));
            const error = new Error("FiveSIM did not return a valid OTP activation reference.");
            error.code = "SUPPLIER_RESPONSE_UNCLEAR";
            throw error;
          }
          return {
            supplierOrderId: activationId,
            status: activation.status || "PENDING",
            chargedPriceCents: activation.price == null ? null : Math.ceil(Number(activation.price) * 100),
            supplierData: activation
          };
        })()
      : job.provider === "herosms" && job.product_type === "sms_otp"
      ? await herosms.createOtpActivation(String(supplierInput.service || ""), Number(supplierInput.countryId), Number(supplierInput.maxPriceCents))
      : job.provider === "voidmob" && job.product_type === "long_term_number"
      ? await (async () => {
          const rental = await voidmob.createRental(supplierInput, job.idempotency_key);
          const rentalId = String(rental?.id || rental?.rental_id || "");
          if (!rentalId) {
            const error = new Error("VoidMob did not return a valid rental reference.");
            error.code = "SUPPLIER_RESPONSE_UNCLEAR";
            throw error;
          }
          return { supplierOrderId: rentalId, status: rental.status || "active",
            chargedPriceCents: Number(rental.charged_price_cents) || null, supplierData: rental };
        })()
      : job.provider === "voidmob" && job.product_type === "dedicated_number"
      ? await (async () => {
          const number = await voidmob.createDedicatedNumber(supplierInput, job.idempotency_key);
          const numberId = String(number?.id || number?.number_id || "");
          if (!numberId) {
            const error = new Error("VoidMob did not return a valid dedicated-number reference.");
            error.code = "SUPPLIER_RESPONSE_UNCLEAR";
            throw error;
          }
          return { supplierOrderId: numberId, status: number.status || "active",
            chargedPriceCents: Number(number.charged_price_cents) || null, supplierData: number };
        })()
      : job.product_type === "smm_service"
      ? await placeSmmOrder(job.provider, supplierInput)
      : (() => { throw Object.assign(new Error("Unsupported supplier for this product."), { code: "UNSUPPORTED_SUPPLIER" }); })();
    if (job.provider === "openprovider" && job.product_type === "business_email") {
      // The Business Email provisioner persists its own mailbox, DNS and order states.
      // "dns_pending" is a successful provisioning handoff, not a failed supplier state.
      const notificationState = result.status === "active" ? "completed" : "processing";
      if (notificationState === "completed") queueOrderEmail(orderId, "completed");
      await notifySupplierOrder(orderId, notificationState);
      return { status: result.status, supplierOrderId: result.supplierOrderId };
    }
    let supplierData = result.supplierData;
    const customerDelivery = ["sms_otp", "long_term_number", "dedicated_number"].includes(job.product_type)
      ? customerOtpDelivery(supplierData, result.status) : null;
    const state = job.product_type === "rdp_server" && result.supplierData?.credentialsReady !== true
      ? "submitted" : mapSupplierState(job.product_type, result.status, customerDelivery);
    const poolClient = await pool.connect();
    let failedRefund = null;
    try {
      await poolClient.query("BEGIN");
      await poolClient.query(
        "UPDATE vf_fulfilment_jobs SET status = $2, supplier_order_id = $3, " +
        "supplier_cost_minor = COALESCE($4, supplier_cost_minor), supplier_status = $5, " +
        "supplier_response = $6::jsonb, locked_at = NULL, completed_at = CASE WHEN $2 = 'completed' THEN NOW() ELSE NULL END, updated_at = NOW() " +
        "WHERE order_id = $1",
        [orderId, state, result.supplierOrderId, result.chargedPriceCents,
          result.status, JSON.stringify(supplierData)]
      );
      await poolClient.query(
        "UPDATE vf_orders SET supplier_order_id = $2, status = $3, " +
        "metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{fulfilment}', $4::jsonb, true), updated_at = NOW() " +
        "WHERE id = $1",
        [orderId, result.supplierOrderId, state === "completed" ? "completed" : state === "failed" ? "failed" : "processing",
          JSON.stringify({ status: state, supplierStatus: result.status, serviceData: supplierData, ...(customerDelivery ? { customerDelivery } : {}), updatedAt: new Date().toISOString() })]
      );
      await poolClient.query(
        "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, $2, $3, $4::jsonb)",
        [orderId, state === "completed" ? "fulfilment_completed" : state === "failed" ? "fulfilment_failed" : "supplier_order_submitted",
          state === "completed" ? "Supplier service is ready." : state === "failed" ? "Supplier could not complete this service. Support review is required." : "Supplier accepted the order and is preparing the service.",
          eventDetails({ supplierOrderId: result.supplierOrderId, supplierStatus: result.status })]
      );
      if (state === "failed") {
        const refund = await refundFailedOrder(poolClient, orderId, "Supplier marked the purchased service as failed or refunded.");
        failedRefund = refund;
        if (refund.applied) {
          await poolClient.query(
            "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'wallet_refund_credited', 'Your failed order amount has been returned to your VerifyFlow wallet.', $2::jsonb)",
            [orderId, JSON.stringify({ amountMinor: refund.amountMinor, currency: "USD" })]
          );
        }
      }
      await poolClient.query("COMMIT");
    } catch (error) {
      await poolClient.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      poolClient.release();
    }
    if (state === "completed") queueOrderEmail(orderId, "completed");
    else if (state === "failed" && failedRefund?.applied) queueOrderEmail(orderId, "refunded", { refundMinor: failedRefund.amountMinor });
    await notifySupplierOrder(orderId, state === "completed" ? "completed" : state === "failed" ? "failed" : "processing");
    return { status: state, supplierOrderId: result.supplierOrderId };
  } catch (error) {
    const openproviderUncertain = job.provider === "openprovider";
    const fivesimUncertain = isFiveSimUncertainError(error);
    const herosmsUncertain = job.provider === "herosms" && error.noPurchase !== true && herosms.isUncertainError(error);
    const voidmobUncertain = job.provider === "voidmob" && (
      ["VOIDMOB_TIMEOUT", "VOIDMOB_NETWORK_ERROR"].includes(error.code) || Number(error.status || 0) >= 500
    );
    const cloudzyUncertain = job.provider === "cloudzy" && (["CLOUDZY_OUTCOME_UNKNOWN", "CLOUDZY_NETWORK_ERROR"].includes(error.code) || Number(error.status || 0) >= 500);
    const proxycheapUncertain = job.provider === "proxycheap" && (["PROXYCHEAP_TIMEOUT", "PROXYCHEAP_NETWORK_ERROR", "PROXYCHEAP_OUTCOME_UNKNOWN"].includes(error.code) || Number(error.status || 0) >= 500);
    const uncertain = openproviderUncertain || fivesimUncertain || herosmsUncertain || voidmobUncertain || cloudzyUncertain || proxycheapUncertain || ["SUPPLIER_OUTCOME_UNKNOWN", "SUPPLIER_RESPONSE_UNCLEAR",
      "IDEMPOTENCY_REPLAY_IN_FLIGHT", "IDEMPOTENCY_CONFLICT"].includes(error.code);
    const errorText = [error.code, error.message, error.providerCode, error.providerMessage,
      error.response?.message, error.response?.data?.message, error.data?.message].filter(Boolean).join(" ");
    // Always record why a supplier purchase did not go through (no credentials or personal data).
    console.error("[fulfilment/" + job.provider + "]", JSON.stringify({
      order: String(orderId).slice(0, 36), code: error.code || null, status: error.status || null, noPurchase: error.noPurchase === true,
      message: String(error.message || "").replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 200)
    }));
    const fundingRequired = !uncertain && (["SUPPLIER_INSUFFICIENT_BALANCE", "SUPPLIER_BALANCE_UNVERIFIED"].includes(String(error.code || "")) ||
      /insufficient[ _-](?:balance|funds|credit)|not[ _-]enough[ _-](?:balance|funds|credit)|low[ _-]balance|balance[ _-]too[ _-]low|deposit[ _-]required|add[ _-]funds|no[ _-]balance|no[ _-]funds|low_balance|balance_not_enough|credit[ _-]limit/i.test(errorText));
    // FiveSIM numbers are bought instantly, so a customer should never wait on
    // a supplier top-up: no purchase was attempted, so cancel the order, refund
    // the wallet at once, ask them to try again in 5 minutes and alert the admin.
    if (fundingRequired && (job.provider === "fivesim" || job.provider === "herosms")) {
      await cancelUnfundedOrder(orderId, error.code || "SUPPLIER_INSUFFICIENT_BALANCE");
      return { status: "failed", errorCode: error.code || "SUPPLIER_INSUFFICIENT_BALANCE",
        supplierBusy: true, customerMessage: SUPPLIER_BUSY_MESSAGE };
    }
    // 5SIM refused the purchase (no numbers, offer gone, price rose): nothing was bought, so the
    // order is closed and refunded at once with a message the customer can act on.
    if ((job.provider === "fivesim" || job.provider === "herosms") && error.noPurchase === true && !fundingRequired) {
      const customerMessage = error.code === "FIVESIM_PRICE_CHANGED" || error.code === "HEROSMS_PRICE_CHANGED"
        ? "The price of this number went up just now, so it was not bought. Your money is back in your VerifyFlow wallet. Refresh and order again at the new price."
        : "No numbers are available for this service right now, so nothing was bought. Your money is back in your VerifyFlow wallet. Try another country or try again in a few minutes.";
      await markFailure(orderId, error.code, customerMessage, false, false, job?.previous_error_code);
      return { status: "failed", errorCode: error.code, supplierBusy: true, customerMessage };
    }
    await markFailure(orderId, error.code || "SUPPLIER_PURCHASE_FAILED",
      fundingRequired ? "Supplier wallet needs funding. Add the required supplier deposit, then retry this order." :
        uncertain ? "Supplier result is uncertain. Reconciliation is required before another attempt." :
          "Supplier purchase failed. A manual payment review or refund may be required.", uncertain, fundingRequired,
      job?.previous_error_code);
    return { status: fundingRequired ? "pending_funding" : uncertain ? "unknown" : "failed",
      errorCode: error.code || "SUPPLIER_PURCHASE_FAILED", requiresSupplierFunding: fundingRequired };
  }
}

// Paid orders held because a supplier balance was low or could not be checked
// (or whose fulfilment never started) are retried automatically. These jobs
// were never sent to the supplier, so a retry cannot create a duplicate
// purchase. Each selected job is leased by bumping updated_at in the same
// statement, so concurrent runs never pick the same order.
const AUTO_RETRY_PROVIDERS = ["fivesim", "herosms", "voidmob", "justanotherpanel", "proxycheap"];
const AUTO_RETRY_CODES = ["SUPPLIER_INSUFFICIENT_BALANCE", "SUPPLIER_BALANCE_UNVERIFIED"];
async function retryHeldSupplierOrders({ limit = 5, budgetMs = 40000, minAgeMinutes = 5, userId = null } = {}) {
  const startedAt = Date.now();
  const leased = await getPool().query(
    "UPDATE vf_fulfilment_jobs SET updated_at = NOW() WHERE id IN (" +
    "SELECT j.id FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id = j.order_id " +
    "WHERE j.status = 'pending' AND o.status IN ('paid', 'processing') AND j.provider = ANY($1::text[]) " +
    "AND (j.last_error_code IS NULL OR j.last_error_code = ANY($2::text[])) " +
    "AND j.updated_at < NOW() - ($3::int * INTERVAL '1 minute') AND ($5::uuid IS NULL OR o.user_id = $5::uuid) " +
    "ORDER BY j.created_at ASC LIMIT $4 FOR UPDATE OF j SKIP LOCKED" +
    ") RETURNING order_id",
    [AUTO_RETRY_PROVIDERS, AUTO_RETRY_CODES, Math.max(1, Number(minAgeMinutes) || 5),
      Math.min(25, Math.max(1, Number(limit) || 5)), userId || null]
  );
  const summary = { checked: 0, submitted: 0, stillWaiting: 0, failed: 0, errors: 0, skippedForTime: 0 };
  for (const row of leased.rows) {
    if (Date.now() - startedAt > budgetMs) { summary.skippedForTime += 1; continue; }
    summary.checked += 1;
    try {
      const result = await processFulfilmentForOrder(row.order_id);
      if (["submitted", "completed"].includes(result?.status)) summary.submitted += 1;
      else if (result?.status === "failed") summary.failed += 1;
      else summary.stillWaiting += 1;
    } catch (error) {
      summary.errors += 1;
      console.error("[held-order-retry]", error.code || "RETRY_FAILED");
    }
  }
  return summary;
}

const SUPPLIER_BUSY_MESSAGE = "This number is temporarily unavailable while our supplier is being topped up. Your money is back in your VerifyFlow wallet. Please try again in 5 minutes.";

// Cancels a paid order that was never sent to the supplier and refunds the
// wallet exactly once (refundFailedOrder is idempotent per order).
async function cancelUnfundedOrder(orderId, code) {
  const client = await getPool().connect();
  let refundApplied = null;
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE vf_fulfilment_jobs SET status = 'failed', last_error_code = $2, last_error_message = $3, " +
      "locked_at = NULL, updated_at = NOW() WHERE order_id = $1",
      [orderId, String(code).slice(0, 100), "Supplier balance too low; order cancelled and refunded. No supplier purchase was made."]
    );
    const updated = await client.query("UPDATE vf_orders SET status = 'failed', updated_at = NOW() WHERE id = $1 AND status IN ('paid', 'processing') RETURNING id", [orderId]);
    if (updated.rowCount) {
      const refund = await refundFailedOrder(client, orderId, "Supplier temporarily unavailable. Order cancelled before purchase.");
      if (refund.applied) refundApplied = refund;
      await client.query(
        "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'supplier_busy_refunded', $2, $3::jsonb)",
        [orderId, SUPPLIER_BUSY_MESSAGE, JSON.stringify({ code, amountMinor: refund.applied ? refund.amountMinor : 0, currency: "USD" })]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  if (refundApplied) queueOrderEmail(orderId, "refunded", { refundMinor: refundApplied.amountMinor });
  await notifySupplierOrder(orderId, "funding_cancelled", { errorCode: code, balanceUnverified: code === "SUPPLIER_BALANCE_UNVERIFIED" });
  return { refunded: Boolean(refundApplied) };
}

// A 5SIM purchase whose answer was lost (timeout, network error, unreadable reply) is held as
// "unknown". This checks the 5SIM account's own order list: a matching activation bought at that
// moment is attached to the order (the customer gets the number); if 5SIM shows no such purchase,
// nothing was bought and the wallet is refunded. Only decides when the list covers that moment.
const FIVESIM_RECONCILE_CODES = ["SUPPLIER_RESPONSE_UNCLEAR", "FIVESIM_TIMEOUT", "SUPPLIER_OUTCOME_UNKNOWN"];
async function reconcileUnknownFiveSimOrders({ limit = 5, minAgeMinutes = 2 } = {}) {
  const pool = getPool();
  const jobs = await pool.query(
    "SELECT j.order_id, j.last_error_code, j.updated_at, o.user_id, o.metadata FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id = j.order_id " +
    "WHERE j.provider = 'fivesim' AND o.product_type = 'sms_otp' AND j.status = 'unknown' AND j.supplier_order_id IS NULL AND o.supplier_order_id IS NULL " +
    "AND o.status IN ('paid', 'processing') AND (j.last_error_code = ANY($1::text[]) OR j.last_error_code LIKE 'FIVESIM_NETWORK_ERROR%' OR j.last_error_code LIKE 'FIVESIM_HTTP_5%') " +
    "AND j.updated_at < NOW() - ($2::int * INTERVAL '1 minute') AND j.updated_at > NOW() - INTERVAL '3 days' ORDER BY j.updated_at ASC LIMIT $3",
    [FIVESIM_RECONCILE_CODES, Math.max(1, Number(minAgeMinutes) || 2), Math.min(20, Math.max(1, Number(limit) || 5))]
  );
  const summary = { checked: 0, attached: 0, refunded: 0, undecided: 0 };
  if (!jobs.rowCount) return summary;
  const LIST_SIZE = 100;
  const activations = await fivesim.listRecentActivations(LIST_SIZE);
  const ids = activations.map(a => a.id);
  const linked = ids.length ? await pool.query(
    "SELECT supplier_order_id FROM vf_fulfilment_jobs WHERE provider = 'fivesim' AND supplier_order_id = ANY($1::text[])", [ids]
  ) : { rows: [] };
  const taken = new Set(linked.rows.map(r => String(r.supplier_order_id)));
  const oldestListed = activations.reduce((min, a) => Number.isFinite(a.createdAt) ? Math.min(min, a.createdAt) : min, Infinity);
  for (const job of jobs.rows) {
    summary.checked += 1;
    const product = String(job.metadata?.checkout?.supplierInput?.product || "").toLowerCase();
    const failedAt = new Date(job.updated_at).getTime();
    const from = failedAt - 3 * 60 * 1000, to = failedAt + 60 * 1000;
    const match = activations.find(a => !taken.has(a.id) && a.product === product && Number.isFinite(a.createdAt) && a.createdAt >= from && a.createdAt <= to);
    try {
      if (match) {
        taken.add(match.id);
        await pool.query("UPDATE vf_fulfilment_jobs SET status = 'submitted', supplier_order_id = $2, last_error_code = NULL, last_error_message = NULL, updated_at = NOW() WHERE order_id = $1 AND status = 'unknown' AND supplier_order_id IS NULL", [job.order_id, match.id]);
        await pool.query("UPDATE vf_orders SET supplier_order_id = $2, status = 'processing', updated_at = NOW() WHERE id = $1 AND supplier_order_id IS NULL", [job.order_id, match.id]);
        await pool.query("INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'supplier_order_reconciled', 'Your number was confirmed with the supplier.', $2::jsonb)", [job.order_id, eventDetails({ supplierOrderId: match.id })]);
        await refreshOrderFromSupplier(job.order_id, job.user_id).catch(() => null);
        summary.attached += 1;
      } else if (activations.total === 0 || (activations.total != null && activations.length >= activations.total) || oldestListed < from) {
        // 5SIM's full history (or a list reaching back past this purchase attempt) shows no such
        // activation: nothing was bought. An empty list with no total proves nothing, so it waits.
        await markFailure(job.order_id, "FIVESIM_NOT_PURCHASED",
          "No number was bought for this order, so it has been cancelled. Your money is back in your VerifyFlow wallet. Please order again.", false);
        summary.refunded += 1;
      } else {
        summary.undecided += 1;
      }
    } catch (error) {
      summary.undecided += 1;
      console.error("[fivesim-reconcile]", error.code || "RECONCILE_FAILED");
    }
  }
  console.info("[fivesim-reconcile]", JSON.stringify({ ...summary, listed: activations.length, total: activations.total ?? null }));
  return summary;
}

// Orders that were held under the old rule are cancelled and refunded too.
async function refundHeldFiveSimOrders({ limit = 10 } = {}) {
  const rows = await getPool().query(
    "SELECT j.order_id, j.last_error_code FROM vf_fulfilment_jobs j JOIN vf_orders o ON o.id = j.order_id " +
    "WHERE j.provider = 'fivesim' AND j.status = 'pending' AND j.supplier_order_id IS NULL AND o.supplier_order_id IS NULL " +
    "AND o.status IN ('paid', 'processing') AND j.last_error_code = ANY($1::text[]) ORDER BY j.created_at ASC LIMIT $2",
    [AUTO_RETRY_CODES, Math.min(25, Math.max(1, Number(limit) || 10))]
  );
  let refunded = 0;
  for (const row of rows.rows) {
    try { if ((await cancelUnfundedOrder(row.order_id, row.last_error_code)).refunded) refunded += 1; }
    catch (error) { console.error("[held-fivesim-refund]", error.code || "REFUND_FAILED"); }
  }
  return { checked: rows.rowCount, refunded };
}

async function markFailure(orderId, code, message, uncertain, fundingRequired = false, previousErrorCode) {
  const pool = getPool();
  const client = await pool.connect();
  let shouldNotifyFunding = false;
  let refundApplied = null;
  try {
    await client.query("BEGIN");
    if (fundingRequired) {
      const previous = await client.query("SELECT status,last_error_code FROM vf_fulfilment_jobs WHERE order_id=$1 FOR UPDATE", [orderId]);
      // Each attempt claims the job and clears its error first, so compare with
      // the error saved before this attempt: alert once when an order is held
      // (or the reason changes), not again on every automatic retry.
      const priorCode = previousErrorCode !== undefined ? previousErrorCode
        : previous.rows[0]?.status === "pending" ? previous.rows[0]?.last_error_code : null;
      shouldNotifyFunding = !previous.rowCount || String(priorCode || "") !== String(code).slice(0, 100);
    }
    const nextStatus = fundingRequired ? "pending" : uncertain ? "unknown" : "failed";
    await client.query(
      "UPDATE vf_fulfilment_jobs SET status = $2, last_error_code = $3, last_error_message = $4, " +
      "locked_at = NULL, updated_at = NOW() WHERE order_id = $1",
      [orderId, nextStatus, String(code).slice(0, 100), message]
    );
    if (!uncertain && !fundingRequired) {
      await client.query("UPDATE vf_orders SET status = 'failed', updated_at = NOW() WHERE id = $1 AND status <> 'completed'", [orderId]);
      const refund = await refundFailedOrder(client, orderId, message);
      if (refund.applied) {
        refundApplied = refund;
        await client.query(
          "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'wallet_refund_credited', 'Your failed order amount has been returned to your VerifyFlow wallet.', $2::jsonb)",
          [orderId, JSON.stringify({ amountMinor: refund.amountMinor, currency: "USD" })]
        );
      }
    } else {
      await client.query("UPDATE vf_orders SET status = 'processing', updated_at = NOW() WHERE id = $1 AND status IN ('paid', 'processing')", [orderId]);
    }
    // An automatic retry of an order that is still waiting for supplier funds
    // must not add the same timeline entry or alert again.
    if (!fundingRequired || shouldNotifyFunding) {
      await client.query(
        "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, $2, $3, $4::jsonb)",
        [orderId, fundingRequired ? "supplier_funding_required" : uncertain ? "fulfilment_unknown" : "fulfilment_failed",
          fundingRequired ? "Your payment is confirmed. Your order is awaiting processing." : message, eventDetails({ code })]
      );
    }
    await client.query("COMMIT");
    if (refundApplied) queueOrderEmail(orderId, "refunded", { refundMinor: refundApplied.amountMinor });
    if (fundingRequired) {
      if (shouldNotifyFunding) {
        await notifySupplierOrder(orderId, "funding_required", {
          errorCode: code,
          balanceUnverified: code === "SUPPLIER_BALANCE_UNVERIFIED"
        });
      }
    } else {
      await notifySupplierOrder(orderId, uncertain ? "unknown" : "failed", { errorCode: code });
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function refreshOrderFromSupplier(orderId, userId) {
  const result = await getPool().query(
    "SELECT o.id, o.provider, o.product_type, o.status, COALESCE(o.supplier_order_id, j.supplier_order_id) AS supplier_order_id, o.metadata " +
    "FROM vf_orders o LEFT JOIN vf_fulfilment_jobs j ON j.order_id = o.id WHERE o.id = $1 AND o.user_id = $2 AND o.provider IN ('bitcall', 'fivesim', 'herosms', 'voidmob', 'justanotherpanel', 'cloudzy', 'proxycheap') LIMIT 1",
    [orderId, userId]
  );
  if (!result.rowCount) {
    const error = new Error("Order not found.");
    error.code = "ORDER_NOT_FOUND";
    throw error;
  }
  const order = result.rows[0];
  if (order.provider === "bitcall") {
    return {
      orderStatus: order.status,
      delivery: null,
      supplierRetired: true,
      manualReviewRequired: true,
      message: "This historical order uses a retired supplier. VerifyFlow support must reconcile it manually; no supplier request or automatic retry was made."
    };
  }
  // A failed or refunded order is final: the customer has already been credited,
  // so a later supplier status must never reopen or complete it.
  if (["failed", "refunded"].includes(String(order.status || "").toLowerCase())) {
    return { orderStatus: order.status, delivery: order.metadata?.fulfilment?.customerDelivery || null };
  }
  if (order.provider === "cloudzy" && order.product_type === "rdp_server") return refreshCloudzyRdpOrder(orderId, userId);
  if (!order.supplier_order_id) return { orderStatus: order.status, delivery: null };
  let supplierData = order.provider === "proxycheap" && order.product_type === "mobile_proxy"
    ? await (async () => {
        const [detail, proxies] = await Promise.all([proxycheap.getOrder(order.supplier_order_id), proxycheap.getOrderProxies(order.supplier_order_id)]);
        return proxycheap.summarizeProxies(detail, proxies);
      })()
    : order.provider === "fivesim" && order.product_type === "sms_otp"
      ? await (async () => {
          let detail = await fivesim.getOtpActivation(order.supplier_order_id);
          const sms = Array.isArray(detail?.sms) ? detail.sms : [];
          // Finish only once an SMS is in: 5SIM refuses finish (HTTP 400) while it still waits.
          if (sms.length) {
            try {
              const finished = await fivesim.finishOtpActivation(order.supplier_order_id);
              detail = { ...detail, ...finished, sms: Array.isArray(finished?.sms) && finished.sms.length ? finished.sms : sms };
            } catch (error) {
              console.error("[fivesim/finish]", error.code || "FIVESIM_FINISH_PENDING");
            }
          }
          return detail;
        })()
    : order.provider === "herosms" && order.product_type === "sms_otp"
      ? await (async () => {
          const detail = await herosms.getOtpActivation(order.supplier_order_id);
          // Tell HeroSMS the activation is done once the code is in (best effort; it also closes by itself).
          if (detail.status === "code_received") {
            await herosms.finishOtpActivation(order.supplier_order_id).catch(error => console.error("[herosms/finish]", error.code || "HEROSMS_FINISH_PENDING"));
          }
          return detail;
        })()
    : order.provider === "voidmob" && order.product_type === "long_term_number"
      ? await voidmob.getRental(order.supplier_order_id)
    : order.provider === "voidmob" && order.product_type === "dedicated_number"
      ? await voidmob.getDedicatedNumber(order.supplier_order_id)
    : order.product_type === "smm_service"
    ? await getSmmOrderStatus(order.provider, order.supplier_order_id)
      : (() => { throw Object.assign(new Error("Unsupported supplier for this order."), { code: "UNSUPPORTED_SUPPLIER" }); })();
  if (["sms_otp", "long_term_number", "dedicated_number"].includes(order.product_type)) {
    const previousServiceData = order.metadata?.fulfilment?.serviceData || {};
    supplierData = { ...previousServiceData, ...(supplierData && typeof supplierData === "object" ? supplierData : {}) };
  }
  const supplierStatus = supplierData.status;
  const customerDelivery = ["sms_otp", "long_term_number", "dedicated_number"].includes(order.product_type)
    ? customerOtpDelivery(supplierData, supplierStatus) : null;

  const state = mapSupplierState(order.product_type, supplierStatus, customerDelivery);
  const pool = getPool();
  const client = await pool.connect();
  let previousStatus = null;
  let refreshRefund = null;
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT status FROM vf_orders WHERE id = $1 FOR UPDATE", [orderId]);
    previousStatus = String(locked.rows[0]?.status || "").toLowerCase();
    if (["failed", "refunded"].includes(String(locked.rows[0]?.status || "").toLowerCase())) {
      await client.query("COMMIT");
      return { orderStatus: locked.rows[0].status, delivery: null };
    }
    await client.query(
      "UPDATE vf_fulfilment_jobs SET status = $2, supplier_status = $3, supplier_response = $4::jsonb, " +
      "completed_at = CASE WHEN $2 = 'completed' THEN NOW() ELSE completed_at END, updated_at = NOW() WHERE order_id = $1",
      [orderId, state, supplierStatus || null, JSON.stringify(supplierData)]
    );
    await client.query(
      "UPDATE vf_orders SET status = $2, metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{fulfilment}', $3::jsonb, true), updated_at = NOW() WHERE id = $1",
      [orderId, state === "completed" ? "completed" : state === "failed" ? "failed" : "processing",
        JSON.stringify({ status: state, supplierStatus: supplierStatus || null, serviceData: supplierData, ...(customerDelivery ? { customerDelivery } : {}), updatedAt: new Date().toISOString() })]
    );
    if (state === "failed") {
      const refund = await refundFailedOrder(client, orderId, "Supplier status changed to a failed or refunded state.");
      refreshRefund = refund;
      if (refund.applied) {
        await client.query(
          "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'wallet_refund_credited', 'Your failed order amount has been returned to your VerifyFlow wallet.', $2::jsonb)",
          [orderId, JSON.stringify({ amountMinor: refund.amountMinor, currency: "USD" })]
        );
      }
    }
    await client.query(
      "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'supplier_status_refreshed', 'Supplier service status was refreshed.', $2::jsonb)",
      [orderId, eventDetails({ supplierStatus: supplierStatus || null })]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  if (state === "completed" && previousStatus && previousStatus !== "completed") queueOrderEmail(orderId, "completed");
  else if (state === "failed" && refreshRefund?.applied) queueOrderEmail(orderId, "refunded", { refundMinor: refreshRefund.amountMinor });
  return { orderStatus: state === "completed" ? "completed" : state === "failed" ? "failed" : "processing", delivery: customerDelivery };
}

// The customer gives up on an OTP number that has not received a code: cancel it at 5SIM
// (5SIM returns its cost to the supplier balance) and refund the wallet once.
async function cancelOtpOrderForCustomer(orderId, userId) {
  const found = await getPool().query(
    "SELECT o.id,o.status,o.provider,o.product_type,COALESCE(o.supplier_order_id,j.supplier_order_id) AS supplier_order_id,o.metadata " +
    "FROM vf_orders o LEFT JOIN vf_fulfilment_jobs j ON j.order_id=o.id WHERE o.id=$1 AND o.user_id=$2 LIMIT 1",
    [orderId, userId]
  );
  if (!found.rowCount) throw Object.assign(new Error("Order not found."), { code: "ORDER_NOT_FOUND" });
  const order = found.rows[0];
  if (!["fivesim", "herosms"].includes(order.provider) || order.product_type !== "sms_otp") {
    throw Object.assign(new Error("Only one-time SMS numbers can be cancelled here."), { code: "CANCEL_NOT_SUPPORTED" });
  }
  if (["failed", "refunded"].includes(String(order.status))) return { orderStatus: order.status, alreadyClosed: true };
  if (order.status === "completed" || order.metadata?.fulfilment?.customerDelivery?.code) {
    throw Object.assign(new Error("This number already received a code, so it cannot be cancelled."), { code: "CODE_ALREADY_RECEIVED" });
  }
  if (!order.supplier_order_id) {
    throw Object.assign(new Error("This order is still being set up. Try again in a moment."), { code: "CANCEL_NOT_READY" });
  }
  // Check first: a code may have arrived since the page last refreshed.
  const before = await refreshOrderFromSupplier(orderId, userId);
  if (before.orderStatus !== "processing") return { orderStatus: before.orderStatus, delivery: before.delivery };
  try {
    if (order.provider === "herosms") await herosms.cancelOtpActivation(order.supplier_order_id);
    else await fivesim.cancelOtpActivation(order.supplier_order_id);
  } catch (error) {
    // 5SIM refuses while the number is very new or after an SMS arrived; nothing is changed.
    const after = await refreshOrderFromSupplier(orderId, userId).catch(() => null);
    if (after && after.orderStatus !== "processing") return { orderStatus: after.orderStatus, delivery: after.delivery };
    throw Object.assign(new Error("This number can't be cancelled just yet. Please wait a minute and try again."), { code: "CANCEL_REFUSED" });
  }
  const result = await refreshOrderFromSupplier(orderId, userId);
  return { orderStatus: result.orderStatus, delivery: result.delivery, cancelled: result.orderStatus === "failed" };
}

module.exports = { enqueuePaidOrder, cancelOtpOrderForCustomer, reconcileUnknownFiveSimOrders, processFulfilmentForOrder, retryHeldSupplierOrders, refundHeldFiveSimOrders, SUPPLIER_BUSY_MESSAGE, AUTO_RETRY_PROVIDERS, AUTO_RETRY_CODES, refreshOrderFromSupplier, refreshCloudzyRdpOrder, mapSupplierState, fulfilmentEnabledForOrder, customerOtpDelivery, extractOtpCode, isFiveSimUncertainError };
