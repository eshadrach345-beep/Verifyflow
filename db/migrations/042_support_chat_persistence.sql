-- Support chats stay open until the customer ends them, also after logging out:
-- a conversation can be found by the browser's support token, and guests can chat.
-- Applied on first use in Production by lib/support-schema.js (the deploy step does not run migrations).
ALTER TABLE public.vf_support_conversations ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.vf_support_conversations ADD COLUMN IF NOT EXISTS client_token_hash TEXT;
ALTER TABLE public.vf_support_conversations ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS vf_support_conversations_token_idx
  ON public.vf_support_conversations(client_token_hash) WHERE client_token_hash IS NOT NULL;
