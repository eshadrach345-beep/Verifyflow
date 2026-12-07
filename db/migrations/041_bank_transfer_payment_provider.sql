-- Direct bank transfer into VerifyFlow's own account becomes a wallet top-up provider ('banktransfer').
-- Applied on first use in Production by lib/bank-transfer-schema.js (the deploy step does not run migrations).
ALTER TABLE public.vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_provider_check;
ALTER TABLE public.vf_wallet_topups
  ADD CONSTRAINT vf_wallet_topups_provider_check
  CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'flutterwave', 'zenithpay', 'banktransfer'));
