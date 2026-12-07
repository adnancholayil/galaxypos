-- ============================================================================
-- GALAXY MOBILES – COMPLETE POS, INVENTORY & SHOP MANAGEMENT SYSTEM
-- Migration 0006: Variants, IMEI/Serial Registry, Stock Locations & Transfers,
--                 Daily Cash Closing, Repair Parts Deduction, Split Payments,
--                 and Complete Atomic RPCs (100% Additive & Non-Destructive)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Stock Locations & Location Stock Tracking
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (shop_id, name)
);

CREATE INDEX IF NOT EXISTS idx_stock_locations_shop_active
  ON public.stock_locations(shop_id, is_active, name);

DROP TRIGGER IF EXISTS trg_stock_locations_updated_at ON public.stock_locations;
CREATE TRIGGER trg_stock_locations_updated_at
  BEFORE UPDATE ON public.stock_locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.stock_locations ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 2. Suppliers Additive Columns (Company Name & GSTIN)
-- ----------------------------------------------------------------------------
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS company_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gstin TEXT NOT NULL DEFAULT '';

-- ----------------------------------------------------------------------------
-- 3. Products Additive Columns & Product Variants (With Quality Levels)
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS subcategory TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS default_location_id UUID REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_variants BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_name TEXT NOT NULL,
  quality_level TEXT NOT NULL DEFAULT 'standard' CHECK (quality_level IN ('basic', 'standard', 'premium')),
  sku TEXT NOT NULL,
  barcode TEXT NOT NULL DEFAULT '',
  purchase_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (purchase_price >= 0),
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (selling_price >= 0),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_stock_level INTEGER NOT NULL DEFAULT 3 CHECK (min_stock_level >= 0),
  location_id UUID REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (shop_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product
  ON public.product_variants(shop_id, product_id, is_active);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_barcode_unique
  ON public.product_variants(shop_id, barcode)
  WHERE barcode <> '';

DROP TRIGGER IF EXISTS trg_product_variants_updated_at ON public.product_variants;
CREATE TRIGGER trg_product_variants_updated_at
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 4. Location-Wise Stock & Inter-Location Transfers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.location_stock (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_location_stock_unique_prod
  ON public.location_stock(shop_id, location_id, product_id)
  WHERE variant_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_location_stock_unique_var
  ON public.location_stock(shop_id, location_id, product_id, variant_id)
  WHERE variant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_location_stock_lookup
  ON public.location_stock(shop_id, product_id, location_id);

DROP TRIGGER IF EXISTS trg_location_stock_updated_at ON public.location_stock;
CREATE TRIGGER trg_location_stock_updated_at
  BEFORE UPDATE ON public.location_stock
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.location_stock ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  from_location_id UUID NOT NULL REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  to_location_id UUID NOT NULL REFERENCES public.stock_locations(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  reason TEXT NOT NULL DEFAULT 'Location transfer',
  transferred_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CHECK (from_location_id <> to_location_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_shop_date
  ON public.stock_transfers(shop_id, transferred_at DESC);

ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 5. IMEI & Serial Number Registry (Per-Device Unit Tracking)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_imeis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  imei_1 TEXT NOT NULL,
  imei_2 TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  purchase_id UUID REFERENCES public.purchases(id) ON DELETE SET NULL,
  purchase_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (purchase_price >= 0),
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (selling_price >= 0),
  warranty_months INTEGER NOT NULL DEFAULT 12 CHECK (warranty_months >= 0),
  warranty_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold', 'returned', 'damaged', 'reserved')),
  location_id UUID REFERENCES public.stock_locations(id) ON DELETE SET NULL,
  sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (shop_id, imei_1)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_imeis_imei2_unique
  ON public.product_imeis(shop_id, imei_2)
  WHERE imei_2 <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_imeis_serial_unique
  ON public.product_imeis(shop_id, serial_number)
  WHERE serial_number <> '';

CREATE INDEX IF NOT EXISTS idx_product_imeis_product_status
  ON public.product_imeis(shop_id, product_id, status);

DROP TRIGGER IF EXISTS trg_product_imeis_updated_at ON public.product_imeis;
CREATE TRIGGER trg_product_imeis_updated_at
  BEFORE UPDATE ON public.product_imeis
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.product_imeis ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 6. Additive Columns for Sales, Purchases, Returns, Stock Movements & Services
-- ----------------------------------------------------------------------------
ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS imei_id UUID REFERENCES public.product_imeis(id) ON DELETE SET NULL;

ALTER TABLE public.purchase_items
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_name TEXT NOT NULL DEFAULT '';

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES public.stock_locations(id) ON DELETE SET NULL;

ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS stock_movements_movement_type_check;
ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_movement_type_check
  CHECK (movement_type IN (
    'initial', 'purchase', 'sale', 'adjustment_in', 'adjustment_out',
    'sale_reversal', 'transfer_in', 'transfer_out', 'damaged_return', 'repair_part'
  ));

ALTER TABLE public.sales_returns
  ADD COLUMN IF NOT EXISTS condition_status TEXT NOT NULL DEFAULT 'sellable'
  CHECK (condition_status IN ('sellable', 'damaged'));

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS service_type TEXT NOT NULL DEFAULT 'repair',
  ADD COLUMN IF NOT EXISTS quality_variant TEXT NOT NULL DEFAULT 'Standard',
  ADD COLUMN IF NOT EXISTS parts_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (parts_cost >= 0),
  ADD COLUMN IF NOT EXISTS labour_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (labour_cost >= 0),
  ADD COLUMN IF NOT EXISTS estimated_minutes INTEGER NOT NULL DEFAULT 60 CHECK (estimated_minutes >= 0),
  ADD COLUMN IF NOT EXISTS warranty_months INTEGER NOT NULL DEFAULT 0 CHECK (warranty_months >= 0);

ALTER TABLE public.service_records
  ADD COLUMN IF NOT EXISTS device_condition TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS accessories_received TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS estimated_delivery_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS parts_deducted BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.service_records DROP CONSTRAINT IF EXISTS service_records_status_check;
ALTER TABLE public.service_records
  ADD CONSTRAINT service_records_status_check
  CHECK (status IN (
    'pending', 'diagnosing', 'waiting_for_parts', 'in_progress', 'completed', 'delivered', 'cancelled'
  ));

-- ----------------------------------------------------------------------------
-- 7. Daily Cash Closing Register (With Unique Business Date Constraint)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_cash_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  opening_cash NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_sales NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  upi_sales NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  card_sales NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  bank_transfer_sales NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  other_sales NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_expenses NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_refunds NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_dues_collected NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_paid_suppliers NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  expected_cash NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  actual_cash NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  difference NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  notes TEXT NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (shop_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_cash_closings_shop_date
  ON public.daily_cash_closings(shop_id, business_date DESC);

ALTER TABLE public.daily_cash_closings ENABLE ROW LEVEL SECURITY;

-- Allow authenticated owner/server queries safely (RLS stays enabled; server routes use service_role)
-- Seed default physical locations and missing default categories for existing shop (non-destructive)
DO $$
DECLARE
  v_shop_id UUID;
BEGIN
  FOR v_shop_id IN SELECT id FROM public.shops LOOP
    INSERT INTO public.stock_locations (shop_id, name, code, description)
    VALUES
      (v_shop_id, 'Counter 1', 'CNT-1', 'Front primary sales billing counter'),
      (v_shop_id, 'Counter 2', 'CNT-2', 'Secondary counter & accessories checkout'),
      (v_shop_id, 'Display Shelf', 'DISP', 'Showcase mobile & flagship display cabinet'),
      (v_shop_id, 'Rack 1', 'RCK-1', 'Tempered glass & back cover rack 1'),
      (v_shop_id, 'Rack 2', 'RCK-2', 'Chargers, cables & audio rack 2'),
      (v_shop_id, 'Back Storage', 'STOR', 'Main backroom boxed inventory'),
      (v_shop_id, 'Repair Section', 'REP', 'Mobile repair bench & spare parts tray')
    ON CONFLICT (shop_id, name) DO NOTHING;

    INSERT INTO public.product_categories (shop_id, name, description)
    VALUES
      (v_shop_id, 'Smartphones', 'Smartphones and flagship handsets'),
      (v_shop_id, 'Feature Phones', 'Basic keypad & feature mobile phones'),
      (v_shop_id, 'Chargers', 'Wall adapters, fast chargers & car chargers'),
      (v_shop_id, 'Cables', 'USB-C, Lightning & Micro-USB charging cables'),
      (v_shop_id, 'Earphones', 'Wired earphones & headsets'),
      (v_shop_id, 'Bluetooth Devices', 'TWS earbuds, neckbands, speakers & smartwatches'),
      (v_shop_id, 'Tempered Glass', 'Clear, privacy, matte, UV & screen protectors'),
      (v_shop_id, 'Back Covers', 'Silicone, rugged, leather & designer cases'),
      (v_shop_id, 'Batteries', 'Original & replacement mobile batteries'),
      (v_shop_id, 'Displays', 'LCD, OLED & AMOLED replacement screens'),
      (v_shop_id, 'Spare Parts', 'Charging ports, flex cables, mics, speakers & cameras'),
      (v_shop_id, 'Other Accessories', 'Holders, OTG adapters, memory cards & cleaning kits')
    ON CONFLICT (shop_id, name) DO NOTHING;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Update ensure_single_shop_exists() to include Locations & All Categories
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_single_shop_exists()
RETURNS public.shops
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shop public.shops;
BEGIN
  SELECT * INTO v_shop FROM public.shops ORDER BY created_at ASC LIMIT 1;
  IF FOUND THEN
    RETURN v_shop;
  END IF;

  INSERT INTO public.shops (
    name, address, phone, email, currency, timezone, date_format, invoice_prefix, invoice_footer
  )
  VALUES (
    'GALAXY MOBILES',
    '',
    '',
    '',
    'INR',
    'Asia/Kolkata',
    'dd/MM/yyyy',
    'GM',
    'Thank you for shopping at Galaxy Mobiles!'
  )
  RETURNING * INTO v_shop;

  INSERT INTO public.product_categories (shop_id, name, description)
  VALUES
    (v_shop.id, 'Smartphones', 'Smartphones and flagship handsets'),
    (v_shop.id, 'Feature Phones', 'Basic keypad & feature mobile phones'),
    (v_shop.id, 'Chargers', 'Wall adapters, fast chargers & car chargers'),
    (v_shop.id, 'Cables', 'USB-C, Lightning & Micro-USB charging cables'),
    (v_shop.id, 'Earphones', 'Wired earphones & headsets'),
    (v_shop.id, 'Bluetooth Devices', 'TWS earbuds, neckbands, speakers & smartwatches'),
    (v_shop.id, 'Tempered Glass', 'Clear, privacy, matte, UV & screen protectors'),
    (v_shop.id, 'Back Covers', 'Silicone, rugged, leather & designer cases'),
    (v_shop.id, 'Batteries', 'Original & replacement mobile batteries'),
    (v_shop.id, 'Displays', 'LCD, OLED & AMOLED replacement screens'),
    (v_shop.id, 'Spare Parts', 'Charging ports, flex cables, mics, speakers & cameras'),
    (v_shop.id, 'Other Accessories', 'Holders, OTG adapters, memory cards & cleaning kits')
  ON CONFLICT (shop_id, name) DO NOTHING;

  INSERT INTO public.stock_locations (shop_id, name, code, description)
  VALUES
    (v_shop.id, 'Counter 1', 'CNT-1', 'Front primary sales billing counter'),
    (v_shop.id, 'Counter 2', 'CNT-2', 'Secondary counter & accessories checkout'),
    (v_shop.id, 'Display Shelf', 'DISP', 'Showcase mobile & flagship display cabinet'),
    (v_shop.id, 'Rack 1', 'RCK-1', 'Tempered glass & back cover rack 1'),
    (v_shop.id, 'Rack 2', 'RCK-2', 'Chargers, cables & audio rack 2'),
    (v_shop.id, 'Back Storage', 'STOR', 'Main backroom boxed inventory'),
    (v_shop.id, 'Repair Section', 'REP', 'Mobile repair bench & spare parts tray')
  ON CONFLICT (shop_id, name) DO NOTHING;

  INSERT INTO public.app_settings (shop_id, key, value)
  VALUES
    (v_shop.id, 'invoice', '{"show_gstin": false, "show_customer_address": true, "default_print_format": "a4", "default_tax_rate": 0, "terms": "Goods once sold will be covered as per brand/service warranty terms."}'::jsonb),
    (v_shop.id, 'notifications', '{"low_stock_alerts": true, "out_of_stock_alerts": true, "new_sale_alerts": true, "purchase_alerts": true}'::jsonb)
  ON CONFLICT (shop_id, key) DO NOTHING;

  INSERT INTO public.services (shop_id, name, category, service_type, quality_variant, parts_cost, labour_cost, service_charge, estimated_cost, estimated_minutes, warranty_months, description, is_active)
  VALUES
    (v_shop.id, 'Touch Glass Replacement', 'Display & Glass', 'repair', 'Original Grade', 250.00, 550.00, 800.00, 250.00, 60, 3, 'Front outer touch glass replacement', true),
    (v_shop.id, 'Display Replacement', 'Display & Glass', 'repair', 'OLED / Service Pack', 1400.00, 1100.00, 2500.00, 1400.00, 90, 6, 'Full LCD/OLED display assembly replacement', true),
    (v_shop.id, 'Charging Port Repair', 'Hardware Repair', 'repair', 'OEM Sub-Board', 150.00, 450.00, 600.00, 150.00, 45, 3, 'USB-C / Lightning charging board or port replacement', true),
    (v_shop.id, 'Battery Replacement', 'Power & Battery', 'repair', 'Original Cell', 600.00, 600.00, 1200.00, 600.00, 45, 6, 'Replacement battery with safety check', true),
    (v_shop.id, 'Software Service', 'Software', 'software', 'Standard', 0.00, 400.00, 400.00, 0.00, 30, 0, 'OS flashing, update, unlock, or data recovery', true);

  RETURN v_shop;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_single_shop_exists() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_single_shop_exists() TO service_role;

-- ----------------------------------------------------------------------------
-- 9. Upgrade POS Sale RPC (Variants, IMEI status='sold', Split Payments, Negative Stock Setting)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_create_sale(
  p_shop_id UUID,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_items JSONB,
  p_discount NUMERIC,
  p_tax_rate NUMERIC,
  p_payment_method TEXT,
  p_paid_amount NUMERIC,
  p_notes TEXT,
  p_idempotency_key TEXT,
  p_split_payments JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_sale public.sales;
  v_shop public.shops;
  v_allow_negative BOOLEAN := false;
  v_item JSONB;
  v_product public.products;
  v_variant public.product_variants;
  v_imei public.product_imeis;
  v_qty INTEGER;
  v_unit_price NUMERIC(12,2);
  v_unit_cost NUMERIC(12,2);
  v_item_discount NUMERIC(12,2);
  v_item_tax_rate NUMERIC(5,2);
  v_item_tax NUMERIC(12,2);
  v_line_base NUMERIC(12,2);
  v_line_total NUMERIC(12,2);
  v_line_cost NUMERIC(12,2);
  v_line_profit NUMERIC(12,2);
  v_subtotal NUMERIC(12,2) := 0.00;
  v_total_tax NUMERIC(12,2) := 0.00;
  v_total_cost NUMERIC(12,2) := 0.00;
  v_discount NUMERIC(12,2) := ROUND(GREATEST(COALESCE(p_discount, 0), 0)::NUMERIC, 2);
  v_global_tax_rate NUMERIC(5,2) := ROUND(GREATEST(COALESCE(p_tax_rate, 0), 0)::NUMERIC, 2);
  v_total_amount NUMERIC(12,2);
  v_paid NUMERIC(12,2) := 0.00;
  v_balance NUMERIC(12,2);
  v_payment_status TEXT;
  v_gross_profit NUMERIC(12,2);
  v_invoice_number TEXT;
  v_ist_date TEXT;
  v_seq INTEGER;
  v_sale public.sales;
  v_new_qty INTEGER;
  v_new_var_qty INTEGER;
  v_customer_id UUID := p_customer_id;
  v_items_out JSONB := '[]'::jsonb;
  v_pay JSONB;
  v_split_sum NUMERIC(12,2) := 0.00;
  v_variant_id UUID;
  v_imei_id UUID;
  v_variant_name TEXT;
  v_imei_str TEXT;
  v_serial_str TEXT;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Sale must contain at least one item';
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'other') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing_sale
    FROM public.sales
    WHERE shop_id = p_shop_id AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(si)), '[]'::jsonb) INTO v_items_out
      FROM public.sale_items si WHERE si.sale_id = v_existing_sale.id;
      RETURN jsonb_build_object('sale', to_jsonb(v_existing_sale), 'items', v_items_out, 'duplicate', true);
    END IF;
  END IF;

  SELECT * INTO v_shop FROM public.shops WHERE id = p_shop_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shop not found';
  END IF;

  SELECT COALESCE((value ->> 'allow_negative_stock')::BOOLEAN, false)
  INTO v_allow_negative
  FROM public.app_settings
  WHERE shop_id = p_shop_id AND key = 'features'
  LIMIT 1;

  IF v_customer_id IS NULL AND btrim(COALESCE(p_customer_name, '')) <> '' THEN
    IF btrim(COALESCE(p_customer_phone, '')) <> '' THEN
      SELECT id INTO v_customer_id
      FROM public.customers
      WHERE shop_id = p_shop_id AND phone = btrim(p_customer_phone)
      LIMIT 1;
    END IF;
    IF v_customer_id IS NULL THEN
      INSERT INTO public.customers (shop_id, name, phone)
      VALUES (p_shop_id, btrim(p_customer_name), COALESCE(btrim(p_customer_phone), ''))
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  -- Lock products & variants in deterministic order and verify stock
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items) AS value
    ORDER BY (value ->> 'product_id')
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found';
    END IF;

    v_variant_id := NULLIF(v_item ->> 'variant_id', '')::UUID;
    IF v_variant_id IS NOT NULL THEN
      SELECT * INTO v_variant
      FROM public.product_variants
      WHERE id = v_variant_id AND product_id = v_product.id AND shop_id = p_shop_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected variant not found for "%"', v_product.name;
      END IF;
      IF NOT v_allow_negative AND v_variant.quantity < v_qty THEN
        RAISE EXCEPTION 'Insufficient stock for "% (%)" . Available: %, Requested: %',
          v_product.name, v_variant.variant_name, v_variant.quantity, v_qty;
      END IF;
      v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_variant.selling_price), 2);
      v_unit_cost := v_variant.purchase_price;
    ELSE
      IF NOT v_allow_negative AND v_product.quantity < v_qty THEN
        RAISE EXCEPTION 'Insufficient stock for "%". Available: %, Requested: %', v_product.name, v_product.quantity, v_qty;
      END IF;
      v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_product.selling_price), 2);
      v_unit_cost := v_product.purchase_price;
    END IF;

    v_imei_id := NULLIF(v_item ->> 'imei_id', '')::UUID;
    IF v_imei_id IS NOT NULL THEN
      SELECT * INTO v_imei FROM public.product_imeis WHERE id = v_imei_id AND shop_id = p_shop_id FOR UPDATE;
      IF NOT FOUND OR v_imei.status <> 'available' THEN
        RAISE EXCEPTION 'Selected IMEI is no longer available for sale';
      END IF;
      IF v_imei.purchase_price > 0 THEN
        v_unit_cost := v_imei.purchase_price;
      END IF;
    END IF;

    v_item_discount := ROUND(GREATEST(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 0), 2);
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative';
    END IF;

    v_line_base := GREATEST((v_unit_price * v_qty) - v_item_discount, 0);
    v_item_tax_rate := ROUND(COALESCE((v_item ->> 'tax_rate')::NUMERIC, v_global_tax_rate), 2);
    v_item_tax := ROUND(v_line_base * (v_item_tax_rate / 100.0), 2);
    v_line_total := ROUND(v_line_base + v_item_tax, 2);
    v_line_cost := ROUND(v_unit_cost * v_qty, 2);

    v_subtotal := v_subtotal + v_line_base;
    v_total_tax := v_total_tax + v_item_tax;
    v_total_cost := v_total_cost + v_line_cost;
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'Invoice discount cannot exceed subtotal';
  END IF;

  v_total_amount := GREATEST(ROUND((v_subtotal - v_discount) + v_total_tax, 2), 0);

  IF p_split_payments IS NOT NULL AND jsonb_array_length(p_split_payments) > 0 THEN
    FOR v_pay IN SELECT value FROM jsonb_array_elements(p_split_payments) AS value LOOP
      v_split_sum := v_split_sum + ROUND(GREATEST(COALESCE((v_pay ->> 'amount')::NUMERIC, 0), 0), 2);
    END LOOP;
    v_paid := ROUND(LEAST(v_split_sum, v_total_amount), 2);
  ELSE
    v_paid := ROUND(LEAST(GREATEST(COALESCE(p_paid_amount, v_total_amount), 0), v_total_amount), 2);
  END IF;

  v_balance := ROUND(GREATEST(v_total_amount - v_paid, 0), 2);
  v_payment_status := CASE WHEN v_balance = 0 THEN 'paid' ELSE 'partial' END;
  v_gross_profit := ROUND((v_subtotal - v_discount) - v_total_cost, 2);

  v_ist_date := to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD');
  SELECT COUNT(*) + 1 INTO v_seq
  FROM public.sales
  WHERE shop_id = p_shop_id
    AND to_char(timezone('Asia/Kolkata', sale_date), 'YYYYMMDD') = v_ist_date;

  v_invoice_number := COALESCE(NULLIF(v_shop.invoice_prefix, ''), 'GM') || '-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  WHILE EXISTS (SELECT 1 FROM public.sales WHERE shop_id = p_shop_id AND invoice_number = v_invoice_number) LOOP
    v_seq := v_seq + 1;
    v_invoice_number := COALESCE(NULLIF(v_shop.invoice_prefix, ''), 'GM') || '-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  END LOOP;

  INSERT INTO public.sales (
    shop_id, customer_id, customer_name, customer_phone,
    invoice_number, sale_date, subtotal, discount, tax_amount, total_amount,
    paid_amount, balance_due, total_cost, gross_profit,
    payment_method, payment_status, status, notes, idempotency_key
  )
  VALUES (
    p_shop_id, v_customer_id, COALESCE(btrim(p_customer_name), ''), COALESCE(btrim(p_customer_phone), ''),
    v_invoice_number, timezone('utc', now()), v_subtotal, v_discount, v_total_tax, v_total_amount,
    v_paid, v_balance, v_total_cost, v_gross_profit,
    p_payment_method, v_payment_status, 'completed', COALESCE(p_notes, ''),
    NULLIF(btrim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_sale;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID FOR UPDATE;

    v_variant_id := NULLIF(v_item ->> 'variant_id', '')::UUID;
    v_variant_name := '';
    v_unit_cost := v_product.purchase_price;
    IF v_variant_id IS NOT NULL THEN
      SELECT * INTO v_variant FROM public.product_variants WHERE id = v_variant_id FOR UPDATE;
      v_variant_name := v_variant.variant_name || ' (' || initcap(v_variant.quality_level) || ')';
      v_unit_cost := v_variant.purchase_price;
      v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_variant.selling_price), 2);
      v_new_var_qty := GREATEST(v_variant.quantity - v_qty, 0);
      UPDATE public.product_variants SET quantity = v_new_var_qty WHERE id = v_variant.id;
    ELSE
      v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_product.selling_price), 2);
    END IF;

    v_imei_id := NULLIF(v_item ->> 'imei_id', '')::UUID;
    v_imei_str := COALESCE(NULLIF(btrim(v_item ->> 'imei_number'), ''), v_product.imei_number, '');
    v_serial_str := COALESCE(NULLIF(btrim(v_item ->> 'serial_number'), ''), v_product.serial_number, '');
    IF v_imei_id IS NOT NULL THEN
      SELECT * INTO v_imei FROM public.product_imeis WHERE id = v_imei_id FOR UPDATE;
      v_imei_str := v_imei.imei_1;
      v_serial_str := COALESCE(NULLIF(v_imei.serial_number, ''), v_serial_str);
      IF v_imei.purchase_price > 0 THEN
        v_unit_cost := v_imei.purchase_price;
      END IF;
      UPDATE public.product_imeis
      SET status = 'sold', sale_id = v_sale.id, customer_id = v_customer_id
      WHERE id = v_imei.id;
    END IF;

    v_item_discount := ROUND(GREATEST(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 0), 2);
    v_line_base := GREATEST((v_unit_price * v_qty) - v_item_discount, 0);
    v_item_tax_rate := ROUND(COALESCE((v_item ->> 'tax_rate')::NUMERIC, v_global_tax_rate), 2);
    v_item_tax := ROUND(v_line_base * (v_item_tax_rate / 100.0), 2);
    v_line_total := ROUND(v_line_base + v_item_tax, 2);
    v_line_cost := ROUND(v_unit_cost * v_qty, 2);
    v_line_profit := ROUND(v_line_base - v_line_cost, 2);

    INSERT INTO public.sale_items (
      shop_id, sale_id, product_id, variant_id, variant_name, imei_id,
      product_name, brand, model, sku,
      imei_number, serial_number, warranty_months,
      quantity, unit_price, unit_cost, discount, tax_rate, tax_amount, line_total, line_profit
    )
    VALUES (
      p_shop_id, v_sale.id, v_product.id, v_variant_id, v_variant_name, v_imei_id,
      CASE WHEN v_variant_name <> '' THEN v_product.name || ' - ' || v_variant_name ELSE v_product.name END,
      v_product.brand, v_product.model, COALESCE(v_variant.sku, v_product.sku),
      v_imei_str, v_serial_str,
      COALESCE((v_item ->> 'warranty_months')::INTEGER, v_product.warranty_months, 0),
      v_qty, v_unit_price, v_unit_cost, v_item_discount, v_item_tax_rate, v_item_tax, v_line_total, v_line_profit
    );

    v_new_qty := GREATEST(v_product.quantity - v_qty, 0);
    UPDATE public.products SET quantity = v_new_qty WHERE id = v_product.id;

    INSERT INTO public.stock_movements (
      shop_id, product_id, variant_id, movement_type, quantity_change,
      quantity_before, quantity_after, reference_type, reference_id, reason
    )
    VALUES (
      p_shop_id, v_product.id, v_variant_id, 'sale', -v_qty,
      v_product.quantity, v_new_qty, 'sale', v_sale.id,
      'POS Sale ' || v_invoice_number || CASE WHEN v_variant_name <> '' THEN ' [' || v_variant_name || ']' ELSE '' END
    );

    IF v_new_qty = 0 THEN
      INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
      VALUES (p_shop_id, 'out_of_stock', 'Out of Stock Alert', v_product.name || ' is now out of stock after sale ' || v_invoice_number || '.', 'error', 'products', v_product.id);
    ELSIF v_new_qty <= v_product.min_stock_level THEN
      INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
      VALUES (p_shop_id, 'low_stock', 'Low Stock Alert', v_product.name || ' has ' || v_new_qty || ' left (min: ' || v_product.min_stock_level || ').', 'warning', 'products', v_product.id);
    END IF;
  END LOOP;

  IF p_split_payments IS NOT NULL AND jsonb_array_length(p_split_payments) > 0 THEN
    FOR v_pay IN SELECT value FROM jsonb_array_elements(p_split_payments) AS value LOOP
      IF ROUND(COALESCE((v_pay ->> 'amount')::NUMERIC, 0), 2) > 0 THEN
        INSERT INTO public.payments (
          shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes
        )
        VALUES (
          p_shop_id, 'sale', v_sale.id,
          ROUND((v_pay ->> 'amount')::NUMERIC, 2),
          COALESCE(NULLIF(v_pay ->> 'method', ''), p_payment_method),
          v_payment_status, 'in',
          'Invoice ' || v_invoice_number || ' (Split)'
        );
      END IF;
    END LOOP;
  ELSIF v_paid > 0 THEN
    INSERT INTO public.payments (
      shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes
    )
    VALUES (
      p_shop_id, 'sale', v_sale.id, v_paid, p_payment_method, v_payment_status, 'in', 'Invoice ' || v_invoice_number
    );
  END IF;

  INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
  VALUES (p_shop_id, 'new_sale', 'New Sale Completed', 'Invoice ' || v_invoice_number || ' for ₹' || to_char(v_total_amount, 'FM999999990.00'), 'success', 'sales', v_sale.id);

  INSERT INTO public.audit_logs (shop_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, 'create_sale', 'sales', v_sale.id, jsonb_build_object('invoice_number', v_invoice_number, 'total_amount', v_total_amount, 'paid_amount', v_paid));

  SELECT COALESCE(jsonb_agg(to_jsonb(si)), '[]'::jsonb) INTO v_items_out
  FROM public.sale_items si WHERE si.sale_id = v_sale.id;

  RETURN jsonb_build_object('sale', to_jsonb(v_sale), 'items', v_items_out, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.pos_create_sale(UUID, UUID, TEXT, TEXT, JSONB, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_sale(UUID, UUID, TEXT, TEXT, JSONB, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT, JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 10. Atomic Stock Location Transfer RPC (Total Shop Stock Stays Constant)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_transfer_stock(
  p_shop_id UUID,
  p_product_id UUID,
  p_variant_id UUID,
  p_from_location_id UUID,
  p_to_location_id UUID,
  p_quantity INTEGER,
  p_reason TEXT
)
RETURNS public.stock_transfers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from_row public.location_stock;
  v_to_row public.location_stock;
  v_transfer public.stock_transfers;
  v_prod public.products;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be greater than zero';
  END IF;
  IF p_from_location_id = p_to_location_id THEN
    RAISE EXCEPTION 'Source and destination locations must be different';
  END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Transfer reason is required';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id AND shop_id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  IF p_variant_id IS NULL THEN
    SELECT * INTO v_from_row FROM public.location_stock
    WHERE shop_id = p_shop_id AND location_id = p_from_location_id AND product_id = p_product_id AND variant_id IS NULL
    FOR UPDATE;
  ELSE
    SELECT * INTO v_from_row FROM public.location_stock
    WHERE shop_id = p_shop_id AND location_id = p_from_location_id AND product_id = p_product_id AND variant_id = p_variant_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND OR v_from_row.quantity < p_quantity THEN
    RAISE EXCEPTION 'Insufficient quantity at source location for transfer';
  END IF;

  UPDATE public.location_stock
  SET quantity = v_from_row.quantity - p_quantity
  WHERE id = v_from_row.id;

  IF p_variant_id IS NULL THEN
    SELECT * INTO v_to_row FROM public.location_stock
    WHERE shop_id = p_shop_id AND location_id = p_to_location_id AND product_id = p_product_id AND variant_id IS NULL
    FOR UPDATE;
  ELSE
    SELECT * INTO v_to_row FROM public.location_stock
    WHERE shop_id = p_shop_id AND location_id = p_to_location_id AND product_id = p_product_id AND variant_id = p_variant_id
    FOR UPDATE;
  END IF;

  IF FOUND THEN
    UPDATE public.location_stock SET quantity = v_to_row.quantity + p_quantity WHERE id = v_to_row.id;
  ELSE
    INSERT INTO public.location_stock (shop_id, location_id, product_id, variant_id, quantity)
    VALUES (p_shop_id, p_to_location_id, p_product_id, p_variant_id, p_quantity);
  END IF;

  INSERT INTO public.stock_transfers (
    shop_id, product_id, variant_id, from_location_id, to_location_id, quantity, reason
  )
  VALUES (
    p_shop_id, p_product_id, p_variant_id, p_from_location_id, p_to_location_id, p_quantity, btrim(p_reason)
  )
  RETURNING * INTO v_transfer;

  -- Log movement records with total shop stock remaining unchanged
  INSERT INTO public.stock_movements (
    shop_id, product_id, variant_id, location_id, movement_type, quantity_change, quantity_before, quantity_after, reference_type, reference_id, reason
  )
  VALUES
    (p_shop_id, p_product_id, p_variant_id, p_from_location_id, 'transfer_out', -p_quantity, v_prod.quantity, v_prod.quantity, 'stock_transfer', v_transfer.id, 'Transfer Out: ' || btrim(p_reason)),
    (p_shop_id, p_product_id, p_variant_id, p_to_location_id, 'transfer_in', p_quantity, v_prod.quantity, v_prod.quantity, 'stock_transfer', v_transfer.id, 'Transfer In: ' || btrim(p_reason));

  RETURN v_transfer;
END;
$$;

REVOKE ALL ON FUNCTION public.pos_transfer_stock(UUID, UUID, UUID, UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_transfer_stock(UUID, UUID, UUID, UUID, UUID, INTEGER, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 11. Upgrade Sales Return RPC (Sellable vs Damaged Condition)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_create_return(
  p_shop_id UUID,
  p_sale_id UUID,
  p_items JSONB,
  p_reason TEXT,
  p_refund_method TEXT,
  p_restock BOOLEAN,
  p_notes TEXT,
  p_condition_status TEXT DEFAULT 'sellable'
)
RETURNS public.sales_returns
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale public.sales;
  v_item JSONB;
  v_product public.products;
  v_variant public.product_variants;
  v_qty INTEGER;
  v_refund NUMERIC(12,2) := 0.00;
  v_ist_date TEXT;
  v_seq INTEGER;
  v_ret_num TEXT;
  v_ret public.sales_returns;
  v_new_qty INTEGER;
  v_cond TEXT := CASE WHEN p_condition_status = 'damaged' THEN 'damaged' ELSE 'sellable' END;
  v_variant_id UUID;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Return must include at least one item';
  END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Return reason is required';
  END IF;

  IF p_sale_id IS NOT NULL THEN
    SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id AND shop_id = p_shop_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Returned item quantity must be positive';
    END IF;
    v_refund := v_refund + ROUND(v_qty * GREATEST(COALESCE((v_item ->> 'unit_price')::NUMERIC, 0), 0), 2);
  END LOOP;

  v_ist_date := to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD');
  SELECT COUNT(*) + 1 INTO v_seq FROM public.sales_returns WHERE shop_id = p_shop_id;
  v_ret_num := 'RET-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  WHILE EXISTS (SELECT 1 FROM public.sales_returns WHERE shop_id = p_shop_id AND return_number = v_ret_num) LOOP
    v_seq := v_seq + 1;
    v_ret_num := 'RET-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  END LOOP;

  INSERT INTO public.sales_returns (
    shop_id, sale_id, invoice_number, return_number,
    customer_name, customer_phone, reason, refund_amount, refund_method,
    restock_items, condition_status, items, notes
  )
  VALUES (
    p_shop_id, p_sale_id, COALESCE(v_sale.invoice_number, ''), v_ret_num,
    COALESCE(v_sale.customer_name, ''), COALESCE(v_sale.customer_phone, ''),
    btrim(p_reason), v_refund, COALESCE(p_refund_method, 'cash'),
    COALESCE(p_restock, true) AND (v_cond = 'sellable'), v_cond, p_items, COALESCE(p_notes, '')
  )
  RETURNING * INTO v_ret;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
    IF NULLIF(v_item ->> 'product_id', '') IS NOT NULL THEN
      v_qty := (v_item ->> 'quantity')::INTEGER;
      v_variant_id := NULLIF(v_item ->> 'variant_id', '')::UUID;
      SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id FOR UPDATE;
      IF FOUND THEN
        IF COALESCE(p_restock, true) AND v_cond = 'sellable' THEN
          v_new_qty := v_product.quantity + v_qty;
          UPDATE public.products SET quantity = v_new_qty WHERE id = v_product.id;
          IF v_variant_id IS NOT NULL THEN
            SELECT * INTO v_variant FROM public.product_variants WHERE id = v_variant_id FOR UPDATE;
            IF FOUND THEN
              UPDATE public.product_variants SET quantity = v_variant.quantity + v_qty WHERE id = v_variant.id;
            END IF;
          END IF;
          INSERT INTO public.stock_movements (
            shop_id, product_id, variant_id, movement_type, quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, reason
          )
          VALUES (
            p_shop_id, v_product.id, v_variant_id, 'sale_reversal', v_qty, v_product.quantity, v_new_qty,
            'sales_return', v_ret.id, 'Sales Return ' || v_ret_num || ': ' || btrim(p_reason)
          );
        ELSE
          -- Damaged / non-sellable return: log movement without increasing sellable stock
          INSERT INTO public.stock_movements (
            shop_id, product_id, variant_id, movement_type, quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, reason
          )
          VALUES (
            p_shop_id, v_product.id, v_variant_id, 'damaged_return', 0, v_product.quantity, v_product.quantity,
            'sales_return', v_ret.id, 'Damaged Return ' || v_ret_num || ' (' || v_qty || ' qty): ' || btrim(p_reason)
          );
        END IF;

        IF NULLIF(v_item ->> 'imei_id', '') IS NOT NULL THEN
          UPDATE public.product_imeis
          SET status = CASE WHEN v_cond = 'damaged' THEN 'damaged' ELSE 'available' END,
              sale_id = NULL
          WHERE id = (v_item ->> 'imei_id')::UUID AND shop_id = p_shop_id;
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF v_refund > 0 THEN
    INSERT INTO public.payments (
      shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes
    )
    VALUES (
      p_shop_id, 'sale_reversal', v_ret.id, v_refund, COALESCE(p_refund_method, 'cash'), 'refunded', 'out',
      'Return ' || v_ret_num || ': ' || btrim(p_reason)
    );
  END IF;

  IF p_sale_id IS NOT NULL AND v_sale.id IS NOT NULL AND v_refund >= v_sale.total_amount THEN
    UPDATE public.sales
    SET status = 'refunded', payment_status = 'refunded', reversal_reason = btrim(p_reason), reversed_at = timezone('utc', now())
    WHERE id = v_sale.id;
  END IF;

  RETURN v_ret;
END;
$$;

REVOKE ALL ON FUNCTION public.pos_create_return(UUID, UUID, JSONB, TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_return(UUID, UUID, JSONB, TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 12. Atomic Repair Parts Stock Deduction RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_deduct_repair_parts(
  p_shop_id UUID,
  p_job_id UUID
)
RETURNS public.service_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.service_records;
  v_part JSONB;
  v_prod public.products;
  v_var public.product_variants;
  v_prod_id UUID;
  v_var_id UUID;
  v_qty INTEGER;
  v_new_qty INTEGER;
BEGIN
  SELECT * INTO v_job FROM public.service_records WHERE id = p_job_id AND shop_id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Repair job not found';
  END IF;

  IF v_job.parts_deducted THEN
    RETURN v_job;
  END IF;

  FOR v_part IN SELECT value FROM jsonb_array_elements(COALESCE(v_job.parts_used, '[]'::jsonb)) AS value LOOP
    v_prod_id := NULLIF(v_part ->> 'product_id', '')::UUID;
    v_var_id := NULLIF(v_part ->> 'variant_id', '')::UUID;
    v_qty := GREATEST(COALESCE((v_part ->> 'qty')::INTEGER, 1), 1);

    IF v_prod_id IS NOT NULL THEN
      SELECT * INTO v_prod FROM public.products WHERE id = v_prod_id AND shop_id = p_shop_id FOR UPDATE;
      IF FOUND THEN
        IF v_prod.quantity < v_qty THEN
          RAISE EXCEPTION 'Insufficient spare part stock for "%". Available: %, Required: %', v_prod.name, v_prod.quantity, v_qty;
        END IF;
        v_new_qty := v_prod.quantity - v_qty;
        UPDATE public.products SET quantity = v_new_qty WHERE id = v_prod.id;

        IF v_var_id IS NOT NULL THEN
          SELECT * INTO v_var FROM public.product_variants WHERE id = v_var_id FOR UPDATE;
          IF FOUND THEN
            UPDATE public.product_variants SET quantity = GREATEST(v_var.quantity - v_qty, 0) WHERE id = v_var.id;
          END IF;
        END IF;

        INSERT INTO public.stock_movements (
          shop_id, product_id, variant_id, movement_type, quantity_change, quantity_before, quantity_after,
          reference_type, reference_id, reason
        )
        VALUES (
          p_shop_id, v_prod.id, v_var_id, 'repair_part', -v_qty, v_prod.quantity, v_new_qty,
          'service_record', v_job.id, 'Repair Part Used (' || COALESCE(NULLIF(v_job.job_number, ''), v_job.mobile_model) || ')'
        );
      END IF;
    END IF;
  END LOOP;

  UPDATE public.service_records SET parts_deducted = true WHERE id = v_job.id RETURNING * INTO v_job;
  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.pos_deduct_repair_parts(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_deduct_repair_parts(UUID, UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- 13. Daily Cash Closing RPC (Duplicate-Protected by Business Date)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_close_daily_cash(
  p_shop_id UUID,
  p_business_date DATE,
  p_opening_cash NUMERIC,
  p_actual_cash NUMERIC,
  p_notes TEXT
)
RETURNS public.daily_cash_closings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start_utc TIMESTAMPTZ := (p_business_date::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');
  v_end_utc TIMESTAMPTZ := ((p_business_date + 1)::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');
  v_opening NUMERIC(12,2) := ROUND(GREATEST(COALESCE(p_opening_cash, 0), 0), 2);
  v_actual NUMERIC(12,2) := ROUND(GREATEST(COALESCE(p_actual_cash, 0), 0), 2);
  v_cash_sales NUMERIC(12,2) := 0;
  v_upi_sales NUMERIC(12,2) := 0;
  v_card_sales NUMERIC(12,2) := 0;
  v_bank_sales NUMERIC(12,2) := 0;
  v_other_sales NUMERIC(12,2) := 0;
  v_cash_expenses NUMERIC(12,2) := 0;
  v_cash_refunds NUMERIC(12,2) := 0;
  v_cash_dues NUMERIC(12,2) := 0;
  v_cash_suppliers NUMERIC(12,2) := 0;
  v_expected NUMERIC(12,2) := 0;
  v_closing public.daily_cash_closings;
BEGIN
  IF EXISTS (SELECT 1 FROM public.daily_cash_closings WHERE shop_id = p_shop_id AND business_date = p_business_date) THEN
    RAISE EXCEPTION 'Daily cash closing already submitted for %', p_business_date;
  END IF;

  -- Cash & non-cash inflows strictly separated
  SELECT
    COALESCE(SUM(amount) FILTER (WHERE direction = 'in' AND payment_method = 'cash' AND notes NOT ILIKE 'Balance collection%'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'in' AND payment_method = 'upi'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'in' AND payment_method = 'card'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'in' AND payment_method = 'bank_transfer'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'in' AND payment_method = 'other'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'in' AND payment_method = 'cash' AND notes ILIKE 'Balance collection%'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'out' AND payment_method = 'cash' AND reference_type = 'sale_reversal'), 0),
    COALESCE(SUM(amount) FILTER (WHERE direction = 'out' AND payment_method = 'cash' AND reference_type = 'purchase'), 0)
  INTO v_cash_sales, v_upi_sales, v_card_sales, v_bank_sales, v_other_sales, v_cash_dues, v_cash_refunds, v_cash_suppliers
  FROM public.payments
  WHERE shop_id = p_shop_id AND paid_at >= v_start_utc AND paid_at < v_end_utc;

  SELECT COALESCE(SUM(amount), 0)
  INTO v_cash_expenses
  FROM public.expenses
  WHERE shop_id = p_shop_id AND payment_method = 'cash' AND expense_date >= v_start_utc AND expense_date < v_end_utc;

  v_expected := ROUND((v_opening + v_cash_sales + v_cash_dues) - (v_cash_expenses + v_cash_refunds + v_cash_suppliers), 2);

  INSERT INTO public.daily_cash_closings (
    shop_id, business_date, opening_cash, cash_sales, upi_sales, card_sales,
    bank_transfer_sales, other_sales, cash_expenses, cash_refunds,
    cash_dues_collected, cash_paid_suppliers, expected_cash, actual_cash, difference, notes
  )
  VALUES (
    p_shop_id, p_business_date, v_opening, v_cash_sales, v_upi_sales, v_card_sales,
    v_bank_sales, v_other_sales, v_cash_expenses, v_cash_refunds,
    v_cash_dues, v_cash_suppliers, v_expected, v_actual, ROUND(v_actual - v_expected, 2), COALESCE(btrim(p_notes), '')
  )
  RETURNING * INTO v_closing;

  RETURN v_closing;
END;
$$;

REVOKE ALL ON FUNCTION public.pos_close_daily_cash(UUID, DATE, NUMERIC, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_close_daily_cash(UUID, DATE, NUMERIC, NUMERIC, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 14. Extend pos_dashboard_metrics (Preserves all existing JSON keys!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_dashboard_metrics(
  p_shop_id UUID,
  p_ist_date DATE DEFAULT (timezone('Asia/Kolkata', now()))::DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start_utc TIMESTAMPTZ := (p_ist_date::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');
  v_end_utc TIMESTAMPTZ := ((p_ist_date + 1)::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');
  v_today_sales NUMERIC(12,2) := 0;
  v_today_profit NUMERIC(12,2) := 0;
  v_today_service_income NUMERIC(12,2) := 0;
  v_today_service_profit NUMERIC(12,2) := 0;
  v_today_expenses NUMERIC(12,2) := 0;
  v_today_txns INTEGER := 0;
  v_total_products INTEGER := 0;
  v_total_stock_value NUMERIC(12,2) := 0;
  v_low_stock_count INTEGER := 0;
  v_pending_repairs INTEGER := 0;
  v_cash_received NUMERIC(12,2) := 0;
  v_upi_received NUMERIC(12,2) := 0;
  v_card_bank_received NUMERIC(12,2) := 0;
  v_customer_outstanding NUMERIC(12,2) := 0;
  v_daily_closed BOOLEAN := false;
BEGIN
  SELECT COALESCE(SUM(total_amount), 0.00), COALESCE(SUM(gross_profit), 0.00), COUNT(*)
  INTO v_today_sales, v_today_profit, v_today_txns
  FROM public.sales
  WHERE shop_id = p_shop_id AND status = 'completed' AND sale_date >= v_start_utc AND sale_date < v_end_utc;

  SELECT COALESCE(SUM(service_charge), 0.00), COALESCE(SUM(service_charge - estimated_cost), 0.00)
  INTO v_today_service_income, v_today_service_profit
  FROM public.service_records
  WHERE shop_id = p_shop_id AND status IN ('completed', 'delivered') AND service_date >= v_start_utc AND service_date < v_end_utc;

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_today_expenses
  FROM public.expenses
  WHERE shop_id = p_shop_id AND expense_date >= v_start_utc AND expense_date < v_end_utc;

  SELECT
    COALESCE(SUM(amount) FILTER (WHERE payment_method = 'cash'), 0.00),
    COALESCE(SUM(amount) FILTER (WHERE payment_method = 'upi'), 0.00),
    COALESCE(SUM(amount) FILTER (WHERE payment_method IN ('card', 'bank_transfer')), 0.00)
  INTO v_cash_received, v_upi_received, v_card_bank_received
  FROM public.payments
  WHERE shop_id = p_shop_id AND direction = 'in' AND paid_at >= v_start_utc AND paid_at < v_end_utc;

  SELECT COALESCE(SUM(balance_due), 0.00)
  INTO v_customer_outstanding
  FROM public.sales
  WHERE shop_id = p_shop_id AND status = 'completed' AND balance_due > 0;

  SELECT COUNT(*), COALESCE(SUM(quantity * purchase_price), 0.00), COUNT(*) FILTER (WHERE quantity <= min_stock_level)
  INTO v_total_products, v_total_stock_value, v_low_stock_count
  FROM public.products
  WHERE shop_id = p_shop_id AND is_active = true;

  SELECT COUNT(*)
  INTO v_pending_repairs
  FROM public.service_records
  WHERE shop_id = p_shop_id AND status IN ('pending', 'diagnosing', 'waiting_for_parts', 'in_progress');

  SELECT EXISTS (
    SELECT 1 FROM public.daily_cash_closings WHERE shop_id = p_shop_id AND business_date = p_ist_date
  ) INTO v_daily_closed;

  RETURN jsonb_build_object(
    'today_sales', ROUND(v_today_sales + v_today_service_income, 2),
    'today_product_sales', v_today_sales,
    'today_service_income', v_today_service_income,
    'today_profit', ROUND((v_today_profit + v_today_service_profit) - v_today_expenses, 2),
    'today_expenses', v_today_expenses,
    'total_products', v_total_products,
    'total_stock_value', v_total_stock_value,
    'low_stock_count', v_low_stock_count,
    'pending_repairs', v_pending_repairs,
    'today_transactions', v_today_txns,
    'cash_received', v_cash_received,
    'upi_received', v_upi_received,
    'card_bank_received', v_card_bank_received,
    'customer_outstanding', v_customer_outstanding,
    'daily_closed', v_daily_closed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pos_dashboard_metrics(UUID, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_dashboard_metrics(UUID, DATE) TO service_role;
