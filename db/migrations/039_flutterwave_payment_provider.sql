-- Flutterwave becomes a wallet top-up provider next to Squad and NOWPayments.
-- Applied on first use in Production by lib/flutterwave-schema.js (the deploy step does not run migrations).
ALTER TABLE public.vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_provider_check;
ALTER TABLE public.vf_wallet_topups
  ADD CONSTRAINT vf_wallet_topups_provider_check
  CHECK (provider IN ('squad', 'nowpayments', 'flutterwave'));

ALTER TABLE public.vf_payment_webhook_events DROP CONSTRAINT IF EXISTS vf_payment_webhook_events_provider_check;
ALTER TABLE public.vf_payment_webhook_events
  ADD CONSTRAINT vf_payment_webhook_events_provider_check
  CHECK (provider IN ('squad', 'nowpayments', 'flutterwave'));
