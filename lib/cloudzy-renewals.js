"use strict";

const { getPool } = require("./auth");
const { ensureWalletAccount, postWalletTransaction } = require("./wallet");
const cloudzy = require("./cloudzy");

const RENEWAL_WINDOW_HOURS = 48;
const MINIMUM_OPT_IN_HOURS = 36;

function iso(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function sameInstant(a, b) {
  const left = new Date(a).getTime();
  const right = new Date(b).getTime();
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) < 60000;
}

function renewalReference(orderId, dueAt) {
  return String(orderId) + ":" + new Date(dueAt).toISOString();
}

async function setCustomerAutoRenew(orderId, userId, enabled) {
  const pool = getPool();
  const result = await pool.query(
    "SELECT s.order_id,s.server_id,s.server_state,s.next_renewal_at,s.monthly_retail_price_cents," +
    "s.auto_renew_enabled,s.renewal_charged_for,s.provider_auto_renew,s.renewal_state " +
    "FROM vf_cloudzy_servers s JOIN vf_orders o ON o.id=s.order_id " +
    "WHERE s.order_id=$1 AND o.user_id=$2 AND o.provider='cloudzy' AND o.product_type='rdp_server' LIMIT 1",
    [orderId, userId]
  );
  if (!result.rowCount) {
    const error = new Error("RDP order not found.");
    error.code = "ORDER_NOT_FOUND";
    throw error;
  }
  const row = result.rows[0];
  const dueAt = iso(row.next_renewal_at);
  if (!dueAt || !Number.isSafeInteger(Number(row.monthly_retail_price_cents)) || Number(row.monthly_retail_price_cents) <= 0) {
    const error = new Error("The Cloudzy renewal date or monthly price is not available yet.");
    error.code = "RDP_RENEWAL_NOT_READY";
    throw error;
  }

  if (enabled) {
    const hoursUntilDue = (new Date(dueAt).getTime() - Date.now()) / 3600000;
    if (row.renewal_state === "error" && row.renewal_charged_for && sameInstant(row.renewal_charged_for, dueAt)) {
      const error = new Error("A previous renewal attempt was refunded after Cloudzy rejected it. Please contact support before retrying.");
      error.code = "RDP_RENEWAL_PREVIOUS_ATTEMPT_FAILED";
      throw error;
    }
    if (hoursUntilDue < MINIMUM_OPT_IN_HOURS) {
      const error = new Error("Auto-renew must be enabled at least 36 hours before the renewal date. Please contact support for this renewal.");
      error.code = "RDP_RENEWAL_WINDOW_CLOSED";
      throw error;
    }
    if (!["active", "running", "ready"].includes(String(row.server_state || "").toLowerCase())) {
      const error = new Error("This RDP server is not active and cannot be scheduled for renewal.");
      error.code = "RDP_SERVER_NOT_ACTIVE";
      throw error;
    }
    const remote = await cloudzy.getServer(row.server_id);
    const remoteAuto = cloudzy.extractAutoRenew(remote);
    const alreadyPaidForThisTerm = row.renewal_charged_for && sameInstant(row.renewal_charged_for, dueAt);
    if (remoteAuto !== false && !alreadyPaidForThisTerm) {
      await cloudzy.updateServer(row.server_id, { autoRenew: false });
      const verified = await cloudzy.getServer(row.server_id);
      if (cloudzy.extractAutoRenew(verified) !== false) {
        const error = new Error("Cloudzy automatic renewal could not be safely paused.");
        error.code = "CLOUDZY_AUTORENEW_UNVERIFIED";
        throw error;
      }
    }
    await pool.query(
      "UPDATE vf_cloudzy_servers SET auto_renew_enabled=TRUE,renewal_state=CASE WHEN renewal_charged_for=$2 THEN renewal_state ELSE 'scheduled' END," +
      "renewal_last_error=NULL,provider_auto_renew=CASE WHEN renewal_charged_for=$2 THEN provider_auto_renew ELSE FALSE END,updated_at=NOW() WHERE order_id=$1",
      [orderId, dueAt]
    );
    return { enabled: true, nextRenewalAt: dueAt, monthlyPriceCents: Number(row.monthly_retail_price_cents) };
  }

  const alreadyPaidForThisTerm = row.renewal_charged_for && sameInstant(row.renewal_charged_for, dueAt);
  if (!alreadyPaidForThisTerm) {
    const remote = await cloudzy.getServer(row.server_id);
    if (cloudzy.extractAutoRenew(remote) !== false) {
      await cloudzy.updateServer(row.server_id, { autoRenew: false });
      const verified = await cloudzy.getServer(row.server_id);
      if (cloudzy.extractAutoRenew(verified) !== false) {
        const error = new Error("Cloudzy automatic renewal could not be disabled. Please contact support.");
        error.code = "CLOUDZY_AUTORENEW_UNVERIFIED";
        throw error;
      }
    }
    await pool.query(
      "UPDATE vf_cloudzy_servers SET auto_renew_enabled=FALSE,provider_auto_renew=FALSE,renewal_state='idle',renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
      [orderId]
    );
  } else {
    await pool.query(
      "UPDATE vf_cloudzy_servers SET auto_renew_enabled=FALSE,renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
      [orderId]
    );
  }
  return { enabled: false, nextRenewalAt: dueAt, monthlyPriceCents: Number(row.monthly_retail_price_cents) };
}

