CREATE TABLE IF NOT EXISTS public.vf_dynadot_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  event_timestamp TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processing_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (processing_status IN ('pending','processed','ignored','failed')),
  processed_at TIMESTAMPTZ,
  processing_attempts INTEGER NOT NULL DEFAULT 0,
  processing_error TEXT
);
CREATE INDEX IF NOT EXISTS vf_dynadot_webhook_events_received_idx ON public.vf_dynadot_webhook_events (received_at DESC);
CREATE INDEX IF NOT EXISTS vf_dynadot_webhook_pending_idx ON public.vf_dynadot_webhook_events (received_at)
  WHERE processing_status IN ('pending','failed');
ALTER TABLE public.vf_dynadot_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vf_dynadot_webhook_events FROM anon, authenticated;
GRANT ALL ON TABLE public.vf_dynadot_webhook_events TO service_role;
