-- Restore the owner's approved supplier set for supplier funding guidance.
DELETE FROM vf_supplier_funding_settings
WHERE provider NOT IN ('bitcall', 'justanotherpanel');

ALTER TABLE vf_supplier_funding_settings
  DROP CONSTRAINT IF EXISTS vf_supplier_funding_settings_provider_check;

ALTER TABLE vf_supplier_funding_settings
  ADD CONSTRAINT vf_supplier_funding_settings_provider_check
  CHECK (provider IN ('bitcall', 'justanotherpanel'));
