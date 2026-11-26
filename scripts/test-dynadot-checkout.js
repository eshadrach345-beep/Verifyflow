"use strict";

const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { processDynadotEvent } = require("../lib/dynadot-webhooks");

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value) { this.body = String(value || ""); }
  };
}

async function main() {
  const connectionString = process.env.DYNADOT_TEST_DATABASE_URL;
  if (!connectionString) throw new Error("DYNADOT_TEST_DATABASE_URL is required for the isolated checkout test.");
  const pool = new Pool({ connectionString, max: 4 });
  const userId = "00000000-0000-4000-8000-000000000123";
  const originalEnv = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    DYNADOT_COMMERCE_ENABLED: process.env.DYNADOT_COMMERCE_ENABLED,
    VERIFYFLOW_LIVE_ORDERS_ENABLED: process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED
  };

  try {
    await pool.query("DROP TABLE IF EXISTS public.vf_dynadot_webhook_events CASCADE");
    await pool.query("DROP TABLE IF EXISTS public.vf_order_events CASCADE");
    await pool.query("DROP TABLE IF EXISTS public.vf_payments CASCADE");
    await pool.query("DROP TABLE IF EXISTS public.vf_orders CASCADE");
    await pool.query("DROP TABLE IF EXISTS public.vf_wallet_transactions CASCADE");
    await pool.query("DROP TABLE IF EXISTS public.vf_wallet_accounts CASCADE");

    await pool.query(`
      CREATE TABLE public.vf_wallet_accounts (
        user_id UUID PRIMARY KEY,
        currency TEXT NOT NULL DEFAULT 'USD',
        balance_minor BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE public.vf_wallet_transactions (
        id BIGSERIAL PRIMARY KEY,
        user_id UUID NOT NULL,
        amount_minor BIGINT NOT NULL,
        currency TEXT NOT NULL,
        transaction_type TEXT NOT NULL,
        reference_type TEXT NOT NULL,
        reference_id TEXT NOT NULL,
        description TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        UNIQUE(user_id, reference_type, reference_id)
      );
      CREATE TABLE public.vf_orders (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL,
        order_number TEXT NOT NULL,
        provider TEXT NOT NULL,
        product_type TEXT NOT NULL,
        product_name TEXT NOT NULL,
        status TEXT NOT NULL,
        currency TEXT NOT NULL,
        subtotal_minor BIGINT NOT NULL,
        total_minor BIGINT NOT NULL,
        idempotency_key TEXT NOT NULL,
        checkout_key TEXT NOT NULL,
        supplier_order_id TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE public.vf_payments (
        id BIGSERIAL PRIMARY KEY,
        order_id UUID NOT NULL,
        payment_reference TEXT NOT NULL,
        currency TEXT NOT NULL,
        amount_minor BIGINT NOT NULL,
        status TEXT NOT NULL,
        provider TEXT NOT NULL,
        verified_at TIMESTAMPTZ
      );
      CREATE TABLE public.vf_order_events (
        id BIGSERIAL PRIMARY KEY,
        order_id UUID NOT NULL,
        event_type TEXT NOT NULL,
        message TEXT NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE public.vf_dynadot_webhook_events (
        event_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        event_timestamp TIMESTAMPTZ NOT NULL,
        payload JSONB NOT NULL,
        received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processing_status TEXT NOT NULL DEFAULT 'pending',
        processed_at TIMESTAMPTZ,
        processing_attempts INTEGER NOT NULL DEFAULT 0,
        processing_error TEXT
      );
    `);
    await pool.query("INSERT INTO vf_wallet_accounts (user_id,currency,balance_minor) VALUES ($1,'USD',100000)", [userId]);

    const auth = require("../lib/auth");
    auth.getPool = () => pool;
    auth.getSessionUser = async () => ({ id: userId, email: "checkout-test@example.com" });
    auth.sameOrigin = () => true;

    const dynadot = require("../lib/dynadot");
    dynadot.configured = () => true;
    dynadot.searchDomain = async domain => ({
      code: 200,
      data: {
        domain_name: domain,
        available: true,
        premium: "no",
        price_list: [{ registration_price: "10.00" }]
      }
    });
    dynadot.getTldPrices = async options => {
      const requested = Array.isArray(options.tlds) ? options.tlds : String(options.tlds || "").split(",");
      const tld = requested.includes("co.uk") ? "co.uk" :
        requested.find(value => ["com", "net", "org"].includes(value)) || requested[0];
      return {
        code: 200,
        data: {
          tld_price_list: [{
            tld,
            currency: "USD",
            all_years_register_price: ["10.00", "18.00", "25.00", "32.00", "45.00", "54.00", "63.00", "72.00", "81.00", "90.00"],
            all_years_renew_price: ["12.00"],
            transfer_price: "10.00"
          }]
        }
      };
    };
    let ownedDomainExpiry = 1893456000000;
    dynadot.getDomain = async domain => ({
      code: 200,
      data: { domain_name: domain, expiration_date: domain === "owned.com" ? ownedDomainExpiry : 1893456000000, status: "active" }
    });
    const supplierOrders = {
      "700002": {
        order_id: "700002", status: "Pending",
        order_item_list: [{ type: "Domain Transfer", name: "transfer.example.co.uk", status: "Waiting" }]
      },
      "700003": {
        order_id: "700003", status: "Pending",
        order_item_list: [{ type: "Domain Renewal", name: "owned.com", status: "Waiting" }]
      }
    };
    dynadot.getOrder = async orderId => { lastPolledOrderId = String(orderId); return { code: 200, data: supplierOrders[String(orderId)] || {} }; };
    let registrationCalls = 0;
    let transferCalls = 0;
    let lastPolledOrderId = "";
    let renewalCalls = 0;
    dynadot.registerDomain = async domain => {
      registrationCalls += 1;
      if (domain === "reject.example.net") {
        const error = new Error("Invalid registration details.");
        error.code = "DYNADOT_HTTP_400";
        error.status = 400;
        error.definite = true;
        throw error;
      }
      if (domain === "conflict.example.xyz") {
        const error = new Error("An order already exists for this domain.");
        error.code = "DYNADOT_HTTP_409";
        error.status = 409;
        error.definite = false;
        throw error;
      }
      if (domain === "timeout.example.org") {
        const error = new Error("Dynadot request timed out.");
        error.code = "DYNADOT_TIMEOUT";
        throw error;
      }
      if (domain === "example.com") {
        const payload = {
          event: "order_completed",
          event_id: "early-success-event",
          timestamp: Date.now(),
          data: {
            order_id: 700001,
            status: "Completed",
            order_item_list: [{ type: "Domain Registration", name: "example.com", status: "Registered" }]
          }
        };
        await pool.query(
          "INSERT INTO vf_dynadot_webhook_events (event_id,event_type,event_timestamp,payload) VALUES ($1,$2,$3,$4::jsonb)",
          [payload.event_id, payload.event, new Date(payload.timestamp), JSON.stringify(payload)]
        );
        const early = await processDynadotEvent(pool, payload.event_id);
        assert.equal(early.pending, true, "webhook arriving before supplier order ID must be held pending");
        return { code: 202, data: { order_id: 700001 } };
      }
      if (domain === "fail-webhook.example.com") return { code: 202, data: { order_id: 700004 } };
      return { code: 202, data: { order_id: 700005 } };
    };
    dynadot.transferDomain = async (domain, details) => {
      transferCalls += 1;
      assert.equal(details.domain.auth_code, "EPP-TEST-123");
      return { code: 202, data: { order_id: 700002 } };
    };
    dynadot.renewDomain = async (domain, details) => {
      renewalCalls += 1;
      assert.equal(details.duration, 1);
      assert.equal(details.year, 2030);
      return { code: 202, data: { order_id: 700003 } };
    };

    delete process.env.VERCEL_ENV;
    process.env.DYNADOT_COMMERCE_ENABLED = "true";
    process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = "true";

    const commerce = require("../api-handlers/domains/dynadot-commerce");
    const contact = {
      firstName: "Ada",
      lastName: "Okafor",
      address: "12 Marina Road",
      city: "Lagos",
      state: "Lagos",
      postalCode: "100001",
      country: "NG",
      email: "ada@example.com",
      phone: "+234.8012345678"
    };
    async function submit(handler, body) {
      const res = response();
      await handler({ method: "POST", headers: {}, body }, res);
      return { status: res.statusCode, body: JSON.parse(res.body || "{}") };
    }

    const firstKey = "checkout_registration_000000001";
    const first = await submit(commerce.purchase, {
      domain: "example.com", years: 1, checkoutKey: firstKey, contact
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.ok, true);
    assert.equal(first.body.status, "completed");
    assert.equal(registrationCalls, 1);

    const saved = await pool.query(
      "SELECT provider,product_type,status,supplier_order_id,metadata FROM vf_orders WHERE product_name='example.com'"
    );
    assert.equal(saved.rowCount, 1);
    assert.equal(saved.rows[0].provider, "dynadot");
    assert.equal(saved.rows[0].product_type, "domain_registration");
    assert.equal(saved.rows[0].supplier_order_id, "700001");
    assert.equal(saved.rows[0].status, "completed");
    assert.equal(saved.rows[0].metadata.checkout.supplierInput.registrantContact, undefined,
      "registrant contact PII must not be persisted in checkout metadata");

    const afterFirst = await pool.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1", [userId]);
    assert.equal(Number(afterFirst.rows[0].balance_minor), 98800);

    const duplicate = await submit(commerce.purchase, {
      domain: "example.com", years: 1, checkoutKey: "checkout_registration_000000002", contact
    });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.reused, true);
    assert.equal(registrationCalls, 1, "completed domain must not be submitted twice");
    const afterDuplicate = await pool.query("SELECT balance_minor FROM vf_wallet_accounts WHERE user_id=$1", [userId]);
    assert.equal(Number(afterDuplicate.rows[0].balance_minor), 98800);

    // Seed a previously completed Dynadot domain to authorize a renewal.
    await pool.query(
      "INSERT INTO vf_orders (id,user_id,order_number,provider,product_type,product_name,status,currency,subtotal_minor,total_minor,idempotency_key,checkout_key,metadata) " +
      "VALUES ('00000000-0000-4000-8000-000000000777',$1,'VF-OWNED','dynadot','domain_registration','owned.com','completed','USD',1000,1000,'owned-idem','owned-checkout',$2::jsonb)",
      [userId, JSON.stringify({ checkout: { productSnapshot: { domain: "owned.com" } } })]
    );

    const transfer = await submit(commerce.transfer, {
      domain: "transfer.example.co.uk",
      authCode: "EPP-TEST-123",
      checkoutKey: "checkout_transfer_order_0001"
    });
    assert.equal(transfer.status, 202, JSON.stringify(transfer.body));
    assert.equal(transfer.body.status, "processing");
    assert.equal(transferCalls, 1);
    const transferOrder = await pool.query(
      "SELECT id,provider,product_type,supplier_order_id,metadata FROM vf_orders WHERE product_name='transfer.example.co.uk'"
    );
    assert.equal(transferOrder.rows[0].provider, "dynadot");
    assert.equal(transferOrder.rows[0].product_type, "domain_transfer");
    assert.equal(transferOrder.rows[0].supplier_order_id, "700002");
    assert.equal(transferOrder.rows[0].metadata.checkout.supplierInput.authCode, undefined,
      "transfer authorization codes must not be stored in order metadata");

    const refreshHandler = require("../api-handlers/orders/refresh");
    assert.equal(auth.getPool(), pool, "order refresh must use the isolated PostgreSQL pool");
    const transferBeforeRefresh = await pool.query(
      "SELECT id,user_id,supplier_order_id,status FROM vf_orders WHERE id=$1 AND user_id=$2",
      [transferOrder.rows[0].id, userId]
    );
    assert.equal(transferBeforeRefresh.rows[0].supplier_order_id, "700002");
    async function refreshOrder(orderId) {
      const res = response();
      await refreshHandler({ method: "POST", headers: {}, body: { orderId } }, res);
      return { status: res.statusCode, body: JSON.parse(res.body || "{}") };
    }
    const pendingTransfer = await refreshOrder(transferOrder.rows[0].id);
    assert.equal(pendingTransfer.status, 200, JSON.stringify(pendingTransfer.body));
    assert.equal(pendingTransfer.body.order.status, "processing");
    assert.equal(lastPolledOrderId, "700002", JSON.stringify(pendingTransfer.body));
    supplierOrders["700002"] = {
      order_id: "700002", status: "Completed",
      order_item_list: [{ type: "Domain Transfer", name: "transfer.example.co.uk", status: "Transferred" }]
    };
    const completedTransfer = await refreshOrder(transferOrder.rows[0].id);
    assert.equal(completedTransfer.status, 200, JSON.stringify(completedTransfer.body));
    assert.equal(completedTransfer.body.order.status, "completed", JSON.stringify(completedTransfer.body));
    const transferAfterRefresh = await pool.query(
      "SELECT status FROM vf_orders WHERE id=$1", [transferOrder.rows[0].id]
    );
    assert.equal(transferAfterRefresh.rows[0].status, "completed");

    const renewal = await submit(commerce.renew, {
      domain: "owned.com",
      years: 1,
      checkoutKey: "checkout_renewal_order_0001"
    });
    assert.equal(renewal.status, 202);
    assert.equal(renewal.body.status, "processing");
    assert.equal(renewalCalls, 1);
    const renewalOrder = await pool.query(
      "SELECT id,provider,product_type,supplier_order_id FROM vf_orders WHERE product_name='owned.com' AND provider='dynadot' ORDER BY created_at DESC LIMIT 1"
    );
    assert.equal(renewalOrder.rows[0].provider, "dynadot");
    assert.equal(renewalOrder.rows[0].product_type, "domain_renewal");
    assert.equal(renewalOrder.rows[0].supplier_order_id, "700003");
    supplierOrders["700003"] = {
      order_id: "700003", status: "Completed",
      order_item_list: [{ type: "Domain Renewal", name: "owned.com", status: "Renewed by Owner" }]
    };
    ownedDomainExpiry = 1924992000000;
    const completedRenewal = await refreshOrder(renewalOrder.rows[0].id);
    assert.equal(completedRenewal.status, 200);
    assert.equal(completedRenewal.body.order.status, "completed");
    assert.equal(completedRenewal.body.order.expiresAt, "2031-01-01T00:00:00.000Z");
    const savedRenewalExpiry = await pool.query(
      "SELECT metadata#>>'{fulfilment,serviceData,expiresAt}' AS expires_at FROM vf_orders WHERE id=$1",
      [renewalOrder.rows[0].id]
    );
    assert.equal(savedRenewalExpiry.rows[0].expires_at, "2031-01-01T00:00:00.000Z");

    const rejected = await submit(commerce.purchase, {
      domain: "reject.example.net", years: 1, checkoutKey: "checkout_rejected_order_0001", contact
    });
    assert.equal(rejected.status, 502);
    assert.equal(rejected.body.ok, false);
    const failedOrder = await pool.query(
      "SELECT status FROM vf_orders WHERE product_name='reject.example.net'"
    );
    assert.equal(failedOrder.rows[0].status, "failed");
    const rejectedLedger = await pool.query(
      "SELECT transaction_type,amount_minor FROM vf_wallet_transactions " +
      "WHERE reference_type IN ('wallet_order','order_refund') " +
      "AND reference_id=(SELECT id::text FROM vf_orders WHERE product_name='reject.example.net') ORDER BY id"
    );
    assert.equal(rejectedLedger.rowCount, 2);
    assert.deepEqual(rejectedLedger.rows.map(row => row.transaction_type), ["purchase", "refund"]);

    const conflict = await submit(commerce.purchase, {
      domain: "conflict.example.xyz", years: 1, checkoutKey: "checkout_conflict_order_0001", contact
    });
    assert.equal(conflict.status, 202);
    assert.equal(conflict.body.status, "processing");
    const conflictOrder = await pool.query(
      "SELECT status,metadata#>>'{fulfilment,status}' AS fulfilment_status FROM vf_orders WHERE product_name='conflict.example.xyz'"
    );
    assert.equal(conflictOrder.rows[0].status, "processing");
    assert.equal(conflictOrder.rows[0].fulfilment_status, "unknown");
    const conflictRefunds = await pool.query(
      "SELECT COUNT(*)::int AS count FROM vf_wallet_transactions " +
      "WHERE reference_type='order_refund' AND reference_id=(SELECT id::text FROM vf_orders WHERE product_name='conflict.example.xyz')"
    );
    assert.equal(conflictRefunds.rows[0].count, 0, "ambiguous order conflicts must be held for reconciliation, not refunded");

    const uncertain = await submit(commerce.purchase, {
      domain: "timeout.example.org", years: 1, checkoutKey: "checkout_timeout_order_0001", contact
    });
    assert.equal(uncertain.status, 202);
    assert.equal(uncertain.body.status, "processing");
    const uncertainOrder = await pool.query(
      "SELECT status,metadata#>>'{fulfilment,status}' AS fulfilment_status FROM vf_orders WHERE product_name='timeout.example.org'"
    );
    assert.equal(uncertainOrder.rows[0].status, "processing");
    assert.equal(uncertainOrder.rows[0].fulfilment_status, "unknown");
    const timeoutRefunds = await pool.query(
      "SELECT COUNT(*)::int AS count FROM vf_wallet_transactions " +
      "WHERE reference_type='order_refund' AND reference_id=(SELECT id::text FROM vf_orders WHERE product_name='timeout.example.org')"
    );
    assert.equal(timeoutRefunds.rows[0].count, 0, "uncertain supplier outcomes must not be automatically refunded");

    const acceptedForWebhook = await submit(commerce.purchase, {
      domain: "fail-webhook.example.com", years: 1,
      checkoutKey: "checkout_failed_webhook_0001", contact
    });
    assert.equal(acceptedForWebhook.status, 202);
    const failurePayload = {
      event: "order_completed",
      event_id: "failure-webhook-event",
      timestamp: Date.now(),
      data: {
        order_id: 700004,
        status: "Completed",
        order_item_list: [{ type: "Domain Registration", name: "fail-webhook.example.com", status: "Failed" }]
      }
    };
    await pool.query(
      "INSERT INTO vf_dynadot_webhook_events (event_id,event_type,event_timestamp,payload) VALUES ($1,$2,$3,$4::jsonb)",
      [failurePayload.event_id, failurePayload.event, new Date(failurePayload.timestamp), JSON.stringify(failurePayload)]
    );
    const failedWebhookOutcome = await processDynadotEvent(pool, failurePayload.event_id);
    assert.equal(failedWebhookOutcome.outcome, "failed");
    const failedWebhookOrder = await pool.query(
      "SELECT status FROM vf_orders WHERE product_name='fail-webhook.example.com'"
    );
    assert.equal(failedWebhookOrder.rows[0].status, "failed");
    const webhookRefunds = await pool.query(
      "SELECT COUNT(*)::int AS count FROM vf_wallet_transactions " +
      "WHERE reference_type='order_refund' AND reference_id=(SELECT id::text FROM vf_orders WHERE product_name='fail-webhook.example.com')"
    );
    assert.equal(webhookRefunds.rows[0].count, 1);
    const duplicateWebhookOutcome = await processDynadotEvent(pool, failurePayload.event_id);
    assert.equal(duplicateWebhookOutcome.duplicate, true);
    const webhookRefundsAfterDuplicate = await pool.query(
      "SELECT COUNT(*)::int AS count FROM vf_wallet_transactions " +
      "WHERE reference_type='order_refund' AND reference_id=(SELECT id::text FROM vf_orders WHERE product_name='fail-webhook.example.com')"
    );
    assert.equal(webhookRefundsAfterDuplicate.rows[0].count, 1,
      "duplicate webhook delivery must not create a second wallet refund");

    const paymentRows = await pool.query(
      "SELECT provider,status FROM vf_payments ORDER BY id"
    );
    assert.equal(paymentRows.rowCount, 7);
    assert.ok(paymentRows.rows.every(row => row.provider === "wallet" && row.status === "paid"));

    console.log("Dynadot checkout PostgreSQL tests passed (wallet debit, idempotency, definite refund, timeout hold).");
  } finally {
    if (originalEnv.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv.VERCEL_ENV;
    if (originalEnv.DYNADOT_COMMERCE_ENABLED === undefined) delete process.env.DYNADOT_COMMERCE_ENABLED;
    else process.env.DYNADOT_COMMERCE_ENABLED = originalEnv.DYNADOT_COMMERCE_ENABLED;
    if (originalEnv.VERIFYFLOW_LIVE_ORDERS_ENABLED === undefined) delete process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED;
    else process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = originalEnv.VERIFYFLOW_LIVE_ORDERS_ENABLED;
    await pool.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
