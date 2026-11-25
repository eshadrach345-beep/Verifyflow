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
    for (const role of ["anon", "authenticated", "service_role", "postgres"]) {
      const exists = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      if (!exists.rowCount) await client.query("CREATE ROLE " + role + " NOLOGIN");
    }
    // This test runs only against the disposable PostgreSQL service created by
    // GitHub Actions. Never point this variable at Supabase or production.
    await client.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
    await client.query("DROP TABLE IF EXISTS public.vf_business_email_mailboxes CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_business_email_subscriptions CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_dynadot_webhook_events CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_fulfilment_jobs CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_orders CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_payments CASCADE");
    await client.query("DROP TABLE IF EXISTS public.vf_users CASCADE");
    await client.query("DROP SEQUENCE IF EXISTS public.vf_orders_id_seq CASCADE");
    await client.query("CREATE TABLE public.vf_users (id UUID PRIMARY KEY DEFAULT gen_random_uuid())");
    await client.query(`
      CREATE TABLE public.vf_orders (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES public.vf_users(id),
        provider TEXT NOT NULL CONSTRAINT vf_orders_provider_check CHECK (
          provider IN ('herosms','voidmob','manual','peakerr','justanotherpanel','bitcall',
            'grizzlysms','fivesim','cloudzy','proxycheap','namesilo','openprovider')
        ),
        product_type TEXT NOT NULL CONSTRAINT vf_orders_product_type_check CHECK (
          product_type IN ('sms_otp','long_term_number','dedicated_number','esim',
            'mobile_proxy','smm_service','hlr_lookup','rdp_server','domain_registration','business_email')
        ),
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE public.vf_fulfilment_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider TEXT NOT NULL CONSTRAINT vf_fulfilment_jobs_provider_check CHECK (
          provider IN ('voidmob','herosms','peakerr','justanotherpanel','bitcall',
            'grizzlysms','fivesim','cloudzy','proxycheap','openprovider')
        ),
        status TEXT NOT NULL DEFAULT 'pending'
      )
    `);
    await client.query("CREATE TABLE public.vf_payments (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), provider TEXT NOT NULL CONSTRAINT vf_payments_provider_check CHECK (provider IN ('monnify','squad','nowpayments')))");
    await client.query("CREATE SEQUENCE public.vf_orders_id_seq");
    const directory = path.join(__dirname, "..", "db", "migrations");
    for (const name of [
      "025_business_email.sql",
      "026_manual_hosting_ssl_checkout.sql",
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

    // Recreate the broad Supabase default grants this migration must remove.
    await client.query("GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role");
    await client.query("GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role");
    await client.query("GRANT CREATE ON SCHEMA public TO anon, authenticated");
    await client.query("GRANT CREATE ON SCHEMA public TO postgres");
    for (const role of ["postgres"]) {
      await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + role + " IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated");
      await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + role + " IN SCHEMA public GRANT ALL ON TABLES TO service_role");
      await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + role + " IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated");
      await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + role + " IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role");
      await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE " + role + " IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated");
    }
    const securitySql = fs.readFileSync(path.join(directory, "030_restrict_public_role_privileges.sql"), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(securitySql);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw new Error("030_restrict_public_role_privileges.sql failed: " + error.message);
    }
    await client.query("SET ROLE postgres");
    await client.query("CREATE TABLE public.vf_default_privilege_probe (id BIGSERIAL PRIMARY KEY, value TEXT)");
    await client.query("RESET ROLE");
    const futureTableAccess = await client.query(
      "SELECT has_table_privilege('anon','public.vf_default_privilege_probe','SELECT') AS anon_select, " +
      "has_table_privilege('authenticated','public.vf_default_privilege_probe','TRUNCATE') AS authenticated_truncate, " +
      "has_table_privilege('service_role','public.vf_default_privilege_probe','SELECT') AS service_role_select"
    );
    assert.equal(futureTableAccess.rows[0].anon_select, false);
    assert.equal(futureTableAccess.rows[0].authenticated_truncate, false);
    assert.equal(futureTableAccess.rows[0].service_role_select, true);
    const futureSequenceAccess = await client.query(
      "SELECT has_sequence_privilege('anon','public.vf_default_privilege_probe_id_seq','USAGE') AS anon_usage, " +
      "has_sequence_privilege('service_role','public.vf_default_privilege_probe_id_seq','USAGE') AS service_usage"
    );
    assert.equal(futureSequenceAccess.rows[0].anon_usage, false);
    assert.equal(futureSequenceAccess.rows[0].service_usage, true);
    const anonTableAccess = await client.query(
      "SELECT has_table_privilege('anon','public.vf_orders','SELECT') AS can_select, " +
      "has_table_privilege('anon','public.vf_orders','TRUNCATE') AS can_truncate, " +
      "has_table_privilege('authenticated','public.vf_orders','INSERT') AS authenticated_can_insert, " +
      "has_table_privilege('service_role','public.vf_orders','SELECT') AS service_role_can_select"
    );
    assert.equal(anonTableAccess.rows[0].can_select, false);
    assert.equal(anonTableAccess.rows[0].can_truncate, false);
    assert.equal(anonTableAccess.rows[0].authenticated_can_insert, false);
    assert.equal(anonTableAccess.rows[0].service_role_can_select, true);
    const anonSequenceAccess = await client.query(
      "SELECT has_sequence_privilege('anon','public.vf_orders_id_seq','USAGE') AS can_use"
    );
    assert.equal(anonSequenceAccess.rows[0].can_use, false);
    const schemaCreate = await client.query(
      "SELECT has_schema_privilege('anon','public','CREATE') AS anon_create, " +
      "has_schema_privilege('authenticated','public','CREATE') AS authenticated_create"
    );
    assert.equal(schemaCreate.rows[0].anon_create, false);
    assert.equal(schemaCreate.rows[0].authenticated_create, false);
    for (const role of ["postgres"]) {
      const defaults = await client.query(
        "SELECT defaclobjtype, COALESCE(defaclacl::text,'') AS acl FROM pg_default_acl " +
        "WHERE defaclrole = $1::regrole AND defaclnamespace = 'public'::regnamespace",
        [role]
      );
      for (const row of defaults.rows) {
        assert.ok(!row.acl.includes("anon=") && !row.acl.includes("authenticated="),
          role + " future " + row.defaclobjtype + " objects must not be granted to public API roles");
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

    const businessEmailRls = await client.query(
      "SELECT relname, relrowsecurity FROM pg_class " +
      "WHERE oid IN ('public.vf_business_email_subscriptions'::regclass, 'public.vf_business_email_mailboxes'::regclass) " +
      "ORDER BY relname"
    );
    assert.equal(businessEmailRls.rowCount, 2);
    assert.ok(businessEmailRls.rows.every(row => row.relrowsecurity),
      "Business Email subscription and mailbox tables must have RLS enabled");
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
