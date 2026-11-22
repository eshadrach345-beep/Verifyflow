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
  orderCurrency,
  eurUsdRate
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
  const rate = Number(eurUsdRate);
  const usableEurRate = typeof eurUsdRate === "string" && /^[0-9]+(?:\\.[0-9]{1,6})?$/.test(eurUsdRate) &&
    Number.isFinite(rate) && rate >= 0.5 && rate <= 3;
  const supplierCostUsdMinor = supplierCurrency === "USD" ? supplierCostMinor :
    supplierCurrency === "EUR" && usableEurRate && supplierCostMinor != null
      ? Math.ceil(supplierCostMinor * rate - 1e-9) : null;
  const grossProfitMinor = salePriceMinor != null && supplierCostUsdMinor != null
    ? salePriceMinor - supplierCostUsdMinor
    : null;

  return { supplierCostMinor, supplierCostSource, supplierCurrency, salePriceMinor, grossProfitMinor };
}

module.exports = { calculateOrderEconomics };
