"use strict";
function minimumProfitUsdCentsPer1000(usdNgnRate){const fx=Number(usdNgnRate);if(!Number.isFinite(fx)||fx<1||fx>100000)return null;return Math.max(1,Math.ceil(100000/fx-1e-9));}
function calculateSmmRetailRateMinorPer1000({supplierRate,supplierCurrency,usdNgnRate}={}){
 const rate=Number(supplierRate),currency=String(supplierCurrency||"").trim().toUpperCase(),fx=Number(usdNgnRate);
 if(!Number.isFinite(rate)||rate<=0)return null;
 const usdPer1000=currency==="USD"?rate:currency==="NGN"&&Number.isFinite(fx)&&fx>0?rate/fx:null;
 if(usdPer1000==null)return null;
 const costCents=Math.ceil(usdPer1000*100-1e-9);
 if(!Number.isSafeInteger(costCents)||costCents<=0)return null;
 const minimumProfit=minimumProfitUsdCentsPer1000(usdNgnRate);
 if(minimumProfit==null)return null;
 return Math.max(Math.ceil(costCents*1.80-1e-9),costCents+minimumProfit);
}
function calculateSmmOrderPrice({supplierRate,supplierCurrency,quantity,usdNgnRate}={}){
 const units=Number(quantity);if(!Number.isSafeInteger(units)||units<=0)return null;
 const rate=Number(supplierRate),currency=String(supplierCurrency||"").trim().toUpperCase(),fx=Number(usdNgnRate);
 const usdPer1000=currency==="USD"?rate:currency==="NGN"&&Number.isFinite(fx)&&fx>0?rate/fx:null;
 if(usdPer1000==null)return null;
 const retailRateMinorPer1000=calculateSmmRetailRateMinorPer1000({supplierRate,supplierCurrency,usdNgnRate});
 if(retailRateMinorPer1000==null)return null;
 const supplierPriceCents=Math.ceil(usdPer1000*units/1000*100-1e-9),salePriceCents=Math.ceil(retailRateMinorPer1000*units/1000-1e-9);
 if(!Number.isSafeInteger(supplierPriceCents)||supplierPriceCents<=0||!Number.isSafeInteger(salePriceCents)||salePriceCents<=0)return null;
 return{supplierPriceCents,salePriceCents,retailRateMinorPer1000};
}
module.exports={minimumProfitUsdCentsPer1000,calculateSmmRetailRateMinorPer1000,calculateSmmOrderPrice};
