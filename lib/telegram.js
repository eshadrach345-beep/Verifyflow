"use strict";

const { getPool } = require("./auth");
const { readProvider } = require("./smm-catalog");
const proxycheap = require("./proxycheap");
const fivesim = require("./fivesim");

function clean(value, max = 180) {
  return String(value == null || value === "" ? "—" : value)
    .replace(/[\r\n\t\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function usd(minor) {
  const amount = Number(minor);
  return Number.isSafeInteger(amount) ? "$" + (amount / 100).toFixed(2) + " USD" : "Not available";
}

async function sendAdminTelegramDetailed(message) {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(process.env.TELEGRAM_ADMIN_CHAT_ID || "").trim();
  if (!token || !chatId) {
    return {
      ok: false,
      code: "TELEGRAM_NOT_CONFIGURED",
      httpStatus: 503,
      message: "Both Telegram bot and admin chat credentials must be configured."
    };
  }
  let lastFailure = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: String(message).slice(0, 3900), disable_web_page_preview: true }),
        signal: AbortSignal.timeout(6000)
      });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.ok === true) return { ok: true };

      const telegramErrorCode = Number.isSafeInteger(Number(result?.error_code))
        ? Number(result.error_code)
        : null;
      const description = clean(result?.description || "Telegram returned an unsuccessful response.", 180);
      lastFailure = {
        ok: false,
        code: "TELEGRAM_DELIVERY_FAILED",
        httpStatus: 502,
        ...(telegramErrorCode == null ? {} : { telegramErrorCode }),
        message: description
      };
      const transient = response.status === 429 || response.status >= 500;
      if (!transient || attempt === 1) {
        console.error("[telegram/admin-notification] delivery failed", response.status || "invalid_response", telegramErrorCode || "no_telegram_error_code");
        return lastFailure;
      }
      const retrySeconds = Number(result?.parameters?.retry_after || 0);
      const waitMs = retrySeconds > 0 ? Math.min(3000, Math.max(300, retrySeconds * 1000)) : 400;
      await new Promise(resolve => setTimeout(resolve, waitMs));
    } catch (error) {
      lastFailure = {
        ok: false,
        code: "TELEGRAM_NETWORK_ERROR",
        httpStatus: 502,
        message: "Telegram request failed: " + clean(error?.name || "network_error", 80)
      };
      if (attempt === 1) {
        console.error("[telegram/admin-notification] delivery failed", error?.name || "network_error");
        return lastFailure;
      }
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
  return lastFailure || { ok: false, code: "TELEGRAM_DELIVERY_FAILED", httpStatus: 502, message: "Telegram did not confirm delivery." };
}

async function sendAdminTelegram(message) {
  const result = await sendAdminTelegramDetailed(message);
  return result.ok === true;
}

async function notifyWalletDeposit(topup, paymentMethod) {
  const amount = usd(Number(topup?.wallet_amount_minor));
  const name = clean(topup?.full_name);
  const email = clean(topup?.email);
  const reference = clean(topup?.payment_reference, 100);
  return sendAdminTelegram([
    "💰 VERIFYFLOW — WALLET DEPOSIT RECEIVED",
    "",
    "Customer: " + name,
    "Email: " + email,
    "Amount credited: " + amount,
    "Payment method: " + clean(paymentMethod, 80),
    "Reference: " + reference
  ].join("\n"));
}

async function readLiveSupplierBalance(provider) {
  try {
    if (provider === "justanotherpanel") {
      const snapshot = await readProvider("justanotherpanel");
      if (!snapshot.connected || snapshot.balance == null) return "Unavailable — " + clean(snapshot.message || "supplier balance could not be verified");
      return Number(snapshot.balance).toFixed(2) + " " + clean(snapshot.currency || "currency not returned", 30);
    }
    if (provider === "proxycheap") {
      const account = await proxycheap.getBalance();
      const balance = Number(account?.balance ?? account?.availableBalance ?? account?.available_balance);
      if (!Number.isFinite(balance)) return "Unavailable — supplier API returned no numeric balance";
      return balance.toFixed(2) + " " + clean(account?.currency || "USD", 30);
    }
    if (provider === "fivesim") {
      const account = await fivesim.getProfile();
      return "$" + (account.availableBalanceCents / 100).toFixed(2) + " USD available";
    }
    if (provider === "herosms") {
      const cents = await require("./herosms").getBalanceCents();
      return "$" + (cents / 100).toFixed(2) + " USD available";
    }
    if (provider === "cloudzy") {
      return "Not available — a verified Cloudzy account-balance endpoint is not configured";
    }
    return "Not available — supplier balance integration is not configured";
  } catch (error) {
    return "Unavailable — " + clean(error?.code || "supplier API request failed", 100);
  }
}

