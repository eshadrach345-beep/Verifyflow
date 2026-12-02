"use strict";
// Custom domains: DNS changes touch only web records, are repeat-safe, and the
// middleware leaves every VerifyFlow address alone while serving customer domains.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const d = require("../lib/site-domains");

(async () => {
  // Domain normalising
  assert.equal(d.normalizeDomain("https://www.AdasKitchen.com/menu"), "adaskitchen.com");
  assert.equal(d.normalizeDomain("not a domain"), "");
  assert.equal(d.normalizeDomain("javascript:alert(1)"), "");

  // DNS: parked A + www records replaced, MX/TXT kept, second run changes nothing.
  const records = [
    { record_id: "aaa111", type: "A", host: "adaskitchen.com", value: "198.51.100.7" },
    { record_id: "bbb222", type: "CNAME", host: "www.adaskitchen.com", value: "parking.namesilo.com" },
    { record_id: "ccc333", type: "MX", host: "adaskitchen.com", value: "mail.op-email.eu", distance: 10 },
    { record_id: "ddd444", type: "TXT", host: "adaskitchen.com", value: "v=spf1 include:op-email.eu ~all" },
    { record_id: "eee555", type: "CNAME", host: "autodiscover.adaskitchen.com", value: "mail.op-email.eu" }
  ];
  const client = {
    deleted: [], added: [],
    async listDnsRecords() { return { resource_record: records.filter(r => !this.deleted.includes(r.record_id)).concat(this.added) }; },
    async deleteDnsRecord({ recordId }) { this.deleted.push(recordId); },
    async addDnsRecord(r) { this.added.push({ record_id: "new" + this.added.length + "xx", type: r.type, host: r.host === "@" ? "adaskitchen.com" : r.host + ".adaskitchen.com", value: r.value }); }
  };
  const first = await d.pointDnsToVercel("adaskitchen.com", client);
  assert.deepEqual(client.deleted.sort(), ["aaa111", "bbb222"]);
  assert.deepEqual(client.added.map(r => r.type + " " + r.host + " " + r.value), ["A adaskitchen.com 76.76.21.21", "CNAME www.adaskitchen.com cname.vercel-dns.com"]);
  assert.equal(first.removed, 2);
  const second = await d.pointDnsToVercel("adaskitchen.com", client);
  assert.deepEqual(second, { removed: 0, added: 0 }, "running it again changes nothing");

  // Status: live only when DNS points at Vercel and the site answers.
  const ok = await d.checkStatus("adaskitchen.com", { resolve4: async () => ["76.76.21.21"], fetchImpl: async () => ({ status: 200, headers: new Map() }) });
  assert.equal(ok.live, true);
  const notYet = await d.checkStatus("adaskitchen.com", { resolve4: async () => ["198.51.100.7"], fetchImpl: async () => ({ status: 200, headers: new Map() }) });
  assert.equal(notYet.live, false);
  const vercelNotReady = await d.checkStatus("adaskitchen.com", { resolve4: async () => ["76.76.21.21"], fetchImpl: async () => ({ status: 404, headers: new Map([["x-vercel-error", "DEPLOYMENT_NOT_FOUND"]]) }) });
  assert.equal(vercelNotReady.live, false);

  // Middleware (ES module): load it the way Vercel does, then call it.
  const src = fs.readFileSync(require.path ? "" : __dirname + "/../middleware.js", "utf8")
    .replace("export const config", "const config").replace("export function isPlatformHost", "function isPlatformHost").replace("export default function middleware", "function middleware");
  const mod = new Function("process", src + "\nreturn { config, isPlatformHost, middleware };")({ env: {} });
  const run = (url, host) => mod.middleware(new Request(url, { headers: { host } }));
  for (const host of ["verifyflow.live", "www.verifyflow.live", "verifyflow.us.ci", "www.verifyflow.us.ci", "verifyflow-five.vercel.app", "localhost:3000"]) {
    const r = run("https://" + host + "/", host);
    assert.equal(r.headers.get("x-middleware-next"), "1", host + " passes through");
    assert.equal(r.headers.get("x-middleware-rewrite"), null);
  }
  const custom = run("https://adaskitchen.com/menu", "adaskitchen.com");
  assert.equal(custom.headers.get("x-middleware-rewrite"), "https://adaskitchen.com/site");
  assert.equal(run("https://adaskitchen.com/s/x", "adaskitchen.com").headers.get("x-middleware-next"), "1");
  const matcher = new RegExp("^" + mod.config.matcher[0].replace("/((?!", "/(?:(?!") + "$");
  assert.ok(matcher.test("/") && matcher.test("/menu"), "pages go through the middleware");
  assert.ok(!matcher.test("/api/website-builder") && !matcher.test("/site.js") && !matcher.test("/website-renderer.css"), "API calls and files never do");
  console.log("Custom domain tests passed (web DNS records only, repeat-safe, live check, VerifyFlow hosts untouched, customer domains served).");
})().catch(e => { console.error(e); process.exit(1); });
