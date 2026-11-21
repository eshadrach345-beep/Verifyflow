-- Extend supplier funding guidance to the GrizzlySMS OTP supplier.
ALTER TABLE vf_supplier_funding_settings
  DROP CONSTRAINT IF EXISTS vf_supplier_funding_settings_provider_check;
ALTER TABLE vf_supplier_funding_settings
  ADD CONSTRAINT vf_supplier_funding_settings_provider_check
  CHECK (provider IN ('voidmob', 'herosms', 'grizzlysms', 'peakerr', 'justanotherpanel'));
