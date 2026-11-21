"use strict";
const BASE_URL = "https://api.grizzlysms.com/stubs/handler_api.php";
const TIMEOUT_MS = 12000;
function makeError(code, status) { const error = new Error("GrizzlySMS API request failed."); error.code = String(code || "GRIZZLYSMS_REQUEST_FAILED").slice(0, 80); if (status) error.status = status; return error; }
function apiKey() { const key = String(process.env.GRIZZLYSMS_API_KEY || "").trim(); if (!key) throw makeError("GRIZZLYSMS_KEY_NOT_CONFIGURED", 503); return key; }
async function request(action, params = {}) {
  const url = new URL(BASE_URL); url.searchParams.set("api_key", apiKey()); url.searchParams.set("action", action);
  for (const [name, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== "") url.searchParams.set(name, String(value));
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { method: "GET", headers: { Accept: "application/json, text/plain" }, signal: controller.signal });
    const raw = await response.text(); if (!response.ok) throw makeError("HTTP_" + response.status, response.status);
    let data; try { data = raw ? JSON.parse(raw) : {}; } catch { data = raw.trim(); }
    if (typeof data === "string") {
      const code = data.split(":")[0];
      if (code === "ACCESS_BALANCE") return { balance: Number(data.split(":")[1]) };
      if (["STATUS_OK","STATUS_WAIT_CODE","STATUS_WAIT_RETRY","STATUS_WAIT_RESEND","STATUS_CANCEL","ACCESS_CANCEL","ACCESS_ACTIVATION","ACCESS_RETRY_GET"].includes(code)) return data;
      if (["BAD_KEY","NO_KEY","NO_BALANCE","NO_NUMBERS","BAD_ACTION","BAD_SERVICE","WRONG_COUNTRY","NO_ACTIVATION","EARLY_CANCEL_DENIED","SERVICE_UNAVAILABLE_REGION"].includes(code)) throw makeError(code, code === "BAD_KEY" || code === "NO_KEY" ? 401 : code === "NO_NUMBERS" ? 409 : 502);
      throw makeError(code || "INVALID_RESPONSE", 502);
    }
    if (!data || typeof data !== "object" || data.status === "error" || data.error) throw makeError(data?.error || data?.message || "INVALID_RESPONSE", 502);
    return data;
  } catch (error) { if (error.name === "AbortError") throw makeError("TIMEOUT", 503); if (!error.code && !error.status) throw makeError("SUPPLIER_CONNECTION_FAILED", 503); throw error; }
  finally { clearTimeout(timer); }
}
function rows(value) { if (Array.isArray(value)) return value; if (value && typeof value === "object") return Object.entries(value).map(([id, item]) => ({ id, ...(item && typeof item === "object" ? item : {}) })); return []; }
function countryIso(name) {
  const normalized = String(name || "").toLowerCase().replace(/[^a-z]/g, "");
  const aliases = { unitedstates:"us", unitedstatesofamerica:"us", usa:"us", unitedkingdom:"gb", greatbritain:"gb", uk:"gb", southkorea:"kr", republicofkorea:"kr", vietnam:"vn", russianfederation:"ru", taiwan:"tw" };
  if (aliases[normalized]) return aliases[normalized]; if (typeof Intl.DisplayNames !== "function") return "";
  const display = new Intl.DisplayNames(["en"], { type: "region" });
  for (const code of ["ad","ae","af","ag","ai","al","am","ao","aq","ar","as","at","au","aw","ax","az","ba","bb","bd","be","bf","bg","bh","bi","bj","bl","bm","bn","bo","bq","br","bs","bt","bv","bw","by","bz","ca","cc","cd","cf","cg","ch","ci","ck","cl","cm","cn","co","cr","cu","cv","cw","cx","cy","cz","de","dj","dk","dm","do","dz","ec","ee","eg","eh","er","es","et","fi","fj","fk","fm","fo","fr","ga","gb","gd","ge","gf","gg","gh","gi","gl","gm","gn","gp","gq","gr","gs","gt","gu","gw","gy","hk","hm","hn","hr","ht","hu","id","ie","il","im","in","io","iq","ir","is","it","je","jm","jo","jp","ke","kg","kh","ki","km","kn","kp","kr","kw","ky","kz","la","lb","lc","li","lk","lr","ls","lt","lu","lv","ly","ma","mc","md","me","mf","mg","mh","mk","ml","mm","mn","mo","mp","mq","mr","ms","mt","mu","mv","mw","mx","my","mz","na","nc","ne","nf","ng","ni","nl","no","np","nr","nu","nz","om","pa","pe","pf","pg","ph","pk","pl","pm","pn","pr","ps","pt","pw","py","qa","re","ro","rs","ru","rw","sa","sb","sc","sd","se","sg","sh","si","sj","sk","sl","sm","sn","so","sr","ss","st","sv","sx","sy","sz","tc","td","tf","tg","th","tj","tk","tl","tm","tn","to","tr","tt","tv","tw","tz","ua","ug","um","us","uy","uz","va","vc","ve","vg","vi","vn","vu","wf","ws","ye","yt","za","zm","zw"]) if (String(display.of(code.toUpperCase()) || "").toLowerCase().replace(/[^a-z]/g, "") === normalized) return code;
  return "";
}
function cents(value) { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; }
function retailPriceCents(cost) {
  const pv = Number(process.env.VERIFYFLOW_SMS_MARKUP_PERCENT), mv = Number(process.env.VERIFYFLOW_SMS_MIN_MARKUP_CENTS);
  const percent = Number.isFinite(pv) && pv >= 0 && pv <= 5000 ? pv : 55;
  const minimum = Number.isSafeInteger(mv) && mv >= 0 ? mv : 5;
  const percentagePrice = Math.ceil(cost * (1 + percent / 100) - 1e-9);
  const currentPrice = Math.max(percentagePrice, cost + minimum);
  // Match the storefront SMS pricing rule: normal markup at $1 or above,
  // with a $0.70 minimum margin only for lower-priced OTP options.
  return currentPrice < 100 ? Math.max(percentagePrice, cost + Math.max(minimum, 70)) : currentPrice;
}
async function getCatalog(countryCode = "us") {
  const iso = String(countryCode || "us").trim().toLowerCase(); if (!/^[a-z]{2}$/.test(iso)) throw makeError("INVALID_COUNTRY", 400);
  const countryPayload = await request("getCountries");
  const countryRows = rows(countryPayload?.countries || countryPayload?.data || countryPayload);
  const countries = countryRows.map((item, index) => { const id = Number(item.id ?? item.country ?? item.code ?? index); const name = String(item.eng || item.name || item.rus || item.countryName || item.id || ""); return { id, name, code: countryIso(name) }; }).filter(item => Number.isSafeInteger(item.id) && item.id >= 0 && item.name && item.code);
  const country = countries.find(item => item.code === iso); if (!country) return { countries, items: [], country: iso, countryName: null, available: false };
  const [servicePayload, pricePayload] = await Promise.all([request("getServicesList", { country: country.id }), request("getPrices", { country: country.id })]);
  const services = rows(servicePayload?.services || servicePayload?.data?.services || servicePayload?.data || servicePayload);
  const priceRoot = pricePayload?.prices || pricePayload?.data || pricePayload;
  const priceMap = priceRoot?.[String(country.id)] || priceRoot?.[country.id] || priceRoot?.services || priceRoot || {};
  const items = services.map(service => {
    const code = String(service.code || service.service || service.id || ""), price = priceMap?.[code] || {};
    const cost = cents(price.cost ?? price.price ?? price.retail_price ?? service.cost ?? service.price);
    const count = Number(price.count ?? price.quantity ?? service.count ?? service.quantity ?? (service.available ? 1 : 0));
    if (!code || !cost || !Number.isFinite(count) || count <= 0) return null;
    return { id: code, name: String(service.name || service.title || code), provider: "grizzlysms", countryCode: iso, countryId: country.id, countryName: country.name, available: true, availableCount: count, supplierPriceCents: cost, priceCents: retailPriceCents(cost), currency: "USD" };
  }).filter(Boolean);
  return { countries, items, country: iso, countryName: country.name, available: true };
}
async function getBalance() { const result = await request("getBalance"); const balance = Number(result?.balance); if (!Number.isFinite(balance)) throw makeError("BALANCE_RESPONSE_UNCLEAR", 502); return { balance, currency: "USD" }; }
async function quoteProduct(productType, input) {
  if (productType !== "sms_otp") throw makeError("GRIZZLYSMS_PRODUCT_NOT_SUPPORTED", 400);
  const countryCode = String(input.country || "us").toLowerCase(), catalog = await getCatalog(countryCode);
  const item = catalog.items.find(row => String(row.id) === String(input.productId)); if (!item || !item.available) throw makeError("PRODUCT_UNAVAILABLE", 409);
  const salePriceCents = retailPriceCents(item.supplierPriceCents);
  return { provider:"grizzlysms", productName:item.name + " (" + countryCode.toUpperCase() + ")", supplierPriceCents:item.supplierPriceCents, salePriceCents,
    supplierInput:{ service:item.id, countryId:item.countryId, countryCode, maxPriceCents:item.supplierPriceCents },
    productSnapshot:{ id:item.id, name:item.name, type:productType, country:countryCode, supplierPriceCents:item.supplierPriceCents, retailPriceCents:salePriceCents, currency:"USD", quotedAt:new Date().toISOString() } };
}
async function buyNumber(service, countryId, reference, maxPriceCents) {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(String(service || "")) || !Number.isSafeInteger(Number(countryId))) throw makeError("INVALID_PURCHASE_INPUT", 400);
  const maxPrice = Number.isSafeInteger(Number(maxPriceCents)) && Number(maxPriceCents) > 0 ? Number(maxPriceCents) / 100 : undefined;
  let activation;
  try { activation = await request("getNumberV2", { service:String(service), country:Number(countryId), maxPrice }); }
  catch (error) { if (error.code === "TIMEOUT" || error.code === "SUPPLIER_CONNECTION_FAILED" || !error.status || error.status >= 500) throw makeError("SUPPLIER_OUTCOME_UNKNOWN", 503); throw error; }
  const activationId = activation?.activationId ?? activation?.id, rawPhone = String(activation?.phoneNumber || activation?.phone || "");
  const phoneNumber = rawPhone && !rawPhone.startsWith("+") ? "+" + rawPhone : rawPhone, chargedPriceCents = cents(activation?.activationCost ?? activation?.cost ?? activation?.price);
  if (!activationId || !/^\+?[0-9]{6,20}$/.test(phoneNumber) || !chargedPriceCents) throw makeError("SUPPLIER_RESPONSE_UNCLEAR", 502);
  if (Number.isSafeInteger(Number(maxPriceCents)) && chargedPriceCents > Number(maxPriceCents)) { await request("setStatus", { id:String(activationId), status:8 }).catch(() => {}); throw makeError("SUPPLIER_PRICE_CHANGED", 409); }
  return { supplierOrderId:String(activationId), status:"waiting_code", chargedPriceCents, supplierData:{ activationId:String(activationId), phoneNumber, activationCancel:activation.activationCancel || null, activationEnd:activation.activationEnd || null, canGetAnotherSms:activation.canGetAnotherSms === "1" || activation.canGetAnotherSms === 1 || activation.canGetAnotherSms === true } };
}
async function getActivation(activationId) {
  if (!/^\d{1,20}$/.test(String(activationId || ""))) throw makeError("INVALID_SUPPLIER_ORDER_ID", 400);
  let result; try { result = await request("getStatusV2", { id:String(activationId) }); } catch (error) { if (error.code === "NO_ACTIVATION") return { status:"cancelled", activationId:String(activationId) }; throw error; }
  if (typeof result === "string") { if (result.startsWith("STATUS_OK:")) return { status:"code_received", code:result.slice("STATUS_OK:".length), activationId:String(activationId) }; if (result === "STATUS_CANCEL" || result === "ACCESS_CANCEL") return { status:"cancelled", activationId:String(activationId) }; return { status:"waiting_code", activationId:String(activationId) }; }
  const sms = Array.isArray(result.sms) ? result.sms : result.sms ? [result.sms] : [], latest = sms[sms.length - 1] || {};
  const code = latest.code || result.code || result.smsCode || null, message = latest.text || result.text || result.smsText || null, state = String(result.status || result.activationStatus || "").toLowerCase();
  return { status:code || message ? "code_received" : /cancel|finish|expired/.test(state) ? "cancelled" : "waiting_code", code:code == null ? null : String(code), message:message == null ? null : String(message), phoneNumber:result.phoneNumber || result.phone || null, activationId:String(activationId) };
}
async function cancelActivation(activationId) { if (!/^\d{1,20}$/.test(String(activationId || ""))) throw makeError("INVALID_SUPPLIER_ORDER_ID", 400); return request("setStatus", { id:String(activationId), status:8 }); }
module.exports = { request, getCatalog, getBalance, quoteProduct, buyNumber, getActivation, cancelActivation, retailPriceCents };
