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
    const services = serviceRows(raw).map(service => ({
      id: String(service?.id || service?.serviceId || ""),
      name: String(service?.name || service?.title || service?.id || "Proxy service"),
      description: String(service?.description || ""),
      plans: (Array.isArray(service?.plans) ? service.plans : []).map(plan => ({
        id: String(plan?.id || plan?.planId || ""),
        name: String(plan?.name || plan?.title || plan?.id || "Plan")
      })).filter(plan => plan.id)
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
