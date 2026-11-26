-- Monnify was retired. Keep only the actively supported payment providers.
-- Fail closed rather than rewriting or deleting any historical payment attribution.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.vf_payments WHERE provider = 'monnify') THEN
    RAISE EXCEPTION 'Cannot retire Monnify: vf_payments still contains historical Monnify rows. Reconcile them first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vf_wallet_topups WHERE provider = 'monnify') THEN
    RAISE EXCEPTION 'Cannot retire Monnify: vf_wallet_topups still contains historical Monnify rows. Reconcile them first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vf_payment_webhook_events WHERE provider = 'monnify') THEN
    RAISE EXCEPTION 'Cannot retire Monnify: vf_payment_webhook_events still contains historical Monnify rows. Reconcile them first.';
  END IF;
END $$;

ALTER TABLE public.vf_payments DROP CONSTRAINT IF EXISTS vf_payments_provider_check;
ALTER TABLE public.vf_payments
  ADD CONSTRAINT vf_payments_provider_check
  CHECK (provider IN ('squad', 'nowpayments', 'wallet'));
ALTER TABLE public.vf_payments ALTER COLUMN provider DROP DEFAULT;

ALTER TABLE public.vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_provider_check;
ALTER TABLE public.vf_wallet_topups
  ADD CONSTRAINT vf_wallet_topups_provider_check
  CHECK (provider IN ('squad', 'nowpayments'));
ALTER TABLE public.vf_wallet_topups ALTER COLUMN provider DROP DEFAULT;

ALTER TABLE public.vf_payment_webhook_events DROP CONSTRAINT IF EXISTS vf_payment_webhook_events_provider_check;
ALTER TABLE public.vf_payment_webhook_events
  ADD CONSTRAINT vf_payment_webhook_events_provider_check
  CHECK (provider IN ('squad', 'nowpayments'));
ALTER TABLE public.vf_payment_webhook_events ALTER COLUMN provider DROP DEFAULT;
