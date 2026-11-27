"use strict";
const LOW_COST_THRESHOLD_USD=2,LOW_COST_RETAIL_MINOR=400,RETAIL_BAND_MINOR=50;
function usdSupplierRatePer1000({supplierRate,supplierCurrency,usdNgnRate}){
 const rate=Number(supplierRate),currency=String(supplierCurrency||"").trim().toUpperCase();
 if(!Number.isFinite(rate)||rate<=0)return null;
 if(currency==="USD")return rate;
 if(currency==="NGN"){const fx=Number(usdNgnRate);if(!Number.isFinite(fx)||fx<=0)return null;return rate/fx;}
 return null;
}
function minimumProfitUsdCentsPer1000(){return LOW_COST_RETAIL_MINOR-Math.ceil(LOW_COST_THRESHOLD_USD*100);}
function calculateSmmRetailRateMinorPer1000(input={}){
 const rate=usdSupplierRatePer1000(input);if(!Number.isFinite(rate)||rate<=0)return null;
 if(rate<LOW_COST_THRESHOLD_USD)return LOW_COST_RETAIL_MINOR;
 const cost=Math.ceil(rate*100-1e-9);return Math.ceil((cost*2)/RETAIL_BAND_MINOR)*RETAIL_BAND_MINOR;
}
function calculateSmmOrderPrice({supplierRate,supplierCurrency,quantity,usdNgnRate}={}){
 const units=Number(quantity);if(!Number.isSafeInteger(units)||units<1)return null;
 const rate=usdSupplierRatePer1000({supplierRate,supplierCurrency,usdNgnRate});
 const retailRateMinorPer1000=calculateSmmRetailRateMinorPer1000({supplierRate,supplierCurrency,usdNgnRate});
 if(!Number.isFinite(rate)||rate<=0||!Number.isSafeInteger(retailRateMinorPer1000)||retailRateMinorPer1000<=0)return null;
 const supplierPriceCents=Math.ceil(rate*units/1000*100-1e-9);
 const calculatedRetailCents=Math.ceil(retailRateMinorPer1000*units/1000-1e-9);
 const salePriceCents=Math.max(calculatedRetailCents,supplierPriceCents+1);
 if(!Number.isSafeInteger(supplierPriceCents)||supplierPriceCents<=0||!Number.isSafeInteger(salePriceCents)||salePriceCents<=supplierPriceCents)return null;
 return {supplierPriceCents,salePriceCents,retailRateMinorPer1000};
}
module.exports={calculateSmmRetailRateMinorPer1000,calculateSmmOrderPrice,minimumProfitUsdCentsPer1000,usdSupplierRatePer1000};
