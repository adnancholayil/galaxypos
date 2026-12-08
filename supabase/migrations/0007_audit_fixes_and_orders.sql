-- GALAXY MOBILES POS — 0007_audit_fixes_and_orders.sql
-- Safe, additive, backward-compatible migration for Orders/To-Do tracking,
-- dynamic Brands/Models/Subcategory catalog options, and transactional indexes.

-- 1. Shop Orders / To-Do table (7-day order history support)
CREATE TABLE IF NOT EXISTS public.shop_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  customer_name TEXT DEFAULT '',
  customer_phone TEXT DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ordered')),
  ordered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_orders_shop_status
  ON public.shop_orders(shop_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_orders_ordered_at
  ON public.shop_orders(shop_id, ordered_at)
  WHERE status = 'ordered';

ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.shop_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shop_orders TO service_role;

-- 2. Dynamic Catalog Options (Brands, Models, Accessory Types)
CREATE TABLE IF NOT EXISTS public.catalog_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  option_type TEXT NOT NULL CHECK (option_type IN ('brand', 'model', 'accessory_type')),
  name TEXT NOT NULL,
  parent_brand TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, option_type, name)
);

CREATE INDEX IF NOT EXISTS idx_catalog_options_shop_type
  ON public.catalog_options(shop_id, option_type, is_active, name);

ALTER TABLE public.catalog_options ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.catalog_options FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.catalog_options TO service_role;

-- 3. Safely backfill initial Brands, Models & Subcategories from existing products
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'brand'
  ) THEN
    INSERT INTO public.catalog_options (shop_id, option_type, name, parent_brand)
    SELECT DISTINCT p.shop_id, 'brand', TRIM(p.brand), ''
    FROM public.products p
    WHERE TRIM(COALESCE(p.brand, '')) <> ''
    ON CONFLICT (shop_id, option_type, name) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'model'
  ) THEN
    INSERT INTO public.catalog_options (shop_id, option_type, name, parent_brand)
    SELECT DISTINCT p.shop_id, 'model', TRIM(p.model), TRIM(COALESCE(p.brand, ''))
    FROM public.products p
    WHERE TRIM(COALESCE(p.model, '')) <> ''
    ON CONFLICT (shop_id, option_type, name) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'subcategory'
  ) THEN
    INSERT INTO public.catalog_options (shop_id, option_type, name, parent_brand)
    SELECT DISTINCT p.shop_id, 'accessory_type', TRIM(p.subcategory), ''
    FROM public.products p
    WHERE TRIM(COALESCE(p.subcategory, '')) <> ''
    ON CONFLICT (shop_id, option_type, name) DO NOTHING;
  END IF;
END $$;
