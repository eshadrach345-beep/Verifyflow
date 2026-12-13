-- Website Builder v2: uploaded media (logos, site photos, style references),
-- storefront orders, form submissions (leads, bookings, applications) and
-- shipment tracking for logistics websites.
-- Also applied on first use by lib/site-schema.js, so either path is safe.
CREATE TABLE IF NOT EXISTS public.vf_site_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.vf_users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.vf_website_builder_projects(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('logo','photo','reference','product')),
  mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 4000),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 4000),
  bytes BYTEA NOT NULL,
  thumb BYTEA,
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 2000000),
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 200),
  ai_caption TEXT NOT NULL DEFAULT '' CHECK (char_length(ai_caption) <= 300),
  ai_use TEXT NOT NULL DEFAULT '' CHECK (char_length(ai_use) <= 40),
  colors TEXT NOT NULL DEFAULT '' CHECK (char_length(colors) <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_site_media_project_idx ON public.vf_site_media(project_id, role, created_at);
CREATE INDEX IF NOT EXISTS vf_site_media_user_idx ON public.vf_site_media(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.vf_site_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.vf_website_builder_projects(id) ON DELETE CASCADE,
  order_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','paid','shipped','delivered','cancelled')),
  channel TEXT NOT NULL DEFAULT 'website' CHECK (channel IN ('website','whatsapp','telegram')),
  currency CHAR(3) NOT NULL,
  subtotal_minor BIGINT NOT NULL CHECK (subtotal_minor >= 0),
  delivery_minor BIGINT NOT NULL DEFAULT 0 CHECK (delivery_minor >= 0),
  total_minor BIGINT NOT NULL CHECK (total_minor >= 0),
  payment_method TEXT NOT NULL DEFAULT '' CHECK (char_length(payment_method) <= 40),
  customer JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vf_site_orders_number_uq UNIQUE (project_id, order_number)
);
CREATE INDEX IF NOT EXISTS vf_site_orders_project_idx ON public.vf_site_orders(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.vf_site_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.vf_website_builder_projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('contact','quote','booking','application','newsletter','reservation')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','done')),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_site_entries_project_idx ON public.vf_site_entries(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.vf_site_shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.vf_website_builder_projects(id) ON DELETE CASCADE,
  tracking_number TEXT NOT NULL CHECK (tracking_number ~ '^[A-Z0-9-]{4,40}$'),
  origin TEXT NOT NULL DEFAULT '' CHECK (char_length(origin) <= 120),
  destination TEXT NOT NULL DEFAULT '' CHECK (char_length(destination) <= 120),
  service TEXT NOT NULL DEFAULT '' CHECK (char_length(service) <= 80),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','in_transit','arrived','out_for_delivery','delivered','on_hold','returned')),
  eta DATE,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vf_site_shipments_number_uq UNIQUE (project_id, tracking_number)
);

-- Plans: Unlimited plan and 1/3/6/12/24-month terms.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'vf_website_builder_subscriptions_plan_code_check'
      AND pg_get_constraintdef(oid) LIKE '%unlimited%'
  ) THEN
    ALTER TABLE public.vf_website_builder_subscriptions DROP CONSTRAINT IF EXISTS vf_website_builder_subscriptions_plan_code_check;
    ALTER TABLE public.vf_website_builder_subscriptions ADD CONSTRAINT vf_website_builder_subscriptions_plan_code_check CHECK (plan_code IN ('starter','pro','business','unlimited'));
  END IF;
END $$;
ALTER TABLE public.vf_website_builder_subscriptions ADD COLUMN IF NOT EXISTS term_months INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.vf_site_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vf_site_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vf_site_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vf_site_shipments ENABLE ROW LEVEL SECURITY;
