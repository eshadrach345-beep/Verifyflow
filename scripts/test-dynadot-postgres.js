"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

async function main() {
  const connectionString = process.env.DYNADOT_TEST_DATABASE_URL;
  if (!connectionString) throw new Error("DYNADOT_TEST_DATABASE_URL is required for the isolated Dynadot migration test.");
  const client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    // This test runs only against the disposable PostgreSQL service created by
    // GitHub Actions. Never point this variable at Supabase or production.
    await client.query("DROP TABLE IF EXISTS public.vf_dynadot_webhook_events CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_orders CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_payments CASCADE");
    await client.query(`
      CREATE TABLE public.vf_orders (
        id BIGSERIAL PRIMARY KEY,
        provider TEXT NOT NULL CONSTRAINT vf_orders_provider_check CHECK (
          provider IN ('herosms','voidmob','manual','peakerr','justanotherpanel','bitcall',
            'grizzlysms','fivesim','cloudzy','proxycheap','namesilo','openprovider')
        ),
        product_type TEXT NOT NULL CONSTRAINT vf_orders_product_type_check CHECK (
          product_type IN ('sms_otp','long_term_number','dedicated_number','esim',
            'mobile_proxy','smm_service','hlr_lookup','rdp_server','domain_registration','domain_transfer','domain_renewal','business_email','manual_service')
        )
      )
    `);
    await client.query("CREATE TABLE public.vf_payments (id BIGSERIAL PRIMARY KEY, provider TEXT NOT NULL CONSTRAINT vf_payments_provider_check CHECK (provider IN ('monnify','squad','nowpayments')))");
    const directory = path.join(__dirname, "..", "db", "migrations");
    for (const name of [
      "026_wallet_payment_provider.sql",
      "027_dynadot_webhook_events.sql",
      "028_dynadot_order_reconciliation.sql",
      "029_dynadot_domain_product_types.sql"
    ]) {
      const sql = fs.readFileSync(path.join(directory, name), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(name + " failed: " + error.message);
      }
    }

    await client.query(
      "INSERT INTO public.vf_orders (provider,product_type) VALUES " +
      "('dynadot','domain_registration'),('dynadot','domain_transfer')," +
      "('dynadot','domain_renewal'),('fivesim','sms_otp'),('openprovider','business_email'),('manual','manual_service')"
    );
    const orders = await client.query("SELECT provider,product_type FROM public.vf_orders ORDER BY id");
    assert.equal(orders.rowCount, 6, "Dynadot domain types and existing business email/manual/SMS orders must persist");

    const invalidProvider = await client.query(
      "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint " +
      "WHERE conrelid='public.vf_orders'::regclass AND conname='vf_orders_provider_check'"
    );
    assert.match(invalidProvider.rows[0].definition, /dynadot/);
    const invalidType = await client.query(
      "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint " +
      "WHERE conrelid='public.vf_orders'::regclass AND conname='vf_orders_product_type_check'"
    );
    assert.match(invalidType.rows[0].definition, /domain_registration/);

    await client.query("INSERT INTO public.vf_payments (provider) VALUES ('wallet'), ('squad')");
    const paymentProviders = await client.query("SELECT provider FROM public.vf_payments ORDER BY id");
    assert.equal(paymentProviders.rowCount, 2, "wallet and existing gateway payment providers must remain valid");

    const rls = await client.query(
      "SELECT relrowsecurity FROM pg_class WHERE oid='public.vf_dynadot_webhook_events'::regclass"
    );
    assert.equal(rls.rows[0].relrowsecurity, true, "Webhook event table must have RLS enabled");

    const columns = await client.query(
      "SELECT column_name FROM information_schema.columns " +
      "WHERE table_schema='public' AND table_name='vf_dynadot_webhook_events'"
    );
    const names = new Set(columns.rows.map(row => row.column_name));
    for (const name of ["event_id","event_type","event_timestamp","payload",
      "processing_status","processed_at","processing_attempts","processing_error"]) {
      assert.ok(names.has(name), "webhook event table must contain " + name);
    }
    console.log("Dynadot PostgreSQL migration integration test passed.");
  } finally {
    await client.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
