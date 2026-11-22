-- Expand the supplier funding settings allowlist to the two approved OTP providers.
ALTER TABLE vf_supplier_funding_settings
  DROP CONSTRAINT IF EXISTS vf_supplier_funding_settings_provider_check;

ALTER TABLE vf_supplier_funding_settings
  ADD CONSTRAINT vf_supplier_funding_settings_provider_check
  CHECK (provider IN ('grizzlysms', 'fivesim'));
