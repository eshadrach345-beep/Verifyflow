"use strict";

const { getPool } = require("./auth");
const { placeSmmOrder, getSmmOrderStatus } = require("./smm-service");
const { refundFailedOrder, postWalletTransaction } = require("./wallet");
const proxycheap = require("./proxycheap");
const { notifySupplierOrder } = require("./telegram");

function eventDetails(values) {
  return JSON.stringify(values || {});
}

async function provisionProxyCheapMobile(orderId, supplierInput) {
  const serviceId = proxycheap.safeId(supplierInput?.serviceId, "service ID");
  const config = proxycheap.buildMobileConfig(supplierInput?.config || {});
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

function fulfilmentEnabledForOrder(provider, metadata = {}, env = process.env, productType = "") {
  // Final supplier-purchase gate: sandbox and unapproved live orders never buy inventory.
  if (metadata?.sandboxTest === true || metadata?.noFulfilment === true) return false;
  // Manual hosting and SSL orders stay in the admin queue; they never trigger supplier auto-buy.
  if (provider === "manual" && productType === "manual_service") return false;
  if (String(env.SQUAD_ENVIRONMENT || "").toUpperCase() !== "LIVE") return false;
  if (env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") return false;
  if (provider === "openprovider") {
    return productType === "business_email" &&
      Boolean(env.OPENPROVIDER_API_URL && env.OPENPROVIDER_USERNAME && env.OPENPROVIDER_PASSWORD &&
        env.OPENPROVIDER_RESELLER_HANDLE && env.OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR &&
        env.DYNADOT_API_KEY && env.DYNADOT_API_SECRET && env.SUPABASE_JWT_SECRET && env.NEXT_PUBLIC_WEBMAIL_URL);
  }
  // Retired providers are permanently blocked for new purchases and supplier API calls.
  if (["bitcall", "fivesim", "voidmob", "cloudzy", "namesilo", "resellerspanel"].includes(provider)) return false;
  if (provider === "proxycheap") return productType === "mobile_proxy" && Boolean(env.PROXYCHEAP_API_KEY && env.PROXYCHEAP_API_SECRET) && env.PROXYCHEAP_FULFILMENT_ENABLED === "true" && env.PROXYCHEAP_AUTOBUY_CONFIRMED === "true";
  if (provider === "justanotherpanel") {
    return env.JUSTANOTHERPANEL_FULFILMENT_ENABLED === "true" &&
      env.JUSTANOTHERPANEL_AUTOBUY_CONFIRMED === "true";
  }
  return false;
}

function mapSupplierState(productType, supplierStatus) {
  const status = String(supplierStatus || "").toLowerCase();
  const failedStatuses = ["cancelled", "canceled", "failed", "refunded", "rejected", "error", "timeout", "banned"];
  if (productType === "hlr_lookup") {
    if (["completed", "partially_completed"].includes(status)) return "completed";
    if (failedStatuses.includes(status) || status === "cancelled") return "failed";
    return "submitted";
  }
  if (productType === "sms_otp") {
    if (status === "code_received" || status === "received" || status === "completed" || status === "success" || status === "finished") return "completed";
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
  const received = Boolean(code) || /code_received|status_ok|received|completed|success/.test(stateRaw);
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
  if (!["justanotherpanel", "proxycheap", "openprovider", "manual"].includes(order.provider) || order.status !== "paid" ||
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
      metadata.checkout.supplierPriceCents == null ? null : Number(metadata.checkout.supplierPriceCents),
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


async function processFulfilmentForOrder(orderId, options = {}) {
  const pool = getPool();
  const client = await pool.connect();
  let job;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT j.id AS job_id, j.status AS job_status, j.idempotency_key, " +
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
    if (["bitcall", "cloudzy", "fivesim", "voidmob", "namesilo", "resellerspanel"].includes(String(row.provider || "").toLowerCase()) &&
        !["submitted", "completed", "failed", "skipped", "unknown"].includes(row.job_status)) {
      await client.query(
        "UPDATE vf_fulfilment_jobs SET status='unknown',locked_at=NULL,last_error_code='SUPPLIER_RETIRED',last_error_message='This supplier is retired. Manual reconciliation is required; do not retry supplier purchase.',updated_at=NOW() WHERE id=$1",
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
      if (["proxycheap", "justanotherpanel", "openprovider"].includes(row.provider)) {
        await client.query("UPDATE vf_fulfilment_jobs SET status = 'unknown', locked_at = NULL, last_error_code = $2, last_error_message = 'Supplier purchase outcome must be reconciled before retrying.', updated_at = NOW() WHERE id = $1", [row.job_id, row.provider === "proxycheap" ? "PROXYCHEAP_OUTCOME_UNKNOWN" : row.provider === "justanotherpanel" ? "SMM_OUTCOME_UNKNOWN" : row.provider === "openprovider" ? "OPENPROVIDER_OUTCOME_UNKNOWN" : "SMM_OUTCOME_UNKNOWN"]);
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
    const result = job.provider === "openprovider" && job.product_type === "business_email"
      ? await require("./business-email").provisionBusinessEmailOrder(orderId)
      : job.provider === "proxycheap" && job.product_type === "mobile_proxy"
        ? await provisionProxyCheapMobile(orderId, supplierInput)
        : job.product_type === "smm_service"
          ? await placeSmmOrder(job.provider, supplierInput)
          : (() => { throw Object.assign(new Error("Unsupported supplier for this product."), { code: "UNSUPPORTED_SUPPLIER" }); })();
    if (job.provider === "openprovider" && job.product_type === "business_email") {
      // The Business Email provisioner persists its own mailbox, DNS and order states.
      // "dns_pending" is a successful provisioning handoff, not a failed supplier state.
      const notificationState = result.status === "active" ? "completed" : "processing";
      await notifySupplierOrder(orderId, notificationState);
      return { status: result.status, supplierOrderId: result.supplierOrderId };
    }
    let supplierData = result.supplierData;
    const customerDelivery = ["sms_otp", "long_term_number", "dedicated_number"].includes(job.product_type)
      ? customerOtpDelivery(supplierData, result.status) : null;
    const state = job.product_type === "rdp_server" && result.supplierData?.credentialsReady !== true
      ? "submitted" : mapSupplierState(job.product_type, result.status);
    const poolClient = await pool.connect();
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
    await notifySupplierOrder(orderId, state === "completed" ? "completed" : "processing");
    return { status: state, supplierOrderId: result.supplierOrderId };
  } catch (error) {
    const openproviderUncertain = job.provider === "openprovider";
    const proxycheapUncertain = job.provider === "proxycheap" && (["PROXYCHEAP_TIMEOUT", "PROXYCHEAP_NETWORK_ERROR", "PROXYCHEAP_OUTCOME_UNKNOWN"].includes(error.code) || Number(error.status || 0) >= 500);
    const uncertain = openproviderUncertain || proxycheapUncertain || ["SUPPLIER_OUTCOME_UNKNOWN", "SUPPLIER_RESPONSE_UNCLEAR",
      "IDEMPOTENCY_REPLAY_IN_FLIGHT", "IDEMPOTENCY_CONFLICT"].includes(error.code);
    const errorText = [error.code, error.message, error.providerCode, error.providerMessage,
      error.response?.message, error.response?.data?.message, error.data?.message].filter(Boolean).join(" ");
    const fundingRequired = /insufficient[ _-](?:balance|funds|credit)|not[ _-]enough[ _-](?:balance|funds|credit)|low[ _-]balance|balance[ _-]too[ _-]low|deposit[ _-]required|add[ _-]funds|no[ _-]balance|no[ _-]funds|low_balance|balance_not_enough|credit[ _-]limit/i.test(errorText);
    await markFailure(orderId, error.code || "SUPPLIER_PURCHASE_FAILED",
      fundingRequired ? "Supplier wallet needs funding. Add the required supplier deposit, then retry this order." :
        uncertain ? "Supplier result is uncertain. Reconciliation is required before another attempt." :
          "Supplier purchase failed. A manual payment review or refund may be required.", uncertain, fundingRequired);
    return { status: fundingRequired ? "pending_funding" : uncertain ? "unknown" : "failed",
      errorCode: error.code || "SUPPLIER_PURCHASE_FAILED", requiresSupplierFunding: fundingRequired };
  }
}

async function markFailure(orderId, code, message, uncertain, fundingRequired = false) {
  const pool = getPool();
  const client = await pool.connect();
  let shouldNotifyFunding = false;
  try {
    await client.query("BEGIN");
    if (fundingRequired) {
      const previous = await client.query("SELECT status,last_error_code FROM vf_fulfilment_jobs WHERE order_id=$1 FOR UPDATE", [orderId]);
      shouldNotifyFunding = !previous.rowCount || previous.rows[0].status !== "pending" || previous.rows[0].last_error_code !== String(code).slice(0, 100);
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
        await client.query(
          "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'wallet_refund_credited', 'Your failed order amount has been returned to your VerifyFlow wallet.', $2::jsonb)",
          [orderId, JSON.stringify({ amountMinor: refund.amountMinor, currency: "USD" })]
        );
      }
    } else {
      await client.query("UPDATE vf_orders SET status = 'processing', updated_at = NOW() WHERE id = $1 AND status IN ('paid', 'processing')", [orderId]);
    }
    await client.query(
      "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, $2, $3, $4::jsonb)",
      [orderId, fundingRequired ? "supplier_funding_required" : uncertain ? "fulfilment_unknown" : "fulfilment_failed",
        fundingRequired ? "Your payment is confirmed. Your order is awaiting processing." : message, eventDetails({ code })]
    );
    await client.query("COMMIT");
    if (shouldNotifyFunding) await notifySupplierOrder(orderId, "funding_required", { errorCode: code });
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
    "FROM vf_orders o LEFT JOIN vf_fulfilment_jobs j ON j.order_id = o.id WHERE o.id = $1 AND o.user_id = $2 AND o.provider IN ('bitcall', 'fivesim', 'voidmob', 'justanotherpanel', 'cloudzy', 'proxycheap') LIMIT 1",
    [orderId, userId]
  );
  if (!result.rowCount) {
    const error = new Error("Order not found.");
    error.code = "ORDER_NOT_FOUND";
    throw error;
  }
  const order = result.rows[0];
  if (["bitcall", "cloudzy", "fivesim", "voidmob", "namesilo", "resellerspanel"].includes(String(order.provider || "").toLowerCase())) {
    return {
      orderStatus: order.status,
      delivery: null,
      supplierRetired: true,
      manualReviewRequired: !["completed", "failed", "refunded", "cancelled"].includes(String(order.status || "").toLowerCase()),
      message: "This historical order belongs to a retired supplier integration. Its record is preserved; VerifyFlow will not contact that supplier or retry the purchase. Contact support for manual review."
    };
  }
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
          if (String(detail?.status || "").toUpperCase() === "RECEIVED" || sms.length) {
            try {
              const finished = await fivesim.finishOtpActivation(order.supplier_order_id);
              detail = { ...detail, ...finished, sms: Array.isArray(finished?.sms) && finished.sms.length ? finished.sms : sms };
            } catch (error) {
              console.error("[fivesim/finish]", error.code || "FIVESIM_FINISH_PENDING");
            }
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

  const state = mapSupplierState(order.product_type, supplierStatus);
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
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
      if (refund.applied) {
        await client.query(
          "INSERT INTO vf_order_events (order_id, event_type, message, details) VALUES ($1, 'wallet_refund_credited', 'Your failed order amount has been returned to your VerifyFlow wallet.', $2::jsonb)",
          [orderId, JSON.stringify({ balanceMinor: refund.balanceMinor, currency: "USD" })]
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
  return { orderStatus: state === "completed" ? "completed" : state === "failed" ? "failed" : "processing", delivery: customerDelivery };
}

module.exports = { enqueuePaidOrder, processFulfilmentForOrder, refreshOrderFromSupplier, mapSupplierState, fulfilmentEnabledForOrder, customerOtpDelivery, extractOtpCode };
