-- ============================================================================
-- GALAXY MOBILES – SINGLE-SHOP POS REFACTOR
-- Migration 0004: Additive Mobile Shop Fields, Expenses, Returns, Exchanges &
--                 Server-Side Single-Shop RPCs (Non-Destructive)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Additive Mobile Inventory Columns on public.products
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_type TEXT NOT NULL DEFAULT 'smartphone',
  ADD COLUMN IF NOT EXISTS imei_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serial_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ram TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS storage TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS color TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS warranty_months INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS warranty_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00;

CREATE INDEX IF NOT EXISTS idx_products_imei ON public.products(shop_id, imei_number) WHERE imei_number <> '';
CREATE INDEX IF NOT EXISTS idx_products_serial ON public.products(shop_id, serial_number) WHERE serial_number <> '';

-- ----------------------------------------------------------------------------
-- 2. Additive POS Billing Columns on public.sales and public.sale_items
-- ----------------------------------------------------------------------------
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS balance_due NUMERIC(12,2) NOT NULL DEFAULT 0.00;

-- Backfill paid_amount for historical completed sales where paid_amount = 0 and total_amount > 0
UPDATE public.sales
SET paid_amount = total_amount,
    balance_due = 0.00
WHERE status = 'completed'
  AND payment_status = 'paid'
  AND paid_amount = 0.00
  AND total_amount > 0.00;

ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS imei_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serial_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS warranty_months INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;

-- ----------------------------------------------------------------------------
-- 3. Additive Repair & Service Tracking Columns on public.service_records
-- ----------------------------------------------------------------------------
ALTER TABLE public.service_records
  ADD COLUMN IF NOT EXISTS job_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS device_brand TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS imei_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS problem_description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS parts_used JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS technician_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 4. New Tables: Expenses, Sales Returns & Exchanges (RLS Enabled)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'General',
  title TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  expense_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_expenses_shop_date ON public.expenses(shop_id, expense_date DESC);

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL DEFAULT '',
  return_number TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  return_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  reason TEXT NOT NULL,
  refund_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (refund_amount >= 0),
  refund_method TEXT NOT NULL DEFAULT 'cash' CHECK (refund_method IN ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  restock_items BOOLEAN NOT NULL DEFAULT true,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (shop_id, return_number)
);

CREATE INDEX IF NOT EXISTS idx_sales_returns_shop_date ON public.sales_returns(shop_id, return_date DESC);

CREATE TABLE IF NOT EXISTS public.exchanges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  original_sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  exchange_number TEXT NOT NULL,
  exchange_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  returned_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  replacement_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  returned_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (returned_total >= 0),
  replacement_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (replacement_total >= 0),
  net_difference NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  restock_returned BOOLEAN NOT NULL DEFAULT true,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (shop_id, exchange_number)
);

CREATE INDEX IF NOT EXISTS idx_exchanges_shop_date ON public.exchanges(shop_id, exchange_date DESC);

