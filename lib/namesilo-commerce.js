"use strict";

const COMPLETE_TRANSFER_STATUSES = new Set(["transfer completed"]);
const FAILED_TRANSFER_STATUSES = new Set([
  "transfer rejected", "transfer timed out", "registry transfer request failed",
  "registrar rejected", "incorrect authorization code", "registry rejected",
  "domain transferred elsewhere", "user cancelled", "domain is locked",
  "domain is private", "domain has a pendingdelete status", "domain has a pendingtransfer status",
  "time out", "transfer price changed"
]);

function normalizeTransferStatus(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function classifyTransferStatus(value) {
  const status = normalizeTransferStatus(value);
  if (!status) return "unknown";
  if (COMPLETE_TRANSFER_STATUSES.has(status)) return "completed";
  if (FAILED_TRANSFER_STATUSES.has(status)) return "failed";
  return "processing";
}

module.exports = { normalizeTransferStatus, classifyTransferStatus };