async function notifySupplierOrder(orderId, event, extra = {}) {
  try {
    const result = await getPool().query(
      "SELECT o.order_number,o.product_name,o.product_type,o.provider,o.metadata,o.supplier_order_id," +
      "u.email,u.full_name,j.supplier_order_id AS job_supplier_order_id,j.supplier_cost_minor,j.supplier_currency " +
      "FROM vf_orders o JOIN vf_users u ON u.id=o.user_id " +
      "LEFT JOIN vf_fulfilment_jobs j ON j.order_id=o.id WHERE o.id=$1 LIMIT 1",
      [orderId]
    );
    if (!result.rowCount) return false;
    const row = result.rows[0];
    const suppliers = {
      fivesim: "FiveSIM",
      herosms: "HeroSMS",
      voidmob: "VoidMob",
      justanotherpanel: "JAP (SMM)",
      proxycheap: "Proxy-Cheap",
      openprovider: "Business Email",
      namesilo: "Domain services",
      manual: "VerifyFlow manual fulfilment"
    };
    const supplier = suppliers[String(row.provider || "").toLowerCase()] || clean(row.provider, 80);
    const costMinor = row.supplier_cost_minor == null
      ? row.metadata?.checkout?.supplierPriceCents
      : row.supplier_cost_minor;
    const currency = clean(row.supplier_currency || row.metadata?.checkout?.supplierCurrency || "USD", 8);
    const supplierBalance = ["funding_required", "funding_cancelled"].includes(event) ? await readLiveSupplierBalance(String(row.provider || "").toLowerCase()) : null;
    const lines = [
      event === "funding_required" ? "⚠️ VERIFYFLOW — SUPPLIER BALANCE / FUNDING REQUIRED" :
        event === "funding_cancelled" ? "🚨 VERIFYFLOW — " + supplier.toUpperCase() + " NEEDS FUNDING (ORDER REFUNDED)" :
        event === "manual_required" ? "🛠 VERIFYFLOW — MANUAL FULFILMENT REQUIRED" :
          event === "failed" ? "❌ VERIFYFLOW — SUPPLIER ORDER FAILED" :
          event === "unknown" ? "⚠️ VERIFYFLOW — SUPPLIER RESULT UNKNOWN" :
            event === "completed" ? "✅ VERIFYFLOW — SUPPLIER SERVICE COMPLETED" :
              "🔄 VERIFYFLOW — SUPPLIER ACCEPTED ORDER",
      "",
      "Order: " + clean(row.order_number, 80),
      "Customer: " + clean(row.full_name),
      "Email: " + clean(row.email),
      "Service: " + clean(row.product_name || row.product_type),
      "Supplier: " + supplier,
      "Supplier cost: " + (costMinor == null ? "Not available" : currency + " " + (Number(costMinor) / 100).toFixed(2)),
      ...(supplierBalance ? ["Live supplier balance at alert time: " + supplierBalance] : []),
      "Supplier order ref: " + clean(row.job_supplier_order_id || row.supplier_order_id)
    ];
    if (event === "manual_required") {
      lines.push(
        "",
        "Customer payment is confirmed. This order is waiting in Admin → Fulfilment for manual provisioning.",
        "Action: confirm the requested specifications, complete the service, and enter the customer delivery details in the admin queue."
      );
    } else if (event === "funding_required") {
      lines.push(
        "",
        "Customer payment is confirmed. The order remains in Processing and has not been delivered.",
        extra.balanceUnverified === true
          ? "Supplier balance could not be verified. No supplier purchase was attempted."
          : "Supplier balance is below the amount needed. No supplier purchase was attempted.",
        extra.balanceUnverified === true
          ? "Action: check " + supplier + " API access and available balance, fund the supplier if needed, then retry this pending order in Admin → Fulfilment."
          : "Action: add funds to " + supplier + ", then retry this pending order in Admin → Fulfilment.",
        "Supplier error: " + clean(extra.errorCode || "INSUFFICIENT_BALANCE", 100)
      );
    } else if (event === "funding_cancelled") {
      lines.push(
        "",
        extra.balanceUnverified === true
          ? "Supplier balance could not be verified, so no purchase was attempted."
          : "Supplier balance is below the amount needed, so no purchase was attempted.",
        "The order was cancelled and the customer's wallet was refunded. They were asked to try again in 5 minutes.",
        "Action: fund " + supplier + " now so their next attempt goes through.",
        "Supplier error: " + clean(extra.errorCode || "INSUFFICIENT_BALANCE", 100)
      );
    } else if (event === "processing") {
      lines.push("", "The supplier has accepted the order. VerifyFlow is waiting for the service to be ready.");
    } else if (event === "failed") {
      lines.push("", "Supplier fulfilment failed. VerifyFlow has recorded the failure and applied its configured refund/review handling.",
        "Supplier error: " + clean(extra.errorCode || "SUPPLIER_PURCHASE_FAILED", 100));
    } else if (event === "unknown") {
      lines.push("", "The supplier's final result could not be confirmed. The order is held for reconciliation; do not retry or place a duplicate purchase.",
        "Supplier error: " + clean(extra.errorCode || "SUPPLIER_OUTCOME_UNKNOWN", 100));
    }
    return sendAdminTelegram(lines.join("\n"));
  } catch (error) {
    console.error("[telegram/supplier-notification]", error?.code || "notification_error");
    return false;
  }
}

function isConfigured() {
  return Boolean(String(process.env.TELEGRAM_BOT_TOKEN || "").trim() && String(process.env.TELEGRAM_ADMIN_CHAT_ID || "").trim());
}

module.exports = { isConfigured, sendAdminTelegram, sendAdminTelegramDetailed, notifyWalletDeposit, notifySupplierOrder };
