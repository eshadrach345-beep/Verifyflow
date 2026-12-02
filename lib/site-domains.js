"use strict";
// Connects a Website Builder site to a domain the customer bought on VerifyFlow.
// Only domains registered through VerifyFlow (NameSilo, in VerifyFlow's account)
// can be connected, because VerifyFlow controls their DNS:
//   1. DNS: apex A -> Vercel, www CNAME -> Vercel (old web records removed;
//      email records such as MX are never touched).
//   2. Vercel: the domain (and www, redirecting to it) is added to this project
//      with VERCEL_API_TOKEN. Without a token the owner gets a Telegram alert
//      with the exact steps, and the site shows as "being set up".
//   3. middleware.js serves the customer's site for that host.
const dns = require("node:dns").promises;
const namesilo = require("./namesilo");
const { listOwnedDomains } = require("./business-email");

const VERCEL_A = "76.76.21.21";
const VERCEL_CNAME = "cname.vercel-dns.com";
const DEFAULT_PROJECT = "prj_GDYsjMaNEB7eonIL0qE7VeYZE8qp";
const DEFAULT_TEAM = "omni-pulse-ai";
const WEB_TYPES = new Set(["A", "AAAA", "CNAME", "ALIAS", "ANAME"]);

function normalizeDomain(value) {
  const d = String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/\.$/, "");
  return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) ? d : "";
}

// Hosts that belong to VerifyFlow itself, never to a customer site.
function isPlatformHost(host, env = process.env) {
  const h = String(host || "").toLowerCase().split(":")[0];
  if (!h || h === "localhost" || h === "127.0.0.1" || h.endsWith(".vercel.app")) return true;
  const own = ["verifyflow.live", "verifyflow.us.ci", ...String(env.VERIFYFLOW_PLATFORM_HOSTS || "").split(",")].map(x => x.trim().toLowerCase()).filter(Boolean);
  return own.some(o => h === o || h.endsWith("." + o));
}

function recordHost(record, domain) {
  const raw = String(record?.host || "@").trim().replace(/\.$/, "").toLowerCase();
  if (!raw || raw === "@" || raw === domain) return "@";
  return raw.endsWith("." + domain) ? raw.slice(0, -(domain.length + 1)) || "@" : raw;
}
const recordType = r => String(r?.type || r?.rrtype || "").toUpperCase();
const recordValue = r => String(r?.value || r?.rrvalue || "").trim().replace(/\.$/, "").toLowerCase();

async function listOwned(userId) {
  return (await listOwnedDomains(userId)).map(d => d.domain);
}
async function ownedDomain(userId, domain) {
  const owned = await listOwnedDomains(userId);
  return owned.find(d => d.domain === domain) || null;
}

// Points the domain at Vercel. Keeps every non-web record (MX, TXT, ...).
async function pointDnsToVercel(domain, client = namesilo) {
  const listing = await client.listDnsRecords(domain);
  const records = Array.isArray(listing?.resource_record) ? listing.resource_record : listing?.resource_record ? [listing.resource_record] : [];
  let apexOk = false, wwwOk = false, removed = 0;
  for (const r of records) {
    const host = recordHost(r, domain), type = recordType(r), value = recordValue(r);
    if (host !== "@" && host !== "www") continue;
    if (!WEB_TYPES.has(type)) continue;
    if (host === "@" && type === "A" && value === VERCEL_A) { apexOk = true; continue; }
    if (host === "www" && type === "CNAME" && value === VERCEL_CNAME) { wwwOk = true; continue; }
    await client.deleteDnsRecord({ domain, recordId: r.record_id || r.rrid });
    removed += 1;
  }
  if (!apexOk) await client.addDnsRecord({ domain, type: "A", host: "@", value: VERCEL_A, ttl: 3600 });
  if (!wwwOk) await client.addDnsRecord({ domain, type: "CNAME", host: "www", value: VERCEL_CNAME, ttl: 3600 });
  return { removed, added: (apexOk ? 0 : 1) + (wwwOk ? 0 : 1) };
}

function vercelConfigured(env = process.env) { return Boolean(String(env.VERCEL_API_TOKEN || "").trim()); }
async function vercelApi(method, path, body, { env = process.env, fetchImpl = fetch } = {}) {
  const team = env.VERCEL_TEAM_ID || DEFAULT_TEAM;
  const url = "https://api.vercel.com" + path + (path.includes("?") ? "&" : "?") + (team.startsWith("team_") ? "teamId=" : "slug=") + encodeURIComponent(team);
  const response = await fetchImpl(url, {
    method, headers: { Authorization: "Bearer " + String(env.VERCEL_API_TOKEN).trim(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000)
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}
const projectId = (env = process.env) => env.VERIFYFLOW_VERCEL_PROJECT_ID || env.VERCEL_PROJECT_ID || DEFAULT_PROJECT;

async function addToVercel(domain, opts = {}) {
  const pid = projectId(opts.env);
  const apex = await vercelApi("POST", "/v10/projects/" + pid + "/domains", { name: domain }, opts);
  const alreadyHere = apex.status === 409 && /already.*(this|your) project|already assigned to this project|domain_already_in_use_by_project/i.test(JSON.stringify(apex.data));
  if (apex.status >= 400 && !alreadyHere) {
    throw Object.assign(new Error(apex.data?.error?.message || "Vercel could not add this domain."), { code: "VERCEL_DOMAIN_" + apex.status });
  }
  const www = await vercelApi("POST", "/v10/projects/" + pid + "/domains", { name: "www." + domain, redirect: domain, redirectStatusCode: 308 }, opts);
  if (www.status >= 400 && www.status !== 409) console.warn("[site-domains] www add failed", www.status);
  return { verified: apex.data?.verified !== false };
}
async function removeFromVercel(domain, opts = {}) {
  const pid = projectId(opts.env);
  for (const name of ["www." + domain, domain]) {
    const r = await vercelApi("DELETE", "/v9/projects/" + pid + "/domains/" + encodeURIComponent(name), null, opts);
    if (r.status >= 400 && r.status !== 404) console.warn("[site-domains] remove failed", name, r.status);
  }
}

// Live when DNS points at Vercel and the domain actually serves the site over HTTPS.
async function checkStatus(domain, opts = {}) {
  let dnsOk = false;
  try { dnsOk = (await (opts.resolve4 || dns.resolve4)(domain)).includes(VERCEL_A); } catch {}
  let httpOk = false;
  if (dnsOk) {
    try {
      const r = await (opts.fetchImpl || fetch)("https://" + domain + "/robots.txt", { redirect: "manual", signal: AbortSignal.timeout(8000) });
      httpOk = r.status === 200 && !(r.headers && typeof r.headers.get === "function" && r.headers.get("x-vercel-error"));
    } catch {}
  }
  return { dnsOk, httpOk, live: dnsOk && httpOk };
}

module.exports = {
  VERCEL_A, VERCEL_CNAME, normalizeDomain, isPlatformHost, listOwned, ownedDomain, pointDnsToVercel,
  vercelConfigured, addToVercel, removeFromVercel, checkStatus, recordHost
};
