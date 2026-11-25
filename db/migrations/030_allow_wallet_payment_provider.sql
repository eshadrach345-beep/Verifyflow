-- Wallet-funded orders record their payment method as "wallet".
-- Preserve all existing external payment providers while allowing this
-- first-party payment source in the payment record.
ALTER TABLE public.vf_payments
  DROP CONSTRAINT IF EXISTS vf_payments_provider_check;

ALTER TABLE public.vf_payments
  ADD CONSTRAINT vf_payments_provider_check
  CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'wallet'));
