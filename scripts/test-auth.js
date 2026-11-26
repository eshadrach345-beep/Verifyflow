const assert = require("node:assert/strict");
const {
  hashPassword, verifyPassword, readCookie, hashToken, sameOrigin, secureDatabaseOptions, getDatabaseUrl
} = require("../lib/auth");

async function main() {
  const password = "VerifyFlow-Test-Password-42";
  const stored = await hashPassword(password);
  assert.notEqual(stored, password);
  assert.equal(await verifyPassword(password, stored), true);
  assert.equal(await verifyPassword("incorrect-password", stored), false);
  assert.equal(await verifyPassword(password, "invalid-hash"), false);

  const token = "a".repeat(64);
  assert.equal(readCookie({ headers: { cookie: "other=x; vf_session=" + token + "; theme=dark" } }, "vf_session"), token);
  assert.equal(readCookie({ headers: { cookie: "vf_session=not-a-token" } }, "vf_session"), null);
  assert.equal(hashToken(token).length, 64);
  assert.equal(hashToken(token), hashToken(token));

  assert.equal(getDatabaseUrl({
    SUPABASE_POSTGRES_URL_NON_POOLING: "postgresql://postgres:pass@db.example.supabase.co:5432/postgres",
    DATABASE_URL: "postgresql://legacy:pass@legacy.example.neon.tech:5432/old"
  }), "postgresql://postgres:pass@db.example.supabase.co:5432/postgres");
  assert.equal(getDatabaseUrl({
    SUPABASE_DATABASE_URL: "postgresql://postgres:pass@primary.example.supabase.co:5432/postgres",
    SUPABASE_POSTGRES_URL_NON_POOLING: "postgresql://postgres:pass@db.example.supabase.co:5432/postgres"
  }), "postgresql://postgres:pass@primary.example.supabase.co:5432/postgres");
  assert.equal(getDatabaseUrl({ DATABASE_URL: "postgresql://app:pass@pooler.example:5432/postgres" }), "postgresql://app:pass@pooler.example:5432/postgres");

  const supabaseConfig = secureDatabaseOptions("postgresql://user:pass@db.example.supabase.co:5432/postgres?sslmode=require&channel_binding=require");
  assert.equal(new URL(supabaseConfig.connectionString).searchParams.has("sslmode"), false);
  assert.match(supabaseConfig.connectionString, /channel_binding=require/);
  assert.match(supabaseConfig.ssl.ca, /BEGIN CERTIFICATE/);
  assert.equal(supabaseConfig.ssl.rejectUnauthorized, true);
  const localConfig = secureDatabaseOptions("postgres://user:pass@localhost:5432/app?sslmode=disable");
  assert.equal(localConfig.connectionString, "postgres://user:pass@localhost:5432/app?sslmode=disable");
  assert.equal(localConfig.ssl, undefined);
  assert.equal(secureDatabaseOptions("postgres://user:pass@127.0.0.1/app").ssl, undefined);

  assert.equal(sameOrigin({
    headers: { origin: "https://verifyflow.us.ci", host: "verifyflow.us.ci" }
  }), true);
  assert.equal(sameOrigin({
    headers: { origin: "https://evil.example", host: "verifyflow.us.ci" }
  }), false);

  console.log("Customer authentication helper tests passed (passwords, cookies, origin checks).");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
