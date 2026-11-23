-- Persist Proxy-Cheap webhook event IDs so deliveries are idempotent.
BEGIN;

CREATE TABLE IF NOT EXISTS vf_proxycheap_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_name TEXT NOT NULL,
  proxy_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS vf_proxycheap_webhook_events_proxy_received_idx
  ON vf_proxycheap_webhook_events (proxy_id, received_at DESC);

COMMIT;
