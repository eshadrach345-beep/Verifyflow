"use strict";

const { getPool } = require("../lib/auth");
const { calculateSmmRetailRateMinorPer1000 } = require("../lib/smm-pricing");

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=120");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

function normalizeKey(value) {
  return String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

function customerText(value, maxLength = 600) {
  return String(value || "")
    .replace(/\b(?:justanotherpanel|jap\s+supplier|supplier\s+pool|pool\s*#?\s*\d+)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function uniqueCustomerProducts(rows) {
  const products = new Map();
  for (const row of rows) {
    const pricePer1000Minor = calculateSmmRetailRateMinorPer1000({
      supplierRate: row.supplier_rate,
      supplierCurrency: row.supplier_currency,
      usdNgnRate: process.env.VERIFYFLOW_USD_NGN_RATE
    }) ?? Number(row.retail_rate_minor_per_1000);
    if (!Number.isSafeInteger(pricePer1000Minor) || pricePer1000Minor <= 0) continue;

    const platform = normalizeKey(row.platform) || "other";
    const productName = normalizeKey(row.product_name) || "service";
    const min = Number(row.min_quantity);
    const max = Number(row.max_quantity);
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max < min) continue;
    const key = [platform, productName, min, max].join("|");
    const current = products.get(key);
    if (!current || pricePer1000Minor < current.pricePer1000Minor) {
      products.set(key, {
        id: row.id,
        platform: customerText(row.platform, 60) || "Other",
        category: customerText(row.platform, 60) || "Other",
        subcategory: customerText(row.subcategory, 80) || "Other",
        classificationStatus: row.classification_status || "needs_review",
        name: customerText(row.product_name, 180) || "Social media service",
        description: customerText(row.description, 600),
        min,
        max,
        pricePer1000Minor
      });
    }
  }
  return [...products.values()].sort((a,b) =>
    a.platform.localeCompare(b.platform) ||
    a.name.localeCompare(b.name) ||
    a.min - b.min ||
    a.max - b.max
  );
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const result = await getPool().query(
      "SELECT id, platform, subcategory, classification_status, product_name, description, min_quantity, max_quantity, retail_rate_minor_per_1000, supplier_rate, supplier_currency " +
      "FROM vf_smm_products WHERE is_active = TRUE AND provider = 'justanotherpanel' ORDER BY platform, product_name"
    );
    const items = uniqueCustomerProducts(result.rows);
    return sendJson(res, 200, { ok: true, items, count: items.length, updatedAt: new Date().toISOString() });
  } catch (error) {
    console.error("[marketing-catalog]", error.code || error.message);
    return sendJson(res, 503, { ok: false, message: "Social media products are temporarily unavailable." });
  }
};

module.exports.uniqueCustomerProducts = uniqueCustomerProducts;
