"use strict";
// Images uploaded to the Website Builder: logos, photos shown on the site,
// product photos and style references (studied by the AI, never published).
// The browser resizes every image before upload, so files stay small enough to
// keep in PostgreSQL and serve with long cache lifetimes.

const ROLES = ["logo", "photo", "reference", "product"];
const MIME_BY_PREFIX = { "data:image/jpeg;base64,": "image/jpeg", "data:image/png;base64,": "image/png", "data:image/webp;base64,": "image/webp" };
const MAX_BYTES = 1500000, MAX_THUMB_BYTES = 200000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Checks the file really is the image type it claims to be.
function sniff(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length > 8 && buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length > 12 && buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return "";
}
function decodeDataUrl(value, maxBytes) {
  const text = String(value || "");
  const prefix = Object.keys(MIME_BY_PREFIX).find(p => text.startsWith(p));
  if (!prefix) return { error: "Upload a JPG, PNG or WebP image." };
  const base64 = text.slice(prefix.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { error: "The image could not be read." };
  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length) return { error: "The image is empty." };
  if (buffer.length > maxBytes) return { error: "This image is too large. Please choose a smaller photo." };
  const mime = sniff(buffer);
  if (!mime || mime !== MIME_BY_PREFIX[prefix]) return { error: "That file is not a valid image." };
  return { buffer, mime };
}
function colorsText(value) {
  return (Array.isArray(value) ? value : []).map(String).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 5).join(",");
}
function publicItem(row) {
  return {
    id: row.id, ref: "media:" + row.id, role: row.role, width: row.width, height: row.height,
    caption: row.caption || "", aiCaption: row.ai_caption || "", use: row.ai_use || "",
    colors: row.colors ? row.colors.split(",") : [], url: "/api/site-media?id=" + row.id, createdAt: row.created_at
  };
}
function toDataUrl(mime, buffer) { return "data:" + mime + ";base64," + Buffer.from(buffer).toString("base64"); }

// Media for an AI build: the logo, site photos and style references (as small thumbnails).
async function mediaForBuild(db, userId, projectId) {
  const q = await db.query(
    "SELECT id,role,mime,width,height,caption,ai_caption,ai_use,colors,COALESCE(thumb,bytes) AS small FROM vf_site_media WHERE user_id=$1 AND project_id=$2 AND role IN ('logo','photo','reference') ORDER BY created_at LIMIT 40",
    [userId, projectId]
  );
  const small = row => toDataUrl(sniff(row.small) || row.mime, row.small);
  const logoRow = q.rows.find(r => r.role === "logo");
  const references = q.rows.filter(r => r.role === "reference").slice(0, 4).map(r => ({ ref: "media:" + r.id, dataUrl: small(r), colors: r.colors ? r.colors.split(",") : [] }));
  const photos = q.rows.filter(r => r.role === "photo").slice(0, 16).map(r => ({
    ref: "media:" + r.id, dataUrl: small(r), caption: r.caption || "", use: r.width / Math.max(1, r.height) > 1.45 ? "hero" : ""
  }));
  const refColors = references.flatMap(r => r.colors);
  return {
    logo: logoRow ? { ref: "media:" + logoRow.id, dataUrl: small(logoRow), colors: logoRow.colors ? logoRow.colors.split(",") : [] } : null,
    references, photos,
    hintStyle: refColors.length ? { colors: refColors.slice(0, 5) } : null
  };
}

module.exports = { ROLES, MAX_BYTES, MAX_THUMB_BYTES, UUID_RE, sniff, decodeDataUrl, colorsText, publicItem, mediaForBuild };
