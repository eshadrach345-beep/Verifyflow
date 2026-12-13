"use strict";
// Website Builder images: upload (owner), list (owner), delete (owner) and
// serve (public for logos, photos and product images; owner-only for style
// references, which are never shown on a website).
const { getPool, getSessionUser, sendJson, sameOrigin } = require("../lib/auth");
const { ensureSiteSchema } = require("../lib/site-schema");
const media = require("../lib/site-media");
const { PLANS } = require("../lib/website-builder");

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const part of req) {
    raw += part.toString();
    if (raw.length > 3200000) throw Object.assign(new Error("This image is too large."), { status: 413 });
  }
  return raw ? JSON.parse(raw) : {};
}
async function planFor(userId) {
  const q = await getPool().query("SELECT plan_code,status,ends_at FROM vf_website_builder_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [userId]);
  const row = q.rows[0];
  return row && row.status === "active" && new Date(row.ends_at).getTime() > Date.now() && PLANS[row.plan_code] ? PLANS[row.plan_code] : PLANS.free;
}

async function serve(req, res, id) {
  const thumb = req.query.thumb === "1";
  const q = await getPool().query("SELECT user_id,role,mime," + (thumb ? "COALESCE(thumb,bytes)" : "bytes") + " AS data FROM vf_site_media WHERE id=$1", [id]);
  if (!q.rowCount) { res.statusCode = 404; return res.end(); }
  const row = q.rows[0];
  if (row.role === "reference") {
    const user = await getSessionUser(req).catch(() => null);
    if (!user || user.id !== row.user_id) { res.statusCode = 404; return res.end(); }
    res.setHeader("Cache-Control", "private, no-store");
  } else {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  }
  const buffer = Buffer.from(row.data);
  res.statusCode = 200;
  res.setHeader("Content-Type", media.sniff(buffer) || row.mime);
  res.setHeader("Content-Length", String(buffer.length));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  return res.end(buffer);
}

module.exports = async function siteMediaHandler(req, res) {
  try {
    await ensureSiteSchema(getPool());
    if (req.method === "GET" && req.query && req.query.id) {
      const id = String(req.query.id);
      if (!media.UUID_RE.test(id)) { res.statusCode = 404; return res.end(); }
      return await serve(req, res, id);
    }
    res.setHeader("Cache-Control", "no-store, private");
    if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in." });
    if (req.method === "GET") {
      const projectId = String(req.query && req.query.project || "");
      if (!media.UUID_RE.test(projectId)) return sendJson(res, 400, { ok: false, error: "Choose a website." });
      const q = await getPool().query("SELECT id,role,width,height,caption,ai_caption,ai_use,colors,created_at FROM vf_site_media WHERE user_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 500", [user.id, projectId]);
      return sendJson(res, 200, { ok: true, media: q.rows.map(media.publicItem) });
    }
    if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return sendJson(res, 405, { ok: false, error: "Method not allowed." }); }
    const body = await readBody(req);
    const action = String(body.action || "upload");
    if (action === "delete") {
      const id = String(body.id || "");
      if (!media.UUID_RE.test(id)) return sendJson(res, 400, { ok: false, error: "Choose an image." });
      await getPool().query("DELETE FROM vf_site_media WHERE id=$1 AND user_id=$2", [id, user.id]);
      return sendJson(res, 200, { ok: true });
    }
    if (action === "caption") {
      const id = String(body.id || "");
      if (!media.UUID_RE.test(id)) return sendJson(res, 400, { ok: false, error: "Choose an image." });
      const caption = String(body.caption || "").replace(/\s+/g, " ").trim().slice(0, 200);
      await getPool().query("UPDATE vf_site_media SET caption=$3 WHERE id=$1 AND user_id=$2", [id, user.id, caption]);
      return sendJson(res, 200, { ok: true });
    }
    if (action !== "upload") return sendJson(res, 400, { ok: false, error: "Choose a valid action." });
    const projectId = String(body.projectId || "");
    const role = String(body.role || "");
    if (!media.UUID_RE.test(projectId) || !media.ROLES.includes(role)) return sendJson(res, 400, { ok: false, error: "Choose a website and image type." });
    const owns = await getPool().query("SELECT 1 FROM vf_website_builder_projects WHERE id=$1 AND user_id=$2", [projectId, user.id]);
    if (!owns.rowCount) return sendJson(res, 404, { ok: false, error: "Website project not found." });
    const main = media.decodeDataUrl(body.image, media.MAX_BYTES);
    if (main.error) return sendJson(res, 400, { ok: false, error: main.error });
    let thumb = null;
    if (body.thumb) {
      const t = media.decodeDataUrl(body.thumb, media.MAX_THUMB_BYTES);
      if (t.error) return sendJson(res, 400, { ok: false, error: t.error });
      thumb = t.buffer;
    }
    const width = Math.floor(Number(body.width)), height = Math.floor(Number(body.height));
    if (!(width >= 1 && width <= 4000 && height >= 1 && height <= 4000)) return sendJson(res, 400, { ok: false, error: "The image size could not be read." });
    const plan = await planFor(user.id);
    const count = await getPool().query("SELECT COUNT(*)::int AS n FROM vf_site_media WHERE user_id=$1", [user.id]);
    if (count.rows[0].n >= plan.maxMedia) return sendJson(res, 402, { ok: false, code: "MEDIA_LIMIT", error: "Your " + plan.name + " plan holds " + plan.maxMedia + " images. Delete some or upgrade for more space." });
    if (role === "logo") await getPool().query("DELETE FROM vf_site_media WHERE user_id=$1 AND project_id=$2 AND role='logo'", [user.id, projectId]);
    const caption = String(body.caption || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const inserted = await getPool().query(
      "INSERT INTO vf_site_media (user_id,project_id,role,mime,width,height,bytes,thumb,size_bytes,caption,colors) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,role,width,height,caption,ai_caption,ai_use,colors,created_at",
      [user.id, projectId, role, main.mime, width, height, main.buffer, thumb, main.buffer.length, caption, media.colorsText(body.colors)]
    );
    return sendJson(res, 201, { ok: true, media: media.publicItem(inserted.rows[0]) });
  } catch (error) {
    if (error.status === 413) return sendJson(res, 413, { ok: false, error: error.message });
    console.error("[site-media]", error.code || error.message);
    return sendJson(res, 503, { ok: false, error: "Image service is temporarily unavailable." });
  }
};
