"use strict";

const { sendJson } = require("../../lib/auth");
const pc = require("../../lib/proxycheap");

function serviceRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.services)) return payload.services;
  return [];
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  try {
    const raw = await pc.getServices();
    const services = serviceRows(raw).filter(service => String(service?.id || service?.serviceId || "").toLowerCase() === "rotating-mobile").map((service, serviceIndex) => ({
      id: String(service?.id || service?.serviceId || ""),
      name: "VerifyFlow Mobile Proxy",
      description: "Choose a data package and configure your traffic allowance at checkout.",
      plans: (Array.isArray(service?.plans) ? service.plans : []).map((plan, planIndex) => ({
        id: String(plan?.id || plan?.planId || ""),
        name: "Package " + (planIndex + 1)
      })).filter(plan => plan.id),
      displayOrder: serviceIndex + 1
    })).filter(service => service.id);
    res.setHeader("Cache-Control", "private, no-store");
    return sendJson(res, 200, { ok: true, currency: "USD", services });
  } catch (error) {
    console.error("[proxies/catalog]", JSON.stringify({ code: error.code || "PROXYCHEAP_CATALOGUE_FAILED", status: error.status || null, providerCode: error.providerCode || null }));
    return sendJson(res, 503, {
      ok: false,
      error: error.code === "PROXYCHEAP_NOT_CONFIGURED"
        ? "Proxy services are not available yet."
        : "Proxy catalogue is temporarily unavailable."
    });
  }
};
