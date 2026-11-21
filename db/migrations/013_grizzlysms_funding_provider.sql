-- Keep supplier funding guidance compatible whether migration 012 was already applied or not.
CREATE TABLE IF NOT EXISTS vf_supplier_funding_settings (
  provider TEXT PRIMARY KEY CHECK (provider IN ('voidmob', 'herosms', 'grizzlysms', 'peakerr', 'justanotherpanel')),
  minimum_deposit_minor BIGINT CHECK (minimum_deposit_minor IS NULL OR minimum_deposit_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE vf_supplier_funding_settings
  DROP CONSTRAINT IF EXISTS vf_supplier_funding_settings_provider_check;
ALTER TABLE vf_supplier_funding_settings
  ADD CONSTRAINT vf_supplier_funding_settings_provider_check
  CHECK (provider IN ('voidmob', 'herosms', 'grizzlysms', 'peakerr', 'justanotherpanel'));
