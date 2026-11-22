"use strict";

function safeMinor(value) {
  if (value == null || value === "") return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

function calculateOrderEconomics({
  metadata = {},
  supplierCostMinor: actualSupplierCost,
  supplierCurrency: actualSupplierCurrency,
  subtotalMinor,
  orderCurrency
} = {}) {
  const checkout = metadata?.checkout || {};
  const quotedSupplierCost = safeMinor(checkout.supplierPriceCents);
  const actualCost = safeMinor(actualSupplierCost);
  const supplierCostMinor = actualCost ?? quotedSupplierCost;
  const supplierCostSource = actualCost != null ? "actual" :
    quotedSupplierCost != null ? "quoted" : "unavailable";
  const supplierCurrency = String(
    actualSupplierCurrency || checkout.supplierCurrency ||
    checkout.productSnapshot?.currency || "USD"
  ).trim().toUpperCase() || "USD";
  const salePriceMinor = safeMinor(checkout.retailPriceCents) ??
    (String(orderCurrency || "USD").toUpperCase() === "USD" ? safeMinor(subtotalMinor) : null);
  const grossProfitMinor = salePriceMinor != null && supplierCostMinor != null &&
    supplierCurrency === "USD"
    ? salePriceMinor - supplierCostMinor
    : null;

  return { supplierCostMinor, supplierCostSource, supplierCurrency, salePriceMinor, grossProfitMinor };
}

module.exports = { calculateOrderEconomics };
