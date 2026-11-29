-- Allow ordinary commercial invoices for a business configured as not VAT-registered.
ALTER TABLE vf_tax_invoices
  ALTER COLUMN supplier_tax_id DROP NOT NULL,
  ALTER COLUMN supplier_registration_number DROP NOT NULL;

ALTER TABLE vf_tax_invoices
  DROP CONSTRAINT IF EXISTS vf_tax_invoices_tax_treatment_check;

ALTER TABLE vf_tax_invoices
  ADD CONSTRAINT vf_tax_invoices_tax_treatment_check
  CHECK (tax_treatment IN ('standard_rated_ng','export_zero_rated_ng','not_vat_registered'));