async function chargeRenewal(row) {
  const pool = getPool();
  const dueAt = iso(row.next_renewal_at);
  const amount = Number(row.monthly_retail_price_cents);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      "SELECT auto_renew_enabled,next_renewal_at,renewal_charged_for,monthly_retail_price_cents " +
      "FROM vf_cloudzy_servers WHERE order_id=$1 FOR UPDATE",
      [row.order_id]
    );
    if (!locked.rowCount || !locked.rows[0].auto_renew_enabled ||
        !sameInstant(locked.rows[0].next_renewal_at, dueAt) ||
        (locked.rows[0].renewal_charged_for && sameInstant(locked.rows[0].renewal_charged_for, dueAt))) {
      await client.query("COMMIT");
      return { charged: false, alreadyHandled: true };
    }
    const currentAmount = Number(locked.rows[0].monthly_retail_price_cents);
    if (!Number.isSafeInteger(currentAmount) || currentAmount <= 0 || currentAmount !== amount) {
      await client.query(
        "UPDATE vf_cloudzy_servers SET renewal_state='error',renewal_last_error='Invalid renewal price',updated_at=NOW() WHERE order_id=$1",
        [row.order_id]
      );
      await client.query("COMMIT");
      return { charged: false, error: "invalid_price" };
    }
    await ensureWalletAccount(client, row.user_id);
    const wallet = await client.query(
      "SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1 FOR UPDATE",
      [row.user_id]
    );
    const balance = Number(wallet.rows[0]?.balance_minor || 0);
    if (balance < amount) {
      await client.query(
        "UPDATE vf_cloudzy_servers SET renewal_state='insufficient_funds',renewal_last_error='Insufficient VerifyFlow wallet balance',updated_at=NOW() WHERE order_id=$1",
        [row.order_id]
      );
      await client.query("COMMIT");
      return { charged: false, insufficientFunds: true };
    }
    const reference = renewalReference(row.order_id, dueAt);
    const posted = await postWalletTransaction(client, {
      userId: row.user_id,
      amountMinor: -amount,
      type: "subscription_renewal",
      referenceType: "cloudzy_renewal",
      referenceId: reference,
      description: "Monthly Windows RDP renewal",
      metadata: { orderId: row.order_id, serverId: row.server_id, renewalAt: dueAt }
    });
    if (!posted.applied) {
      await client.query("COMMIT");
      return { charged: false, alreadyHandled: true };
    }
    await client.query(
      "UPDATE vf_cloudzy_servers SET renewal_charged_for=$2,renewal_state='charged',renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
      [row.order_id, dueAt]
    );
    await client.query("COMMIT");
    return { charged: true, amountMinor: amount, dueAt };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function refundRenewal(row, dueAt, amount, reason) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await postWalletTransaction(client, {
      userId: row.user_id,
      amountMinor: amount,
      type: "refund",
      referenceType: "cloudzy_renewal_refund",
      referenceId: renewalReference(row.order_id, dueAt),
      description: "Refund for unsuccessful RDP renewal",
      metadata: { orderId: row.order_id, serverId: row.server_id, reason: String(reason || "Cloudzy renewal could not be enabled").slice(0, 180) }
    });
    await client.query(
      "UPDATE vf_cloudzy_servers SET renewal_state='error',auto_renew_enabled=FALSE,provider_auto_renew=FALSE," +
      "renewal_charged_for=NULL,renewal_last_error=$2,updated_at=NOW() WHERE order_id=$1",
      [row.order_id, String(reason || "Cloudzy renewal could not be enabled").slice(0, 240)]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function processCloudzyRenewals(now = new Date()) {
  const pool = getPool();
  const due = await pool.query(
    "SELECT s.order_id,s.server_id,s.server_state,s.next_renewal_at,s.monthly_retail_price_cents," +
    "s.auto_renew_enabled,s.renewal_charged_for,s.provider_auto_renew,s.renewal_state,o.user_id " +
    "FROM vf_cloudzy_servers s JOIN vf_orders o ON o.id=s.order_id " +
    "WHERE s.next_renewal_at IS NOT NULL AND s.next_renewal_at <= $1::timestamptz + INTERVAL '48 hours' " +
    "AND (s.auto_renew_enabled=TRUE OR s.provider_auto_renew=TRUE OR " +
    "(s.renewal_charged_for IS NOT NULL AND s.renewal_state IN ('charged','enabled'))) " +
    "ORDER BY s.next_renewal_at ASC LIMIT 50",
    [now.toISOString()]
  );
  const summary = { examined: due.rowCount, charged: 0, enabled: 0, insufficientFunds: 0, pastDue: 0, errors: 0 };
  for (const row of due.rows) {
    const dueAt = iso(row.next_renewal_at);
    try {
      let remote = await cloudzy.getServer(row.server_id);
      let remoteNext = cloudzy.extractNextRenewalAt(remote);
      let remoteAuto = cloudzy.extractAutoRenew(remote);

      if (remoteNext && new Date(remoteNext).getTime() > new Date(dueAt).getTime() + 60000) {
        if (remoteAuto !== false) {
          await cloudzy.updateServer(row.server_id, { autoRenew: false });
          remote = await cloudzy.getServer(row.server_id);
          if (cloudzy.extractAutoRenew(remote) !== false) throw new Error("Cloudzy auto-renew remains enabled after the billing date advanced.");
        }
        await pool.query(
          "UPDATE vf_cloudzy_servers SET next_renewal_at=$2,renewal_charged_for=NULL,provider_auto_renew=FALSE," +
          "renewal_state=CASE WHEN auto_renew_enabled THEN 'scheduled' ELSE 'idle' END,renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
          [row.order_id, remoteNext]
        );
        continue;
      }

      if (new Date(dueAt).getTime() <= now.getTime()) {
        if (row.renewal_charged_for && sameInstant(row.renewal_charged_for, dueAt) && remoteAuto === true) {
          await pool.query(
            "UPDATE vf_cloudzy_servers SET provider_auto_renew=TRUE,renewal_state='enabled',updated_at=NOW() WHERE order_id=$1",
            [row.order_id]
          );
          continue;
        }
        if (remoteAuto !== false) {
          await cloudzy.updateServer(row.server_id, { autoRenew: false });
        }
        await pool.query(
          "UPDATE vf_cloudzy_servers SET auto_renew_enabled=FALSE,provider_auto_renew=FALSE,renewal_state='past_due'," +
          "renewal_last_error='Renewal date passed without a confirmed Cloudzy renewal',updated_at=NOW() WHERE order_id=$1",
          [row.order_id]
        );
        summary.pastDue++;
        continue;
      }

      if (!row.auto_renew_enabled) {
        if (remoteAuto !== false && !(row.renewal_charged_for && sameInstant(row.renewal_charged_for, dueAt))) {
          await cloudzy.updateServer(row.server_id, { autoRenew: false });
          await pool.query(
            "UPDATE vf_cloudzy_servers SET provider_auto_renew=FALSE,updated_at=NOW() WHERE order_id=$1",
            [row.order_id]
          );
        }
        continue;
      }

      const hoursUntilDue = (new Date(dueAt).getTime() - now.getTime()) / 3600000;
      if (hoursUntilDue > RENEWAL_WINDOW_HOURS) continue;

      let charged;
      if (row.renewal_charged_for && sameInstant(row.renewal_charged_for, dueAt)) {
        charged = { charged: false, alreadyHandled: true };
      } else {
        charged = await chargeRenewal(row);
      }
      if (charged.insufficientFunds) {
        summary.insufficientFunds++;
        continue;
      }
      if (charged.error) {
        summary.errors++;
        continue;
      }
      if (charged.charged) summary.charged++;

      try {
        if (remoteAuto !== true) {
          await cloudzy.updateServer(row.server_id, { autoRenew: true });
          remote = await cloudzy.getServer(row.server_id);
          remoteAuto = cloudzy.extractAutoRenew(remote);
        }
        if (remoteAuto !== true) throw new Error("Cloudzy did not confirm auto-renew activation.");
        await pool.query(
          "UPDATE vf_cloudzy_servers SET provider_auto_renew=TRUE,renewal_state='enabled',renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
          [row.order_id]
        );
        summary.enabled++;
      } catch (error) {
        let confirmed = false;
        try { confirmed = cloudzy.extractAutoRenew(await cloudzy.getServer(row.server_id)) === true; } catch {}
        if (confirmed) {
          await pool.query(
            "UPDATE vf_cloudzy_servers SET provider_auto_renew=TRUE,renewal_state='enabled',renewal_last_error=NULL,updated_at=NOW() WHERE order_id=$1",
            [row.order_id]
          );
          summary.enabled++;
        } else if (Number(error.status || 0) >= 400 && Number(error.status || 0) < 500) {
          await refundRenewal(row, dueAt, Number(row.monthly_retail_price_cents), error.message);
          summary.errors++;
        } else {
          await pool.query(
            "UPDATE vf_cloudzy_servers SET renewal_state='charged',renewal_last_error=$2,updated_at=NOW() WHERE order_id=$1",
            [row.order_id, String(error.message || "Cloudzy renewal activation outcome is uncertain").slice(0, 240)]
          );
          summary.errors++;
        }
      }
    } catch (error) {
      await pool.query(
        "UPDATE vf_cloudzy_servers SET renewal_state='error',renewal_last_error=$2,updated_at=NOW() WHERE order_id=$1",
        [row.order_id, String(error.message || "Cloudzy renewal processing failed").slice(0, 240)]
      ).catch(() => {});
      summary.errors++;
      console.error("[cloudzy/renewal]", row.order_id, error.code || "RENEWAL_PROCESSING_ERROR");
    }
  }
  return summary;
}

module.exports = { setCustomerAutoRenew, processCloudzyRenewals, renewalReference };
