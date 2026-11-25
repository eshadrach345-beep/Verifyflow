"use strict";
const assert = require("node:assert/strict");
const authPath = require.resolve("../lib/auth");
const originalAuth = require.cache[authPath];
const originalRate = process.env.VERIFYFLOW_USD_NGN_RATE;
process.env.VERIFYFLOW_USD_NGN_RATE = "1480";
const rows = [{
  id: "9e8d0ed1-1d2a-4e31-a211-b5486df4fe0d",
  platform: "TikTok",
  subcategory: "Likes",
  classification_status: "high",
  product_name: "Likes",
  description: "TikTok post likes",
  min_quantity: 50,
  max_quantity: 50000,
  supplier_rate: 0.40,
  supplier_currency: "USD",
  retail_rate_minor_per_1000: 80
}, {
  id: "2d5a2a4d-32c4-4c61-8d84-0d9c6d71f7d3",
  platform: "tiktok",
  subcategory: "Likes",
  classification_status: "high",
  product_name: " likes ",
  description: "TikTok post likes · JAP supplier pool 12",
  min_quantity: 50,
  max_quantity: 50000,
  supplier_rate: 0.50,
  supplier_currency: "USD",
  retail_rate_minor_per_1000: 90
}, {
  id: "a5f4a41d-e4e9-44fc-b6b3-8a9ce18a885d",
  platform: "TikTok",
  subcategory: "Likes",
  classification_status: "high",
  product_name: "Likes",
  description: "TikTok post likes · higher minimum tier",
  min_quantity: 100,
  max_quantity: 100000,
  supplier_rate: 0.65,
  supplier_currency: "USD",
  retail_rate_minor_per_1000: 120
}];
require.cache[authPath] = {
  id: authPath, filename: authPath, loaded: true,
  exports: { getPool: () => ({ query: async () => ({ rows }) }) }
};
const handler = require("../api-handlers/marketing-catalog");
function response() {
  return { statusCode: 0, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } };
}
async function main() {
  const res = response();
  await handler({ method: "GET" }, res);
  const data = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(data.ok, true);
  assert.equal(data.items.length, 2, "duplicate platform/name/quantity offers must collapse to one customer listing");
  assert.equal(data.items[0].platform, "TikTok");
  assert.equal(data.items[0].category, "TikTok");
  assert.equal(data.items[0].subcategory, "Likes");
  assert.equal(data.items[0].classificationStatus, "high");
  assert.equal(data.items[0].name, "Likes");
  assert.equal(data.items[0].min, 50);
  assert.equal(data.items[0].max, 50000);
  assert.equal(data.items[0].pricePer1000Minor, 108, "Duplicate offers must keep the lowest retail price for the same service and quantity tier");
  assert.equal(data.items[1].min, 100, "A distinct quantity tier must remain visible");
  assert.equal(JSON.stringify(data).includes("JustAnotherPanel"), false);
  assert.equal(JSON.stringify(data).includes("supplier pool"), false);
  assert.equal(Object.hasOwn(data.items[0], "provider"), false);
  assert.equal(JSON.stringify(data).includes("supplierRate"), false);
  console.log("Public SMM catalogue tests passed (only saved active products and retail prices are returned).");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  if (originalAuth) require.cache[authPath] = originalAuth; else delete require.cache[authPath];
  if (originalRate === undefined) delete process.env.VERIFYFLOW_USD_NGN_RATE; else process.env.VERIFYFLOW_USD_NGN_RATE = originalRate;
});
