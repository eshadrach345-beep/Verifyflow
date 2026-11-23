"use strict";

// Supplier SMM rates are reported per 1,000 units. For low-cost services,
// the owner's requested rule is based on the supplier cost of 2,000 units:
// below USD 1.00 => 250% profit (3.5x cost); otherwise retain 80% profit.
function calculateSmmRetailRateMinorPer1000({ supplierRate, supplierCurrency, usdNgnRate } = {}) {
  const rate = Number(supplierRate);
  const currency = String(supplierCurrency || "").trim().toUpperCase();
  const fx = Number(usdNgnRate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  let supplierUsdPer1000;
  if (currency === "USD") supplierUsdPer1000 = rate;
  else if (currency === "NGN" && Number.isFinite(fx) && fx > 0) supplierUsdPer1000 = rate / fx;
  else return null;
  const supplierCostFor2000 = supplierUsdPer1000 * 2;
  const multiplier = supplierCostFor2000 < 1 ? 3.5 : 1.8;
  const retailMinorPer1000 = Math.ceil(supplierUsdPer1000 * multiplier * 100 - 1e-9);
  return Number.isSafeInteger(retailMinorPer1000) && retailMinorPer1000 > 0
    ? retailMinorPer1000 : null;
}

function calculateSmmOrderPrice({ supplierRate, supplierCurrency, quantity, usdNgnRate } = {}) {
  const units = Number(quantity);
  if (!Number.isSafeInteger(units) || units <= 0) return null;
  const retailRateMinorPer1000 = calculateSmmRetailRateMinorPer1000({
    supplierRate, supplierCurrency, usdNgnRate
  });
  if (retailRateMinorPer1000 == null) return null;
  const supplierRateNumber = Number(supplierRate);
  const currency = String(supplierCurrency || "").trim().toUpperCase();
  const fx = Number(usdNgnRate);
  const supplierUsdPer1000 = currency === "USD" ? supplierRateNumber :
    currency === "NGN" && Number.isFinite(fx) && fx > 0 ? supplierRateNumber / fx : null;
  if (supplierUsdPer1000 == null) return null;
  const supplierPriceCents = Math.ceil(supplierUsdPer1000 * units / 1000 * 100 - 1e-9);
  const salePriceCents = Math.ceil(retailRateMinorPer1000 * units / 1000 - 1e-9);
  return { supplierPriceCents, salePriceCents, retailRateMinorPer1000 };
}

module.exports = { calculateSmmRetailRateMinorPer1000, calculateSmmOrderPrice };
