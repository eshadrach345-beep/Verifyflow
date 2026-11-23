-- Add Proxy-Cheap as an approved supplier for mobile proxy orders only.
BEGIN;

ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN ('herosms', 'voidmob', 'manual', 'peakerr', 'justanotherpanel', 'bitcall', 'grizzlysms', 'fivesim', 'cloudzy', 'proxycheap'));

ALTER TABLE vf_fulfilment_jobs DROP CONSTRAINT IF EXISTS vf_fulfilment_jobs_provider_check;
ALTER TABLE vf_fulfilment_jobs ADD CONSTRAINT vf_fulfilment_jobs_provider_check
  CHECK (provider IN ('voidmob', 'herosms', 'peakerr', 'justanotherpanel', 'bitcall', 'grizzlysms', 'fivesim', 'cloudzy', 'proxycheap'));

COMMIT;
