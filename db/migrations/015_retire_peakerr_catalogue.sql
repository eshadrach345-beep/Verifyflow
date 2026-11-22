-- Retire Peakerr's published catalogue and supplier funding settings.
-- Keep historical order/job provider values for audit history; application code no longer routes them.
BEGIN;

ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN ('herosms', 'voidmob', 'manual', 'peakerr', 'justanotherpanel', 'bitcall', 'grizzlysms', 'fivesim'));

ALTER TABLE vf_fulfilment_jobs DROP CONSTRAINT IF EXISTS vf_fulfilment_jobs_provider_check;
ALTER TABLE vf_fulfilment_jobs ADD CONSTRAINT vf_fulfilment_jobs_provider_check
  CHECK (provider IN ('voidmob', 'herosms', 'peakerr', 'justanotherpanel', 'bitcall', 'grizzlysms', 'fivesim'));

-- Remove the retired supplier's catalogue rows; historical order snapshots remain in vf_orders.
DELETE FROM vf_smm_products WHERE provider = 'peakerr';

ALTER TABLE vf_smm_products DROP CONSTRAINT IF EXISTS vf_smm_products_provider_check;
ALTER TABLE vf_smm_products ADD CONSTRAINT vf_smm_products_provider_check
  CHECK (provider = 'justanotherpanel');

DELETE FROM vf_supplier_funding_settings
WHERE provider IN ('voidmob', 'herosms', 'peakerr', 'grizzlysms', 'fivesim');

ALTER TABLE vf_supplier_funding_settings DROP CONSTRAINT IF EXISTS vf_supplier_funding_settings_provider_check;
ALTER TABLE vf_supplier_funding_settings ADD CONSTRAINT vf_supplier_funding_settings_provider_check
  CHECK (provider = 'justanotherpanel');

COMMIT;
