"use strict";

const { getCloudzyCatalog, getCloudzyApp } = require("../../lib/cloudzy");
const { sendJson } = require("../../lib/auth");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (process.env.VERIFYFLOW_CLOUDZY_ENABLED !== "true") {
    return sendJson(res, 410, { ok: false, error: "Cloud server and RDP services are not currently offered." });
  }
  const name = String(req.query?.name || "").trim();
  if (!name || name.length > 180 || /[\r\n]/.test(name)) {
    return sendJson(res, 400, { ok: false, error: "Choose a valid Cloudzy application." });
  }
  try {
    const catalog = await getCloudzyCatalog();
    const listed = catalog.apps.find(app => app.name === name);
    if (!listed) return sendJson(res, 404, { ok: false, error: "That Cloudzy application is not currently listed." });
    const detail = await getCloudzyApp(name);
    if (!detail || detail.enabled === false) return sendJson(res, 404, { ok: false, error: "That Cloudzy application is not currently available." });
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return sendJson(res, 200, { ok: true, app: {
      name: String(detail.name || listed.name),
      displayName: String(detail.displayName || detail.title || listed.displayName),
      category: String(detail.category || listed.category),
      description: String(detail.description || listed.description || ""),
      minRamMb: Number(detail.minRamMb || listed.minRamMb || 0),
      minVcpu: Number(detail.minVcpu || listed.minVcpu || 0),
      supportedOsIds: Array.isArray(detail.supportedOsIds) ? detail.supportedOsIds.map(String) : listed.supportedOsIds,
      manifest: detail.manifest && typeof detail.manifest === "object" ? { params: detail.manifest.params || [] } : { params: [] }
    } });
  } catch (error) {
    console.error("[cloudzy/app]", error.code || "CLOUDZY_APP_ERROR");
    return sendJson(res, 503, { ok: false, error: "Cloudzy application details could not be loaded." });
  }
};
