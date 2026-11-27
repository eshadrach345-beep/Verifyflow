-- Existing domains do not have a VerifyFlow domain-registration order.
-- Keep the ownership relationship nullable; external domains are verified by DNS TXT.
ALTER TABLE public.vf_business_email_subscriptions
  ALTER COLUMN domain_order_id DROP NOT NULL;
