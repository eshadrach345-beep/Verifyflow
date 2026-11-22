-- Remove obsolete funding preferences and allow only the two approved OTP providers.
DELETE FROM vf_supplier_funding_settings WHERE provider NOT IN ('grizzlysms', 'fivesim');

ALTER TABLE vf_supplier_funding_settings
  DROP CONSTRAINT IF EXISTS vf_supplier_funding_settings_provider_check;

ALTER TABLE vf_supplier_funding_settings
  ADD CONSTRAINT vf_supplier_funding_settings_provider_check
  CHECK (provider IN ('grizzlysms', 'fivesim'));
