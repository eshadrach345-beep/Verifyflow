-- Remove redundant wallet indexes and index the support-message user foreign key.
DROP INDEX IF EXISTS public.vf_wallet_topups_payment_reference_repair_uidx;
DROP INDEX IF EXISTS public.vf_wallet_topups_user_history_repair_idx;
DROP INDEX IF EXISTS public.vf_wallet_transactions_history_repair_idx;
DROP INDEX IF EXISTS public.vf_wallet_transactions_reference_repair_uidx;

CREATE INDEX IF NOT EXISTS vf_support_messages_sender_user_id_idx
  ON public.vf_support_messages (sender_user_id);
