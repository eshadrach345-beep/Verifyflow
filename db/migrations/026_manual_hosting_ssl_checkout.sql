-- Permit paid, manually fulfilled hosting and SSL orders.
ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN (
    'herosms','voidmob','manual','peakerr','justanotherpanel','bitcall',
    'grizzlysms','fivesim','cloudzy','proxycheap','namesilo','openprovider'
  ));

-- These orders still use the regular verified-payment flow, but never invoke supplier auto-buy.
ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_product_type_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_product_type_check
  CHECK (product_type IN (
    'sms_otp','long_term_number','dedicated_number','esim','mobile_proxy',
    'smm_service','hlr_lookup','rdp_server','domain_registration',
    'business_email','domain_transfer','domain_renewal','manual_service'
  ));

ALTER TABLE vf_fulfilment_jobs DROP CONSTRAINT IF EXISTS vf_fulfilment_jobs_provider_check;
ALTER TABLE vf_fulfilment_jobs ADD CONSTRAINT vf_fulfilment_jobs_provider_check
  CHECK (provider IN (
    'voidmob','herosms','peakerr','justanotherpanel','bitcall','grizzlysms',
    'fivesim','cloudzy','proxycheap','openprovider','manual'
  ));
