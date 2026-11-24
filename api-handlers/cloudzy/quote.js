"use strict";

const { getRdpCatalog, getCloudzyApp, validateCloudzyAppParameters, quotePlan } = require("../../lib/cloudzy");
const { openCatalogProductToken } = require("../../lib/catalog-token");
const { sameOrigin, readJson, sendJson } = require("../../lib/auth");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Please submit a valid Cloudzy VPS configuration." }); }
  try {
    const selection = openCatalogProductToken(String(body.productId || ""));
    if (selection.provider !== "cloudzy" || selection.productType !== "rdp_server") {
      return sendJson(res, 400, { ok: false, error: "Choose a valid Cloudzy VPS plan." });
    }
    const region = String(body.region || "").trim();
    const osTemplateId = String(body.osTemplateId || "").trim();
    const billingCycle = String(body.billingCycle || "monthly").trim().toLowerCase();
    const catalog = await getRdpCatalog();
    const plan = catalog.plans.find(item => item.id === selection.productId);
    const selectedRegion = catalog.regions.find(item => item.id === region);
    const selectedOs = plan?.osTemplates.find(item => item.id === osTemplateId);
    if (!plan || !selectedRegion || !selectedOs || billingCycle !== "monthly" || plan.inStock === false) {
      return sendJson(res, 409, { ok: false, error: "That RDP configuration is no longer available. Refresh the catalogue." });
    }
    const applicationName = String(body.applicationName || "").trim();
    let application = null;
    if (applicationName) {
      application = catalog.apps.find(item => item.name === applicationName);
      if (!application || application.minRamMb > plan.memoryMb || application.minVcpu > plan.cpuCores ||
          (application.supportedOsIds.length && !application.supportedOsIds.includes(osTemplateId))) {
        return sendJson(res, 409, { ok: false, error: "That Cloudzy application is not compatible with this VPS configuration." });
      }
      const details = await getCloudzyApp(applicationName);
      if (details.enabled === false) return sendJson(res, 409, { ok: false, error: "That Cloudzy application is currently disabled." });
      try { validateCloudzyAppParameters(details, body.applicationParams || {}); }
      catch (error) {
        if (error.status === 400) return sendJson(res, 400, { ok: false, error: error.message });
        throw error;
      }
    } else if (body.applicationParams && Object.keys(body.applicationParams).length) {
      return sendJson(res, 400, { ok: false, error: "Choose a Cloudzy application before submitting its settings." });
    }
    const quote = await quotePlan({ planId: plan.id, region, billingCycle });
    const supplierPriceCents = Number(quote.grandTotalCents);
    const currency = String(quote.currency || "USD").toUpperCase();
    const markup = 80; // Fixed 80% profit on supplier cost.
    if (!Number.isSafeInteger(supplierPriceCents) || supplierPriceCents <= 0 || currency !== "USD") {
      return sendJson(res, 503, { ok: false, error: "Cloudzy could not confirm a valid final price. Please try again." });
    }
    return sendJson(res, 200, {
      ok: true, priceCents: Math.ceil(supplierPriceCents * 1.80 - 1e-9),
      currency: "USD", billingCycle, planName: plan.name, regionName: selectedRegion.name,
      osTemplateName: selectedOs.name
    });
  } catch (error) {
    console.error("[cloudzy/quote]", error.code || "CLOUDZY_QUOTE_ERROR");
    return sendJson(res, error.status === 400 ? 400 : 503, { ok: false, error: error.status === 400 ? error.message : "Cloudzy could not quote this RDP configuration right now." });
  }
};