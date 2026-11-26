-- Support domain-order ownership joins and cleanup without scanning the subscription table.
CREATE INDEX IF NOT EXISTS vf_business_email_subscriptions_domain_order_idx
  ON public.vf_business_email_subscriptions (domain_order_id);
