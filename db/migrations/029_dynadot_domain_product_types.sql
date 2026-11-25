-- Add Dynadot domain commerce product types without changing existing orders.
-- The existing CHECK constraint currently rejects domain_registration,
-- domain_transfer and domain_renewal, so Dynadot orders cannot be persisted.
ALTER TABLE public.vf_orders
  DROP CONSTRAINT IF EXISTS vf_orders_product_type_check;

ALTER TABLE public.vf_orders
  ADD CONSTRAINT vf_orders_product_type_check
  CHECK (product_type IN (
    'sms_otp',
    'long_term_number',
    'dedicated_number',
    'esim',
    'mobile_proxy',
    'smm_service',
    'hlr_lookup',
    'rdp_server',
    'business_email',
    'manual_service',
    'domain_registration',
    'domain_transfer',
    'domain_renewal'
  ));

-- Webhook rows are written only by the server using the service role.
-- RLS prevents accidental exposure through public/anon database access.
ALTER TABLE public.vf_dynadot_webhook_events ENABLE ROW LEVEL SECURITY;
