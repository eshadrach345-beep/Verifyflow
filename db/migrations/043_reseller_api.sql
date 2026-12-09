-- Reseller API (standard SMM panel "API v2"): per-user API keys and short numeric IDs for services and orders.
-- Applied on first use in Production by lib/reseller-schema.js.
CREATE TABLE IF NOT EXISTS public.vf_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.vf_users(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  key_hint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS vf_api_keys_user_idx ON public.vf_api_keys(user_id) WHERE revoked_at IS NULL;
ALTER TABLE public.vf_smm_products ADD COLUMN IF NOT EXISTS public_id BIGSERIAL;
CREATE UNIQUE INDEX IF NOT EXISTS vf_smm_products_public_id_idx ON public.vf_smm_products(public_id);
ALTER TABLE public.vf_orders ADD COLUMN IF NOT EXISTS public_id BIGSERIAL;
CREATE UNIQUE INDEX IF NOT EXISTS vf_orders_public_id_idx ON public.vf_orders(public_id);
