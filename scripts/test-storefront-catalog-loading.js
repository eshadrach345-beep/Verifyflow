"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const dashboard=fs.readFileSync("dashboard.html","utf8");
const loadStart=dashboard.indexOf("async function load(){",dashboard.indexOf("function writeCatalogueCache"));
const request=dashboard.indexOf("const marketingRequest=requestMarketingCatalogue();",loadStart);
// The catalogue request goes through the shared de-duplicating fetch helper.
const main=dashboard.indexOf('vfCatalogueFetch("/api/catalog?country=',loadStart);
const helper=dashboard.indexOf("async function requestMarketingCatalogue()");
const attach=dashboard.indexOf("loadMarketingCatalogue(marketingRequest);",main);
assert.ok(loadStart>=0&&request>loadStart&&main>request&&helper>loadStart&&attach>main,
 "SMM retrieval must begin before the primary catalogue request and attach independently.");
assert.ok(!dashboard.includes('fetch("/api/cloudzy/catalog"'),
 "The customer catalogue must not call the disabled Cloudzy endpoint.");
const handler=fs.readFileSync("api-handlers/marketing-catalog.js","utf8");
assert.match(handler,/s-maxage=60, stale-while-revalidate=300/);
console.log("Independent SMM storefront loading tests passed.");
