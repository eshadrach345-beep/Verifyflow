-- Turn on Row Level Security for the growth/referral/API-key/email tables that were created without it.
-- Public grants were already revoked in 034; the app connects as the table owner, so nothing changes for it.
ALTER TABLE IF EXISTS public.vf_analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_user_attribution ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_referrers ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_referral_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_referral_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_email_drips ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vf_email_prefs ENABLE ROW LEVEL SECURITY;