-- Enable RLS on all new tables without creating public anonymous policies.
-- Server-side data access layer uses service_role on the trusted backend only.
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchanges ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 5. Single-Shop Initialization Helper (Non-destructive)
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
    (v_shop.id, 'Smartphones', 'New and featured mobile phones'),
    (v_shop.id, 'Accessories', 'Cases, tempered glass, cables, and chargers'),
    (v_shop.id, 'Audio & Wearables', 'Earbuds, headphones, smartwatches'),
    (v_shop.id, 'Spare Parts', 'Displays, batteries, charging ports, and internals')
  ON CONFLICT (shop_id, name) DO NOTHING;

  INSERT INTO public.app_settings (shop_id, key, value)
  VALUES
    (v_shop.id, 'invoice', '{"show_gstin": false, "show_customer_address": true, "default_print_format": "a4", "default_tax_rate": 0, "terms": "Goods once sold will be covered as per brand/service warranty terms."}'::jsonb),
    (v_shop.id, 'notifications', '{"low_stock_alerts": true, "out_of_stock_alerts": true, "new_sale_alerts": true, "purchase_alerts": true}'::jsonb)
  ON CONFLICT (shop_id, key) DO NOTHING;

  INSERT INTO public.services (shop_id, name, category, service_charge, estimated_cost, description, is_active)
  VALUES
    (v_shop.id, 'Touch Glass Replacement', 'Display & Glass', 800.00, 250.00, 'Front outer touch glass replacement', true),
    (v_shop.id, 'Display Replacement', 'Display & Glass', 2500.00, 1400.00, 'Full LCD/OLED display assembly replacement', true),
    (v_shop.id, 'Charging Port Repair', 'Hardware Repair', 600.00, 150.00, 'USB-C / Lightning charging board or port replacement', true),
    (v_shop.id, 'Battery Replacement', 'Power & Battery', 1200.00, 600.00, 'Replacement battery with safety check', true),
    (v_shop.id, 'Software Service', 'Software', 400.00, 0.00, 'OS flashing, update, unlock, or data recovery', true);

  RETURN v_shop;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_single_shop_exists() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_single_shop_exists() TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Server-Only Single-Shop POS Sale RPC (supports Tax, Partial Payment, IMEI)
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
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_sale public.sales;
  v_shop public.shops;
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_unit_price NUMERIC(12,2);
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
  v_paid NUMERIC(12,2);
  v_balance NUMERIC(12,2);
  v_payment_status TEXT;
  v_gross_profit NUMERIC(12,2);
  v_invoice_number TEXT;
  v_ist_date TEXT;
  v_seq INTEGER;
  v_sale public.sales;
  v_new_qty INTEGER;
  v_customer_id UUID := p_customer_id;
  v_items_out JSONB := '[]'::jsonb;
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

  -- Lock products in deterministic order and verify stock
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

    IF v_product.quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%". Available: %, Requested: %', v_product.name, v_product.quantity, v_qty;
    END IF;

    v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_product.selling_price), 2);
    v_item_discount := ROUND(GREATEST(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 0), 2);
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative';
    END IF;

    v_line_base := GREATEST((v_unit_price * v_qty) - v_item_discount, 0);
    v_item_tax_rate := ROUND(COALESCE((v_item ->> 'tax_rate')::NUMERIC, v_global_tax_rate), 2);
    v_item_tax := ROUND(v_line_base * (v_item_tax_rate / 100.0), 2);
    v_line_total := ROUND(v_line_base + v_item_tax, 2);
    v_line_cost := ROUND(v_product.purchase_price * v_qty, 2);

    v_subtotal := v_subtotal + v_line_base;
    v_total_tax := v_total_tax + v_item_tax;
    v_total_cost := v_total_cost + v_line_cost;
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'Invoice discount cannot exceed subtotal';
  END IF;

  -- Recompute tax if global invoice discount applied proportionally, or keep subtotal - discount + tax
  v_total_amount := GREATEST(ROUND((v_subtotal - v_discount) + v_total_tax, 2), 0);
  v_paid := ROUND(LEAST(GREATEST(COALESCE(p_paid_amount, v_total_amount), 0), v_total_amount), 2);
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

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID;

    v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_product.selling_price), 2);
    v_item_discount := ROUND(GREATEST(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 0), 2);
    v_line_base := GREATEST((v_unit_price * v_qty) - v_item_discount, 0);
    v_item_tax_rate := ROUND(COALESCE((v_item ->> 'tax_rate')::NUMERIC, v_global_tax_rate), 2);
    v_item_tax := ROUND(v_line_base * (v_item_tax_rate / 100.0), 2);
    v_line_total := ROUND(v_line_base + v_item_tax, 2);
    v_line_cost := ROUND(v_product.purchase_price * v_qty, 2);
    v_line_profit := ROUND(v_line_base - v_line_cost, 2);

    INSERT INTO public.sale_items (
      shop_id, sale_id, product_id, product_name, brand, model, sku,
      imei_number, serial_number, warranty_months,
      quantity, unit_price, unit_cost, discount, tax_rate, tax_amount, line_total, line_profit
    )
    VALUES (
      p_shop_id, v_sale.id, v_product.id, v_product.name, v_product.brand, v_product.model, v_product.sku,
      COALESCE(NULLIF(btrim(v_item ->> 'imei_number'), ''), v_product.imei_number, ''),
      COALESCE(NULLIF(btrim(v_item ->> 'serial_number'), ''), v_product.serial_number, ''),
      COALESCE((v_item ->> 'warranty_months')::INTEGER, v_product.warranty_months, 0),
      v_qty, v_unit_price, v_product.purchase_price, v_item_discount, v_item_tax_rate, v_item_tax, v_line_total, v_line_profit
    );

    v_new_qty := v_product.quantity - v_qty;

    UPDATE public.products
    SET quantity = v_new_qty
    WHERE id = v_product.id;

    INSERT INTO public.stock_movements (
      shop_id, product_id, movement_type, quantity_change,
      quantity_before, quantity_after, reference_type, reference_id, reason
    )
    VALUES (
      p_shop_id, v_product.id, 'sale', -v_qty,
      v_product.quantity, v_new_qty, 'sale', v_sale.id, 'POS Sale ' || v_invoice_number
    );

    IF v_new_qty = 0 THEN
      INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
      VALUES (p_shop_id, 'out_of_stock', 'Out of Stock Alert', v_product.name || ' is now out of stock after sale ' || v_invoice_number || '.', 'error', 'products', v_product.id);
    ELSIF v_new_qty <= v_product.min_stock_level THEN
      INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
      VALUES (p_shop_id, 'low_stock', 'Low Stock Alert', v_product.name || ' has ' || v_new_qty || ' left (min: ' || v_product.min_stock_level || ').', 'warning', 'products', v_product.id);
    END IF;
  END LOOP;

  IF v_paid > 0 THEN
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

