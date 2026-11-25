CREATE TABLE IF NOT EXISTS vf_dynadot_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  event_timestamp TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_dynadot_webhook_events_received_idx
  ON vf_dynadot_webhook_events (received_at DESC);
