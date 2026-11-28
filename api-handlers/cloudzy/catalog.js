"use strict";

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, items: [], message: "Method not allowed." });
  }

  // VPS and RDP are handled through VerifyFlow's own manual fulfilment flow.
  // Do not contact, expose or list any retired automated hosting supplier.
  if (process.env.VERIFYFLOW_CLOUDZY_ENABLED !== "true") {
    return json(res, 200, {
      ok: true,
      items: [],
      regions: [],
      osTemplates: [],
      apps: [],
      appCatalogAvailable: false,
      message: "Virtual servers and RDP are available through VerifyFlow's manual fulfilment service."
    });
  }

  // Keep this endpoint inert until a future supplier integration is explicitly
  // reviewed and released as a separate feature.
  return json(res, 200, {
    ok: true,
    items: [],
    regions: [],
    osTemplates: [],
    apps: [],
    appCatalogAvailable: false,
    message: "This hosting catalogue is not currently available."
  });
};