REVOKE ALL ON FUNCTION public.pos_create_sale(UUID, UUID, TEXT, TEXT, JSONB, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_sale(UUID, UUID, TEXT, TEXT, JSONB, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Server-Only Stock Adjustment, Purchase, Return & Exchange RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_adjust_stock(
  p_shop_id UUID,
  p_product_id UUID,
  p_adjustment_type TEXT,
  p_quantity INTEGER,
  p_reason TEXT
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products;
  v_new_qty INTEGER;
  v_change INTEGER;
BEGIN
  IF p_adjustment_type NOT IN ('adjustment_in', 'adjustment_out') THEN
    RAISE EXCEPTION 'Invalid adjustment type';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Adjustment quantity must be greater than zero';
  END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'A reason is required for every stock adjustment';
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id AND shop_id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  v_change := CASE WHEN p_adjustment_type = 'adjustment_in' THEN p_quantity ELSE -p_quantity END;
  v_new_qty := v_product.quantity + v_change;
  IF v_new_qty < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for "%". Available: %, requested reduction: %', v_product.name, v_product.quantity, p_quantity;
  END IF;

  UPDATE public.products SET quantity = v_new_qty WHERE id = p_product_id RETURNING * INTO v_product;

  INSERT INTO public.stock_movements (
    shop_id, product_id, movement_type, quantity_change,
    quantity_before, quantity_after, reference_type, reference_id, reason
  )
  VALUES (
    p_shop_id, p_product_id, p_adjustment_type, v_change,
    v_new_qty - v_change, v_new_qty, 'manual', p_product_id, btrim(p_reason)
  );

  IF v_new_qty = 0 THEN
    INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
    VALUES (p_shop_id, 'out_of_stock', 'Out of Stock Alert', v_product.name || ' is now out of stock.', 'error', 'products', v_product.id);
  ELSIF v_new_qty <= v_product.min_stock_level THEN
    INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
    VALUES (p_shop_id, 'low_stock', 'Low Stock Alert', v_product.name || ' has only ' || v_new_qty || ' left (min: ' || v_product.min_stock_level || ').', 'warning', 'products', v_product.id);
  END IF;

  INSERT INTO public.audit_logs (shop_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, p_adjustment_type, 'products', p_product_id, jsonb_build_object('delta', v_change, 'new_qty', v_new_qty, 'reason', btrim(p_reason)));

  RETURN v_product;
END;
$$;

REVOKE ALL ON FUNCTION public.pos_adjust_stock(UUID, UUID, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_adjust_stock(UUID, UUID, TEXT, INTEGER, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.pos_create_purchase(
  p_shop_id UUID,
  p_supplier_id UUID,
  p_invoice_number TEXT,
  p_purchase_date TIMESTAMPTZ,
  p_items JSONB,
  p_discount NUMERIC,
  p_additional_charges NUMERIC,
  p_paid_amount NUMERIC,
  p_payment_status TEXT,
  p_payment_method TEXT,
  p_notes TEXT,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.purchases;
  v_supplier_name TEXT := '';
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_unit_cost NUMERIC(12,2);
  v_line_total NUMERIC(12,2);
  v_subtotal NUMERIC(12,2) := 0.00;
  v_discount NUMERIC(12,2) := ROUND(GREATEST(COALESCE(p_discount, 0), 0)::NUMERIC, 2);
  v_charges NUMERIC(12,2) := ROUND(GREATEST(COALESCE(p_additional_charges, 0), 0)::NUMERIC, 2);
  v_total NUMERIC(12,2);
  v_paid NUMERIC(12,2);
  v_purchase public.purchases;
  v_new_qty INTEGER;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Purchase must include at least one item';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.purchases WHERE shop_id = p_shop_id AND idempotency_key = p_idempotency_key LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('purchase', to_jsonb(v_existing), 'duplicate', true);
    END IF;
  END IF;

  IF p_supplier_id IS NOT NULL THEN
    SELECT name INTO v_supplier_name FROM public.suppliers WHERE id = p_supplier_id AND shop_id = p_shop_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_unit_cost := ROUND((v_item ->> 'unit_cost')::NUMERIC, 2);
    IF v_qty IS NULL OR v_qty <= 0 OR v_unit_cost IS NULL OR v_unit_cost < 0 THEN
      RAISE EXCEPTION 'Invalid purchase item quantity or cost';
    END IF;
    v_subtotal := v_subtotal + ROUND(v_qty * v_unit_cost, 2);
  END LOOP;

  v_total := GREATEST(ROUND(v_subtotal - v_discount + v_charges, 2), 0);
  v_paid := ROUND(LEAST(GREATEST(COALESCE(p_paid_amount, v_total), 0), v_total), 2);

  INSERT INTO public.purchases (
    shop_id, supplier_id, supplier_name, invoice_number, purchase_date,
    subtotal, discount, additional_charges, total_amount, paid_amount,
    payment_status, payment_method, notes, idempotency_key
  )
  VALUES (
    p_shop_id, p_supplier_id, COALESCE(v_supplier_name, ''),
    COALESCE(NULLIF(btrim(p_invoice_number), ''), 'PUR-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD-HH24MISS')),
    COALESCE(p_purchase_date, timezone('utc', now())),
    v_subtotal, v_discount, v_charges, v_total, v_paid,
    COALESCE(p_payment_status, 'paid'), COALESCE(p_payment_method, 'cash'),
    COALESCE(p_notes, ''), NULLIF(btrim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_purchase;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_unit_cost := ROUND((v_item ->> 'unit_cost')::NUMERIC, 2);
    v_line_total := ROUND(v_qty * v_unit_cost, 2);

    SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found';
    END IF;

    INSERT INTO public.purchase_items (shop_id, purchase_id, product_id, product_name, quantity, unit_cost, line_total)
    VALUES (p_shop_id, v_purchase.id, v_product.id, v_product.name, v_qty, v_unit_cost, v_line_total);

    v_new_qty := v_product.quantity + v_qty;
    UPDATE public.products SET quantity = v_new_qty, purchase_price = v_unit_cost WHERE id = v_product.id;

    INSERT INTO public.stock_movements (
      shop_id, product_id, movement_type, quantity_change, quantity_before, quantity_after, reference_type, reference_id, reason
    )
    VALUES (
      p_shop_id, v_product.id, 'purchase', v_qty, v_product.quantity, v_new_qty, 'purchase', v_purchase.id, 'Purchase ' || v_purchase.invoice_number
    );
  END LOOP;

  IF v_paid > 0 THEN
    INSERT INTO public.payments (shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes)
    VALUES (p_shop_id, 'purchase', v_purchase.id, v_paid, COALESCE(p_payment_method, 'cash'), COALESCE(p_payment_status, 'paid'), 'out', 'Purchase ' || v_purchase.invoice_number);
  END IF;

  INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id)
  VALUES (p_shop_id, 'new_purchase', 'Purchase Recorded', 'Purchase ' || v_purchase.invoice_number || ' added to stock (₹' || to_char(v_total, 'FM999999990.00') || ').', 'info', 'purchases', v_purchase.id);

  RETURN jsonb_build_object('purchase', to_jsonb(v_purchase), 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.pos_create_purchase(UUID, UUID, TEXT, TIMESTAMPTZ, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_purchase(UUID, UUID, TEXT, TIMESTAMPTZ, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.pos_create_return(
  p_shop_id UUID,
  p_sale_id UUID,
  p_items JSONB, -- [{"product_id": uuid, "product_name": text, "quantity": int, "unit_price": numeric}]
  p_reason TEXT,
  p_refund_method TEXT,
  p_restock BOOLEAN,
  p_notes TEXT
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
  v_qty INTEGER;
  v_refund NUMERIC(12,2) := 0.00;
  v_ist_date TEXT;
  v_seq INTEGER;
  v_ret_num TEXT;
  v_ret public.sales_returns;
  v_new_qty INTEGER;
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
    restock_items, items, notes
  )
  VALUES (
    p_shop_id, p_sale_id, COALESCE(v_sale.invoice_number, ''), v_ret_num,
    COALESCE(v_sale.customer_name, ''), COALESCE(v_sale.customer_phone, ''),
    btrim(p_reason), v_refund, COALESCE(p_refund_method, 'cash'),
    COALESCE(p_restock, true), p_items, COALESCE(p_notes, '')
  )
  RETURNING * INTO v_ret;

  IF COALESCE(p_restock, true) THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
      IF NULLIF(v_item ->> 'product_id', '') IS NOT NULL THEN
        v_qty := (v_item ->> 'quantity')::INTEGER;
        SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id FOR UPDATE;
        IF FOUND THEN
          v_new_qty := v_product.quantity + v_qty;
          UPDATE public.products SET quantity = v_new_qty WHERE id = v_product.id;
          INSERT INTO public.stock_movements (
            shop_id, product_id, movement_type, quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, reason
          )
          VALUES (
            p_shop_id, v_product.id, 'sale_reversal', v_qty, v_product.quantity, v_new_qty,
            'sales_return', v_ret.id, 'Sales Return ' || v_ret_num || ': ' || btrim(p_reason)
          );
        END IF;
      END IF;
    END LOOP;
  END IF;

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

REVOKE ALL ON FUNCTION public.pos_create_return(UUID, UUID, JSONB, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_return(UUID, UUID, JSONB, TEXT, TEXT, BOOLEAN, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.pos_create_exchange(
  p_shop_id UUID,
  p_original_sale_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_returned_items JSONB,    -- [{"product_id": uuid, "product_name": text, "quantity": int, "unit_price": numeric}]
  p_replacement_items JSONB, -- [{"product_id": uuid, "product_name": text, "quantity": int, "unit_price": numeric}]
  p_payment_method TEXT,
  p_restock_returned BOOLEAN,
  p_notes TEXT
)
RETURNS public.exchanges
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_new_qty INTEGER;
  v_returned_total NUMERIC(12,2) := 0.00;
  v_replacement_total NUMERIC(12,2) := 0.00;
  v_net NUMERIC(12,2);
  v_ist_date TEXT;
  v_seq INTEGER;
  v_ex_num TEXT;
  v_ex public.exchanges;
BEGIN
  IF (p_returned_items IS NULL OR jsonb_array_length(p_returned_items) = 0)
     OR (p_replacement_items IS NULL OR jsonb_array_length(p_replacement_items) = 0) THEN
    RAISE EXCEPTION 'Exchange requires both returned and replacement items';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_returned_items) AS value LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_returned_total := v_returned_total + ROUND(v_qty * GREATEST(COALESCE((v_item ->> 'unit_price')::NUMERIC, 0), 0), 2);
  END LOOP;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_replacement_items) AS value LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    IF NULLIF(v_item ->> 'product_id', '') IS NOT NULL THEN
      SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Replacement product not found';
      END IF;
      IF v_product.quantity < v_qty THEN
        RAISE EXCEPTION 'Insufficient stock for replacement "%"', v_product.name;
      END IF;
    END IF;
    v_replacement_total := v_replacement_total + ROUND(v_qty * GREATEST(COALESCE((v_item ->> 'unit_price')::NUMERIC, 0), 0), 2);
  END LOOP;

  v_net := ROUND(v_replacement_total - v_returned_total, 2);

  v_ist_date := to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD');
  SELECT COUNT(*) + 1 INTO v_seq FROM public.exchanges WHERE shop_id = p_shop_id;
  v_ex_num := 'EXC-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  WHILE EXISTS (SELECT 1 FROM public.exchanges WHERE shop_id = p_shop_id AND exchange_number = v_ex_num) LOOP
    v_seq := v_seq + 1;
    v_ex_num := 'EXC-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  END LOOP;

  INSERT INTO public.exchanges (
    shop_id, original_sale_id, exchange_number, customer_name, customer_phone,
    returned_items, replacement_items, returned_total, replacement_total, net_difference,
    payment_method, restock_returned, notes
  )
  VALUES (
    p_shop_id, p_original_sale_id, v_ex_num, COALESCE(btrim(p_customer_name), ''), COALESCE(btrim(p_customer_phone), ''),
    p_returned_items, p_replacement_items, v_returned_total, v_replacement_total, v_net,
    COALESCE(p_payment_method, 'cash'), COALESCE(p_restock_returned, true), COALESCE(p_notes, '')
  )
  RETURNING * INTO v_ex;

  IF COALESCE(p_restock_returned, true) THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_returned_items) AS value LOOP
      IF NULLIF(v_item ->> 'product_id', '') IS NOT NULL THEN
        v_qty := (v_item ->> 'quantity')::INTEGER;
        SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id FOR UPDATE;
        IF FOUND THEN
          v_new_qty := v_product.quantity + v_qty;
          UPDATE public.products SET quantity = v_new_qty WHERE id = v_product.id;
          INSERT INTO public.stock_movements (
            shop_id, product_id, movement_type, quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, reason
          )
          VALUES (
            p_shop_id, v_product.id, 'sale_reversal', v_qty, v_product.quantity, v_new_qty,
            'exchange', v_ex.id, 'Exchange In ' || v_ex_num
          );
        END IF;
      END IF;
    END LOOP;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_replacement_items) AS value LOOP
    IF NULLIF(v_item ->> 'product_id', '') IS NOT NULL THEN
      v_qty := (v_item ->> 'quantity')::INTEGER;
      SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id FOR UPDATE;
      IF FOUND THEN
        v_new_qty := v_product.quantity - v_qty;
        UPDATE public.products SET quantity = v_new_qty WHERE id = v_product.id;
        INSERT INTO public.stock_movements (
          shop_id, product_id, movement_type, quantity_change, quantity_before, quantity_after,
          reference_type, reference_id, reason
        )
        VALUES (
          p_shop_id, v_product.id, 'sale', -v_qty, v_product.quantity, v_new_qty,
          'exchange', v_ex.id, 'Exchange Out ' || v_ex_num
        );
      END IF;
    END IF;
  END LOOP;

  IF v_net <> 0 THEN
    INSERT INTO public.payments (
      shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes
    )
    VALUES (
      p_shop_id, CASE WHEN v_net > 0 THEN 'sale' ELSE 'sale_reversal' END, v_ex.id, ABS(v_net),
      COALESCE(p_payment_method, 'cash'), 'paid', CASE WHEN v_net > 0 THEN 'in' ELSE 'out' END,
      'Exchange ' || v_ex_num
    );
  END IF;

  RETURN v_ex;
END;
$$;

REVOKE ALL ON FUNCTION public.pos_create_exchange(UUID, UUID, TEXT, TEXT, JSONB, JSONB, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_exchange(UUID, UUID, TEXT, TEXT, JSONB, JSONB, TEXT, BOOLEAN, TEXT) TO service_role;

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
BEGIN
  SELECT COALESCE(SUM(total_amount), 0.00), COALESCE(SUM(gross_profit), 0.00), COUNT(*)
  INTO v_today_sales, v_today_profit, v_today_txns
  FROM public.sales
  WHERE shop_id = p_shop_id AND status = 'completed' AND sale_date >= v_start_utc AND sale_date < v_end_utc;

  SELECT COALESCE(SUM(service_charge), 0.00), COALESCE(SUM(service_charge - estimated_cost), 0.00)
  INTO v_today_service_income, v_today_service_profit
  FROM public.service_records
  WHERE shop_id = p_shop_id AND status = 'completed' AND service_date >= v_start_utc AND service_date < v_end_utc;

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_today_expenses
  FROM public.expenses
  WHERE shop_id = p_shop_id AND expense_date >= v_start_utc AND expense_date < v_end_utc;

  SELECT COUNT(*), COALESCE(SUM(quantity * purchase_price), 0.00), COUNT(*) FILTER (WHERE quantity <= min_stock_level)
  INTO v_total_products, v_total_stock_value, v_low_stock_count
  FROM public.products
  WHERE shop_id = p_shop_id AND is_active = true;

  SELECT COUNT(*)
  INTO v_pending_repairs
  FROM public.service_records
  WHERE shop_id = p_shop_id AND status IN ('pending', 'in_progress');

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
    'today_transactions', v_today_txns
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pos_dashboard_metrics(UUID, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_dashboard_metrics(UUID, DATE) TO service_role;
