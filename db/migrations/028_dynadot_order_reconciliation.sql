-- Dynadot is the sole registrar for all new domain commerce.
-- Preserve historical NameSilo rows while permitting new Dynadot orders.
ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN (
    'herosms','voidmob','manual','peakerr','justanotherpanel','bitcall',
    'grizzlysms','fivesim','cloudzy','proxycheap','namesilo','openprovider','dynadot'
  ));

ALTER TABLE vf_dynadot_webhook_events
  ADD COLUMN IF NOT EXISTS processing_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (processing_status IN ('pending','processed','ignored','failed')),
  ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processing_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS processing_error TEXT;

CREATE INDEX IF NOT EXISTS vf_dynadot_webhook_pending_idx
  ON vf_dynadot_webhook_events (received_at)
  WHERE processing_status IN ('pending','failed');
