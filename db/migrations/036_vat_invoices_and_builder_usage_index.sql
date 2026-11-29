-- Numbered tax invoices and an index for website-builder usage lookups.
CREATE SEQUENCE IF NOT EXISTS vf_tax_invoice_number_seq AS BIGINT START WITH 1;

CREATE TABLE IF NOT EXISTS vf_tax_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES vf_orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  supplier_name TEXT NOT NULL,
  supplier_address TEXT NOT NULL,
  supplier_tax_id TEXT NOT NULL,
  supplier_registration_number TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  billing_country TEXT NOT NULL,
  tax_country CHAR(2) NOT NULL DEFAULT 'NG' CHECK (tax_country = 'NG'),
  tax_treatment TEXT NOT NULL CHECK (tax_treatment IN ('standard_rated_ng','export_zero_rated_ng')),
  currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  subtotal_minor BIGINT NOT NULL CHECK (subtotal_minor > 0),
  vat_rate NUMERIC(8,6) NOT NULL CHECK (vat_rate >= 0 AND vat_rate <= 1),
  vat_minor BIGINT NOT NULL CHECK (vat_minor >= 0),
  total_minor BIGINT NOT NULL CHECK (total_minor = subtotal_minor + vat_minor),
  export_service_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS vf_tax_invoices_user_issued_idx
  ON vf_tax_invoices(user_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS vf_website_builder_usage_project_idx
  ON vf_website_builder_usage(project_id) WHERE project_id IS NOT NULL;

ALTER TABLE vf_tax_invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE vf_tax_invoices FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON SEQUENCE vf_tax_invoice_number_seq FROM PUBLIC, anon, authenticated;
