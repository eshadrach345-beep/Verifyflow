-- A provider refund can arrive after a credited wallet deposit has been spent.
-- Permit the ledger to record the resulting negative balance as a recoverable
-- customer liability; wallet purchases already reject balances below the order
-- total. This keeps the refund reversal visible instead of silently losing it.
DO $$
DECLARE
  constraint_row RECORD;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.vf_wallet_accounts'::regclass
      AND contype = 'c'
      AND replace(replace(pg_get_constraintdef(oid), '(', ''), ')', '') ILIKE '%balance_minor >= 0%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.vf_wallet_accounts DROP CONSTRAINT %I',
      constraint_row.conname
    );
  END LOOP;
END $$;
