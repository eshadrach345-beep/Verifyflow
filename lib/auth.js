const { Pool } = require("pg");
const {
  randomBytes,
  createHash,
  scrypt: scryptCallback,
  timingSafeEqual
} = require("node:crypto");
const { promisify } = require("node:util");
const { X509Certificate } = require("node:crypto");

const scrypt = promisify(scryptCallback);
const SESSION_COOKIE = "vf_session";
const SESSION_DAYS = 30;
let pool;

// Supabase's published prod-ca-2021 root certificate. This is public CA material,
// not a database credential. Keep certificate verification enabled.
const SUPABASE_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----\n`;
new X509Certificate(SUPABASE_ROOT_CA); // Fail fast if the bundled trust anchor is malformed.

function secureDatabaseOptions(value) {
  const raw = String(value || "").trim();
  if (!raw) throw new Error("Supabase PostgreSQL connection URL is not configured.");
  const url = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Database connection URL must use PostgreSQL.");
  }
  const host = url.hostname.toLowerCase();
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
  if (local) return { connectionString: url.toString() };

  // node-postgres replaces an explicit ssl object when SSL parameters are left
  // in the connection URL. Remove them and pass the CA explicitly instead.
  for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey", "sslpassword", "uselibpqcompat"]) {
    url.searchParams.delete(key);
  }
  // Supabase's pooler in session mode (port 5432) allows only ~15 clients in total, and every
  // serverless instance keeps its own connections, so busy moments failed with EMAXCONNSESSION.
  // Transaction mode (port 6543) shares connections per query and suits serverless functions.
  // VERIFYFLOW_DB_SESSION_MODE=true keeps session mode.
  if (host.endsWith(".pooler.supabase.com") && (url.port === "" || url.port === "5432") &&
      String(process.env.VERIFYFLOW_DB_SESSION_MODE || "").trim().toLowerCase() !== "true") {
    url.port = "6543";
  }
  return {
    connectionString: url.toString(),
    ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true }
  };
}

function getDatabaseUrl(env = process.env) {
  return env.SUPABASE_DATABASE_URL ||
    env.SUPABASE_POSTGRES_URL_NON_POOLING ||
    env.DATABASE_URL ||
    env.SUPABASE_POSTGRES_URL ||
    "";
}

function getPool() {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    const error = new Error("Database unavailable");
    error.code = "DATABASE_NOT_CONFIGURED";
    throw error;
  }
  if (!pool) {
    pool = new Pool({
      ...secureDatabaseOptions(databaseUrl),
      max: 4,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
      application_name: "verifyflow-customer-api"
    });
  }
  return pool;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

function readCookie(req, name) {
  const header = String(req.headers.cookie || "");
  const match = header.match(new RegExp("(?:^|;\\s*)" + name + "=([a-f0-9]{64})(?:;|$)"));
  return match ? match[1] : null;
}

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function cookieOptions(maxAge) {
  const secure = process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
  return SESSION_COOKIE + "=" + (maxAge ? maxAge.token : "") +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (maxAge ? maxAge.seconds : 0) + secure;
}

async function issueSession(db, userId, res) {
  const token = randomBytes(32).toString("hex");
  await db.query(
    "INSERT INTO vf_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '30 days')",
    [userId, hashToken(token)]
  );
  const secure = process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + token +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + (SESSION_DAYS * 86400) + secure);
}

function clearSessionCookie(res) {
  const secure = process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + secure);
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  try {
    return host && new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const chunk of req) {
    raw += chunk.toString();
    if (raw.length > 16384) throw new Error("Request too large");
  }
  if (!raw) return {};
  return JSON.parse(raw);
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, {
    N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024
  });
  return "scrypt$16384$8$1$" + salt.toString("base64") + "$" + derived.toString("base64");
}

async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" ||
      parts[1] !== "16384" || parts[2] !== "8" || parts[3] !== "1") return false;
  try {
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (salt.length !== 16 || expected.length !== 64) return false;
    const actual = await scrypt(password, salt, expected.length, {
      N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function getSessionUser(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const result = await getPool().query(
    `SELECT u.id, u.email, u.full_name, u.created_at
       FROM vf_sessions s
       JOIN vf_users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.expires_at > NOW()
        AND u.status = 'active'
      LIMIT 1`,
    [hashToken(token)]
  );
  if (!result.rowCount) return null;
  return result.rows[0];
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    createdAt: user.created_at
  };
}

module.exports = {
  getPool,
  getDatabaseUrl,
  secureDatabaseOptions,
  sendJson,
  readJson,
  sameOrigin,
  hashPassword,
  verifyPassword,
  issueSession,
  clearSessionCookie,
  readCookie,
  hashToken,
  getSessionUser,
  publicUser
};
