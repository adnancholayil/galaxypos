-- ============================================================================
-- GALAXY MOBILES – SMART SHOP MANAGEMENT SYSTEM
-- Migration 0003: Atomic Business Logic RPC Functions & First-Admin Bootstrap
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Bootstrap First Admin (only allowed when 0 shops exist)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin(
  p_shop_name TEXT DEFAULT 'Galaxy Mobiles',
  p_address TEXT DEFAULT '',
  p_phone TEXT DEFAULT '',
  p_email TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_shop_id UUID;
  v_admin_role_id UUID;
  v_staff_role_id UUID;
  v_perm TEXT;
  v_staff_default_perms TEXT[] := ARRAY[
    'view_dashboard',
    'search_products',
    'create_sale',
    'view_sales_history',
    'record_services',
    'manage_customers'
  ];
  v_all_perms TEXT[] := ARRAY[
    'view_dashboard',
    'search_products',
    'view_purchase_price',
    'manage_products',
    'manage_stock',
    'create_sale',
    'view_sales_history',
    'cancel_refund_sale',
    'manage_purchases',
    'manage_services',
    'record_services',
    'view_profit_calculator',
    'view_reports',
    'manage_customers',
    'manage_suppliers',
    'manage_backup',
    'manage_settings',
    'manage_users'
  ];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Serialize shop creation to prevent race conditions
  LOCK TABLE public.shops IN SHARE ROW EXCLUSIVE MODE;

  IF EXISTS (SELECT 1 FROM public.shops LIMIT 1) THEN
    RAISE EXCEPTION 'Shop already initialized. Ask your shop administrator to invite you.';
  END IF;

  INSERT INTO public.shops (name, address, phone, email, currency, timezone, date_format, invoice_prefix, created_by)
  VALUES (
    COALESCE(NULLIF(btrim(p_shop_name), ''), 'Galaxy Mobiles'),
    COALESCE(btrim(p_address), ''),
    COALESCE(btrim(p_phone), ''),
    COALESCE(btrim(p_email), ''),
    'INR',
    'Asia/Kolkata',
    'dd/MM/yyyy',
    'GM',
    v_user_id
  )
  RETURNING id INTO v_shop_id;

  -- Create default roles
  INSERT INTO public.roles (shop_id, name, display_name, description, is_system)
  VALUES (v_shop_id, 'admin', 'Administrator', 'Full access to all shop operations, reports, backups, and staff permissions', true)
  RETURNING id INTO v_admin_role_id;

  INSERT INTO public.roles (shop_id, name, display_name, description, is_system)
  VALUES (v_shop_id, 'staff', 'Shop Staff', 'Configurable access for daily sales, product search, and customer services', true)
  RETURNING id INTO v_staff_role_id;

  -- Assign all permissions to admin and sensible defaults to staff
  FOREACH v_perm IN ARRAY v_all_perms LOOP
    INSERT INTO public.role_permissions (role_id, permission_key, allowed)
    VALUES (v_admin_role_id, v_perm, true);

    INSERT INTO public.role_permissions (role_id, permission_key, allowed)
    VALUES (v_staff_role_id, v_perm, v_perm = ANY(v_staff_default_perms));
  END LOOP;

  -- Assign current user as first admin
  INSERT INTO public.shop_members (shop_id, user_id, role_id, role, is_active, invited_by)
  VALUES (v_shop_id, v_user_id, v_admin_role_id, 'admin', true, v_user_id);

  -- Default categories for mobile phone shop
  INSERT INTO public.product_categories (shop_id, name, description, created_by)
  VALUES
    (v_shop_id, 'Smartphones', 'New and featured mobile phones', v_user_id),
    (v_shop_id, 'Accessories', 'Cases, tempered glass, cables, and chargers', v_user_id),
    (v_shop_id, 'Audio & Wearables', 'Earbuds, headphones, smartwatches', v_user_id),
    (v_shop_id, 'Spare Parts', 'Displays, batteries, charging ports, and internals', v_user_id);

  -- Default app settings
  INSERT INTO public.app_settings (shop_id, key, value, updated_by)
  VALUES
    (v_shop_id, 'invoice', '{"show_gstin": false, "show_customer_address": true, "auto_print": false, "terms": "Goods once sold will be covered as per brand/service warranty terms."}'::jsonb, v_user_id),
    (v_shop_id, 'notifications', '{"low_stock_alerts": true, "out_of_stock_alerts": true, "new_sale_alerts": true, "purchase_alerts": true}'::jsonb, v_user_id);

  -- Default sample service catalog items (templates that Admin can edit/remove)
  INSERT INTO public.services (shop_id, name, category, service_charge, estimated_cost, description, is_active, created_by)
  VALUES
    (v_shop_id, 'Touch Glass Replacement', 'Display & Glass', 800.00, 250.00, 'Front outer touch glass replacement', true, v_user_id),
    (v_shop_id, 'Display Replacement', 'Display & Glass', 2500.00, 1400.00, 'Full LCD/OLED display assembly replacement', true, v_user_id),
    (v_shop_id, 'Charging Port Repair', 'Hardware Repair', 600.00, 150.00, 'USB-C / Lightning charging board or port replacement', true, v_user_id),
    (v_shop_id, 'Battery Replacement', 'Power & Battery', 1200.00, 600.00, 'Replacement battery with safety check', true, v_user_id),
    (v_shop_id, 'Software Service', 'Software', 400.00, 0.00, 'OS flashing, update, unlock, or data recovery', true, v_user_id);

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (v_shop_id, v_user_id, 'bootstrap_first_admin', 'shops', v_shop_id, jsonb_build_object('shop_name', p_shop_name));

  RETURN v_shop_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_first_admin(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_admin(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Accept Pending Shop Invitation for Logged-in User
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_pending_invitations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_email TEXT;
  v_inv RECORD;
  v_role_id UUID;
  v_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(email, '') INTO v_email FROM auth.users WHERE id = v_user_id;
  IF v_email = '' THEN
    RETURN 0;
  END IF;

  FOR v_inv IN
    SELECT * FROM public.shop_invitations
    WHERE lower(email) = lower(v_email)
      AND status = 'pending'
  LOOP
    SELECT id INTO v_role_id
    FROM public.roles
    WHERE shop_id = v_inv.shop_id AND name = v_inv.role
    LIMIT 1;

    IF v_role_id IS NOT NULL THEN
      INSERT INTO public.shop_members (shop_id, user_id, role_id, role, is_active, custom_permissions, invited_by)
      VALUES (v_inv.shop_id, v_user_id, v_role_id, v_inv.role, true, v_inv.custom_permissions, v_inv.invited_by)
      ON CONFLICT (shop_id, user_id) DO NOTHING;

      UPDATE public.shop_invitations
      SET status = 'accepted'
      WHERE id = v_inv.id;

      IF v_inv.full_name <> '' THEN
        UPDATE public.profiles
        SET full_name = v_inv.full_name
        WHERE id = v_user_id AND (full_name = '' OR full_name = split_part(v_email, '@', 1));
      END IF;

      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_pending_invitations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_pending_invitations() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Atomic Product Creation with Initial Stock Movement
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_product_atomic(
  p_shop_id UUID,
  p_category_id UUID,
  p_name TEXT,
  p_brand TEXT,
  p_model TEXT,
  p_sku TEXT,
  p_barcode TEXT,
  p_purchase_price NUMERIC,
  p_selling_price NUMERIC,
  p_quantity INTEGER,
  p_min_stock_level INTEGER,
  p_description TEXT DEFAULT '',
  p_image_url TEXT DEFAULT ''
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_product public.products;
BEGIN
  IF NOT public.has_shop_permission(p_shop_id, 'manage_products') THEN
    RAISE EXCEPTION 'Permission denied: cannot manage products';
  END IF;

  IF p_quantity < 0 OR p_min_stock_level < 0 THEN
    RAISE EXCEPTION 'Stock quantities cannot be negative';
  END IF;

  IF p_purchase_price < 0 OR p_selling_price < 0 THEN
    RAISE EXCEPTION 'Prices cannot be negative';
  END IF;

  INSERT INTO public.products (
    shop_id, category_id, name, brand, model, sku, barcode,
    purchase_price, selling_price, quantity, min_stock_level,
    description, image_url, created_by, updated_by
  )
  VALUES (
    p_shop_id, p_category_id, btrim(p_name), COALESCE(btrim(p_brand), ''), COALESCE(btrim(p_model), ''),
    btrim(p_sku), NULLIF(btrim(COALESCE(p_barcode, '')), ''),
    ROUND(p_purchase_price::NUMERIC, 2), ROUND(p_selling_price::NUMERIC, 2),
    p_quantity, p_min_stock_level,
    COALESCE(p_description, ''), COALESCE(p_image_url, ''), v_user_id, v_user_id
  )
  RETURNING * INTO v_product;

  IF p_quantity > 0 THEN
    INSERT INTO public.stock_movements (
      shop_id, product_id, movement_type, quantity_change,
      quantity_before, quantity_after, reference_type, reference_id, reason, created_by
    )
    VALUES (
      p_shop_id, v_product.id, 'initial', p_quantity,
      0, p_quantity, 'product', v_product.id, 'Initial opening stock', v_user_id
    );
  END IF;

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, v_user_id, 'create_product', 'products', v_product.id, jsonb_build_object('name', v_product.name, 'sku', v_product.sku, 'qty', p_quantity));

  RETURN v_product;
END;
$$;

REVOKE ALL ON FUNCTION public.create_product_atomic(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, INTEGER, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_product_atomic(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, INTEGER, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Atomic Stock Adjustment (never silent, always requires reason)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_stock_atomic(
  p_shop_id UUID,
  p_product_id UUID,
  p_adjustment_type TEXT, -- 'adjustment_in' | 'adjustment_out'
  p_quantity INTEGER,
  p_reason TEXT
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_product public.products;
  v_new_qty INTEGER;
  v_change INTEGER;
BEGIN
  IF NOT public.has_shop_permission(p_shop_id, 'manage_stock') THEN
    RAISE EXCEPTION 'Permission denied: cannot adjust stock';
  END IF;

  IF p_adjustment_type NOT IN ('adjustment_in', 'adjustment_out') THEN
    RAISE EXCEPTION 'Invalid adjustment type';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Adjustment quantity must be greater than zero';
  END IF;

  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'A reason is required for every stock adjustment';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  v_change := CASE WHEN p_adjustment_type = 'adjustment_in' THEN p_quantity ELSE -p_quantity END;
  v_new_qty := v_product.quantity + v_change;

  IF v_new_qty < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for "%". Available: %, requested reduction: %', v_product.name, v_product.quantity, p_quantity;
  END IF;

  UPDATE public.products
  SET quantity = v_new_qty,
      updated_by = v_user_id
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  INSERT INTO public.stock_movements (
    shop_id, product_id, movement_type, quantity_change,
    quantity_before, quantity_after, reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_shop_id, p_product_id, p_adjustment_type, v_change,
    v_new_qty - v_change, v_new_qty, 'manual', p_product_id, btrim(p_reason), v_user_id
  );

  IF v_new_qty = 0 THEN
    INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id, created_by)
    VALUES (p_shop_id, 'out_of_stock', 'Out of Stock Alert', v_product.name || ' is now out of stock.', 'error', 'products', v_product.id, v_user_id);
  ELSIF v_new_qty <= v_product.min_stock_level THEN
    INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id, created_by)
    VALUES (p_shop_id, 'low_stock', 'Low Stock Alert', v_product.name || ' has only ' || v_new_qty || ' left (min: ' || v_product.min_stock_level || ').', 'warning', 'products', v_product.id, v_user_id);
  END IF;

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, v_user_id, p_adjustment_type, 'products', p_product_id, jsonb_build_object('delta', v_change, 'new_qty', v_new_qty, 'reason', btrim(p_reason)));

  RETURN v_product;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_stock_atomic(UUID, UUID, TEXT, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_stock_atomic(UUID, UUID, TEXT, INTEGER, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Atomic Sale Creation (prevents negative stock & duplicate submissions)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_sale_atomic(
  p_shop_id UUID,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_items JSONB, -- [{"product_id": uuid, "quantity": int, "unit_price": numeric, "discount": numeric}]
  p_discount NUMERIC,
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
  v_user_id UUID := auth.uid();
  v_existing_sale public.sales;
  v_shop public.shops;
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_unit_price NUMERIC(12,2);
  v_item_discount NUMERIC(12,2);
  v_line_total NUMERIC(12,2);
  v_line_cost NUMERIC(12,2);
  v_line_profit NUMERIC(12,2);
  v_subtotal NUMERIC(12,2) := 0.00;
  v_total_cost NUMERIC(12,2) := 0.00;
  v_discount NUMERIC(12,2) := ROUND(GREATEST(COALESCE(p_discount, 0), 0)::NUMERIC, 2);
  v_total_amount NUMERIC(12,2);
  v_gross_profit NUMERIC(12,2);
  v_invoice_number TEXT;
  v_ist_date TEXT;
  v_seq INTEGER;
  v_sale public.sales;
  v_new_qty INTEGER;
  v_customer_id UUID := p_customer_id;
  v_items_out JSONB := '[]'::jsonb;
BEGIN
  IF NOT public.has_shop_permission(p_shop_id, 'create_sale') THEN
    RAISE EXCEPTION 'Permission denied: cannot create sale';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Sale must contain at least one item';
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'other') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  -- Idempotency check to prevent duplicate submissions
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

  -- Optionally auto-create customer if name/phone provided without id
  IF v_customer_id IS NULL AND btrim(COALESCE(p_customer_name, '')) <> '' THEN
    IF btrim(COALESCE(p_customer_phone, '')) <> '' THEN
      SELECT id INTO v_customer_id
      FROM public.customers
      WHERE shop_id = p_shop_id AND phone = btrim(p_customer_phone)
      LIMIT 1;
    END IF;

    IF v_customer_id IS NULL THEN
      INSERT INTO public.customers (shop_id, name, phone, created_by)
      VALUES (p_shop_id, btrim(p_customer_name), COALESCE(btrim(p_customer_phone), ''), v_user_id)
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  -- First pass: lock products in deterministic order to avoid deadlocks and verify stock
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
      RAISE EXCEPTION 'Product not found in shop';
    END IF;

    IF v_product.quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%". Available: %, Requested: %', v_product.name, v_product.quantity, v_qty;
    END IF;

    v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_product.selling_price), 2);
    v_item_discount := ROUND(GREATEST(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 0), 2);
    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative';
    END IF;

    v_line_total := GREATEST((v_unit_price * v_qty) - v_item_discount, 0);
    v_line_cost := ROUND(v_product.purchase_price * v_qty, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_total_cost := v_total_cost + v_line_cost;
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'Invoice discount cannot exceed subtotal';
  END IF;

  v_total_amount := ROUND(v_subtotal - v_discount, 2);
  v_gross_profit := ROUND(v_total_amount - v_total_cost, 2);

  -- Generate Asia/Kolkata daily sequential invoice number
  v_ist_date := to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD');
  SELECT COUNT(*) + 1 INTO v_seq
  FROM public.sales
  WHERE shop_id = p_shop_id
    AND to_char(timezone('Asia/Kolkata', sale_date), 'YYYYMMDD') = v_ist_date;

  v_invoice_number := COALESCE(NULLIF(v_shop.invoice_prefix, ''), 'GM') || '-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  -- Ensure uniqueness if concurrent sale used same count
  WHILE EXISTS (SELECT 1 FROM public.sales WHERE shop_id = p_shop_id AND invoice_number = v_invoice_number) LOOP
    v_seq := v_seq + 1;
    v_invoice_number := COALESCE(NULLIF(v_shop.invoice_prefix, ''), 'GM') || '-' || v_ist_date || '-' || lpad(v_seq::TEXT, 4, '0');
  END LOOP;

  INSERT INTO public.sales (
    shop_id, customer_id, customer_name, customer_phone,
    invoice_number, sale_date, subtotal, discount, total_amount,
    total_cost, gross_profit, payment_method, payment_status, status,
    notes, idempotency_key, created_by
  )
  VALUES (
    p_shop_id, v_customer_id, COALESCE(btrim(p_customer_name), ''), COALESCE(btrim(p_customer_phone), ''),
    v_invoice_number, timezone('utc', now()), v_subtotal, v_discount, v_total_amount,
    v_total_cost, v_gross_profit, p_payment_method, 'paid', 'completed',
    COALESCE(p_notes, ''), NULLIF(btrim(COALESCE(p_idempotency_key, '')), ''), v_user_id
  )
  RETURNING * INTO v_sale;

  -- Second pass: insert sale items, deduct stock, log movements & low-stock alerts
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID;

    v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::NUMERIC, v_product.selling_price), 2);
    v_item_discount := ROUND(GREATEST(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 0), 2);
    v_line_total := GREATEST((v_unit_price * v_qty) - v_item_discount, 0);
    v_line_cost := ROUND(v_product.purchase_price * v_qty, 2);
    v_line_profit := ROUND(v_line_total - v_line_cost, 2);

    INSERT INTO public.sale_items (
      shop_id, sale_id, product_id, product_name, brand, model, sku,
      quantity, unit_price, unit_cost, discount, line_total, line_profit
    )
    VALUES (
      p_shop_id, v_sale.id, v_product.id, v_product.name, v_product.brand, v_product.model, v_product.sku,
      v_qty, v_unit_price, v_product.purchase_price, v_item_discount, v_line_total, v_line_profit
    );

    v_new_qty := v_product.quantity - v_qty;

    UPDATE public.products
    SET quantity = v_new_qty,
        updated_by = v_user_id
    WHERE id = v_product.id;

    INSERT INTO public.stock_movements (
      shop_id, product_id, movement_type, quantity_change,
      quantity_before, quantity_after, reference_type, reference_id, reason, created_by
    )
    VALUES (
      p_shop_id, v_product.id, 'sale', -v_qty,
      v_product.quantity, v_new_qty, 'sale', v_sale.id, 'Sale ' || v_invoice_number, v_user_id
    );

    IF v_new_qty = 0 THEN
      INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id, created_by)
      VALUES (p_shop_id, 'out_of_stock', 'Out of Stock Alert', v_product.name || ' is now out of stock after sale ' || v_invoice_number || '.', 'error', 'products', v_product.id, v_user_id);
    ELSIF v_new_qty <= v_product.min_stock_level THEN
      INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id, created_by)
      VALUES (p_shop_id, 'low_stock', 'Low Stock Alert', v_product.name || ' has ' || v_new_qty || ' left (min: ' || v_product.min_stock_level || ').', 'warning', 'products', v_product.id, v_user_id);
    END IF;
  END LOOP;

  -- Record payment
  INSERT INTO public.payments (
    shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes, created_by
  )
  VALUES (
    p_shop_id, 'sale', v_sale.id, v_total_amount, p_payment_method, 'paid', 'in', 'Invoice ' || v_invoice_number, v_user_id
  );

  -- Record notification & audit log
  INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id, created_by)
  VALUES (p_shop_id, 'new_sale', 'New Sale Completed', 'Invoice ' || v_invoice_number || ' for ₹' || to_char(v_total_amount, 'FM999999990.00'), 'success', 'sales', v_sale.id, v_user_id);

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, v_user_id, 'create_sale', 'sales', v_sale.id, jsonb_build_object('invoice_number', v_invoice_number, 'total_amount', v_total_amount));

  SELECT COALESCE(jsonb_agg(to_jsonb(si)), '[]'::jsonb) INTO v_items_out
  FROM public.sale_items si WHERE si.sale_id = v_sale.id;

  RETURN jsonb_build_object('sale', to_jsonb(v_sale), 'items', v_items_out, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_sale_atomic(UUID, UUID, TEXT, TEXT, JSONB, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_sale_atomic(UUID, UUID, TEXT, TEXT, JSONB, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Atomic Sale Cancellation / Refund Reversal (restores stock & logs reversal)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reverse_sale_atomic(
  p_shop_id UUID,
  p_sale_id UUID,
  p_target_status TEXT, -- 'cancelled' | 'refunded'
  p_reason TEXT
)
RETURNS public.sales
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_sale public.sales;
  v_item public.sale_items;
  v_product public.products;
  v_new_qty INTEGER;
BEGIN
  IF NOT public.has_shop_permission(p_shop_id, 'cancel_refund_sale') THEN
    RAISE EXCEPTION 'Permission denied: cannot cancel or refund sales';
  END IF;

  IF p_target_status NOT IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Invalid target status';
  END IF;

  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Reason is required for cancelling or refunding a sale';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found';
  END IF;

  IF v_sale.status <> 'completed' THEN
    RAISE EXCEPTION 'Sale is already %', v_sale.status;
  END IF;

  -- Restore stock for every item
  FOR v_item IN
    SELECT * FROM public.sale_items WHERE sale_id = v_sale.id
  LOOP
    SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
    v_new_qty := v_product.quantity + v_item.quantity;

    UPDATE public.products
    SET quantity = v_new_qty,
        updated_by = v_user_id
    WHERE id = v_product.id;

    INSERT INTO public.stock_movements (
      shop_id, product_id, movement_type, quantity_change,
      quantity_before, quantity_after, reference_type, reference_id, reason, created_by
    )
    VALUES (
      p_shop_id, v_product.id, 'sale_reversal', v_item.quantity,
      v_product.quantity, v_new_qty, 'sale', v_sale.id,
      'Reversal (' || p_target_status || ') of ' || v_sale.invoice_number || ': ' || btrim(p_reason),
      v_user_id
    );
  END LOOP;

  UPDATE public.sales
  SET status = p_target_status,
      payment_status = p_target_status,
      reversal_reason = btrim(p_reason),
      reversed_by = v_user_id,
      reversed_at = timezone('utc', now())
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  INSERT INTO public.payments (
    shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes, created_by
  )
  VALUES (
    p_shop_id, 'sale_reversal', v_sale.id, v_sale.total_amount, v_sale.payment_method, p_target_status, 'out',
    'Reversal of ' || v_sale.invoice_number || ': ' || btrim(p_reason), v_user_id
  );

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, v_user_id, 'reverse_sale_' || p_target_status, 'sales', v_sale.id, jsonb_build_object('invoice_number', v_sale.invoice_number, 'reason', btrim(p_reason)));

  RETURN v_sale;
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_sale_atomic(UUID, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reverse_sale_atomic(UUID, UUID, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Atomic Purchase Creation (increases stock & prevents duplicates)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_purchase_atomic(
  p_shop_id UUID,
  p_supplier_id UUID,
  p_invoice_number TEXT,
  p_purchase_date TIMESTAMPTZ,
  p_items JSONB, -- [{"product_id": uuid, "quantity": int, "unit_cost": numeric}]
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
  v_user_id UUID := auth.uid();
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
  IF NOT public.has_shop_permission(p_shop_id, 'manage_purchases') THEN
    RAISE EXCEPTION 'Permission denied: cannot manage purchases';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Purchase must include at least one item';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing
    FROM public.purchases
    WHERE shop_id = p_shop_id AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('purchase', to_jsonb(v_existing), 'duplicate', true);
    END IF;
  END IF;

  IF p_supplier_id IS NOT NULL THEN
    SELECT name INTO v_supplier_name FROM public.suppliers WHERE id = p_supplier_id AND shop_id = p_shop_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_unit_cost := ROUND((v_item ->> 'unit_cost')::NUMERIC, 2);
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Purchase item quantity must be greater than zero';
    END IF;
    IF v_unit_cost IS NULL OR v_unit_cost < 0 THEN
      RAISE EXCEPTION 'Purchase unit cost cannot be negative';
    END IF;
    v_subtotal := v_subtotal + ROUND(v_qty * v_unit_cost, 2);
  END LOOP;

  v_total := GREATEST(ROUND(v_subtotal - v_discount + v_charges, 2), 0);
  v_paid := ROUND(LEAST(GREATEST(COALESCE(p_paid_amount, v_total), 0), v_total), 2);

  INSERT INTO public.purchases (
    shop_id, supplier_id, supplier_name, invoice_number, purchase_date,
    subtotal, discount, additional_charges, total_amount, paid_amount,
    payment_status, payment_method, notes, idempotency_key, created_by
  )
  VALUES (
    p_shop_id, p_supplier_id, COALESCE(v_supplier_name, ''),
    COALESCE(NULLIF(btrim(p_invoice_number), ''), 'PUR-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD-HH24MISS')),
    COALESCE(p_purchase_date, timezone('utc', now())),
    v_subtotal, v_discount, v_charges, v_total, v_paid,
    COALESCE(p_payment_status, 'paid'), COALESCE(p_payment_method, 'cash'),
    COALESCE(p_notes, ''), NULLIF(btrim(COALESCE(p_idempotency_key, '')), ''), v_user_id
  )
  RETURNING * INTO v_purchase;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_unit_cost := ROUND((v_item ->> 'unit_cost')::NUMERIC, 2);
    v_line_total := ROUND(v_qty * v_unit_cost, 2);

    SELECT * INTO v_product
    FROM public.products
    WHERE id = (v_item ->> 'product_id')::UUID AND shop_id = p_shop_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found in shop';
    END IF;

    INSERT INTO public.purchase_items (
      shop_id, purchase_id, product_id, product_name, quantity, unit_cost, line_total
    )
    VALUES (
      p_shop_id, v_purchase.id, v_product.id, v_product.name, v_qty, v_unit_cost, v_line_total
    );

    v_new_qty := v_product.quantity + v_qty;

    UPDATE public.products
    SET quantity = v_new_qty,
        purchase_price = v_unit_cost,
        updated_by = v_user_id
    WHERE id = v_product.id;

    INSERT INTO public.stock_movements (
      shop_id, product_id, movement_type, quantity_change,
      quantity_before, quantity_after, reference_type, reference_id, reason, created_by
    )
    VALUES (
      p_shop_id, v_product.id, 'purchase', v_qty,
      v_product.quantity, v_new_qty, 'purchase', v_purchase.id,
      'Purchase ' || v_purchase.invoice_number, v_user_id
    );
  END LOOP;

  IF v_paid > 0 THEN
    INSERT INTO public.payments (
      shop_id, reference_type, reference_id, amount, payment_method, payment_status, direction, notes, created_by
    )
    VALUES (
      p_shop_id, 'purchase', v_purchase.id, v_paid, COALESCE(p_payment_method, 'cash'),
      COALESCE(p_payment_status, 'paid'), 'out', 'Purchase ' || v_purchase.invoice_number, v_user_id
    );
  END IF;

  INSERT INTO public.notifications (shop_id, type, title, message, severity, entity_type, entity_id, created_by)
  VALUES (p_shop_id, 'new_purchase', 'Purchase Recorded', 'Purchase ' || v_purchase.invoice_number || ' added to stock (₹' || to_char(v_total, 'FM999999990.00') || ').', 'info', 'purchases', v_purchase.id, v_user_id);

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (p_shop_id, v_user_id, 'create_purchase', 'purchases', v_purchase.id, jsonb_build_object('invoice_number', v_purchase.invoice_number, 'total_amount', v_total));

  RETURN jsonb_build_object('purchase', to_jsonb(v_purchase), 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_purchase_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_purchase_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Dashboard Metrics RPC (real database aggregation in Asia/Kolkata)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_dashboard_metrics(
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
  v_today_txns INTEGER := 0;
  v_total_products INTEGER := 0;
  v_total_stock_value NUMERIC(12,2) := 0;
  v_low_stock_count INTEGER := 0;
  v_can_view_profit BOOLEAN;
BEGIN
  IF NOT public.is_shop_member(p_shop_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_can_view_profit := public.has_shop_permission(p_shop_id, 'view_purchase_price') OR public.is_shop_admin(p_shop_id);

  SELECT
    COALESCE(SUM(total_amount), 0.00),
    COALESCE(SUM(gross_profit), 0.00),
    COUNT(*)
  INTO v_today_sales, v_today_profit, v_today_txns
  FROM public.sales
  WHERE shop_id = p_shop_id
    AND status = 'completed'
    AND sale_date >= v_start_utc
    AND sale_date < v_end_utc;

  SELECT
    COALESCE(SUM(service_charge), 0.00),
    COALESCE(SUM(service_charge - estimated_cost), 0.00)
  INTO v_today_service_income, v_today_service_profit
  FROM public.service_records
  WHERE shop_id = p_shop_id
    AND status = 'completed'
    AND service_date >= v_start_utc
    AND service_date < v_end_utc;

  SELECT
    COUNT(*),
    COALESCE(SUM(quantity * purchase_price), 0.00),
    COUNT(*) FILTER (WHERE quantity <= min_stock_level)
  INTO v_total_products, v_total_stock_value, v_low_stock_count
  FROM public.products
  WHERE shop_id = p_shop_id
    AND is_active = true;

  RETURN jsonb_build_object(
    'today_sales', ROUND(v_today_sales + v_today_service_income, 2),
    'today_product_sales', v_today_sales,
    'today_service_income', v_today_service_income,
    'today_profit', CASE WHEN v_can_view_profit THEN ROUND(v_today_profit + v_today_service_profit, 2) ELSE NULL END,
    'total_products', v_total_products,
    'total_stock_value', CASE WHEN v_can_view_profit THEN v_total_stock_value ELSE NULL END,
    'low_stock_count', v_low_stock_count,
    'today_transactions', v_today_txns
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_metrics(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_dashboard_metrics(UUID, DATE) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. Atomic Backup Restoration RPC (Admin Only, Duplicate-Safe)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_backup_atomic(
  p_shop_id UUID,
  p_backup JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_rec JSONB;
  v_restored_categories INTEGER := 0;
  v_restored_products INTEGER := 0;
  v_restored_customers INTEGER := 0;
  v_restored_suppliers INTEGER := 0;
  v_restored_services INTEGER := 0;
BEGIN
  IF NOT public.has_shop_permission(p_shop_id, 'manage_backup') THEN
    RAISE EXCEPTION 'Permission denied: admin backup permission required';
  END IF;

  IF p_backup IS NULL OR jsonb_typeof(p_backup) <> 'object' THEN
    RAISE EXCEPTION 'Invalid backup payload';
  END IF;

  -- Restore categories
  FOR v_rec IN SELECT value FROM jsonb_array_elements(COALESCE(p_backup -> 'product_categories', '[]'::jsonb))
  LOOP
    INSERT INTO public.product_categories (id, shop_id, name, description, created_by)
    VALUES (
      (v_rec ->> 'id')::UUID,
      p_shop_id,
      v_rec ->> 'name',
      COALESCE(v_rec ->> 'description', ''),
      v_user_id
    )
    ON CONFLICT (shop_id, name) DO UPDATE
      SET description = EXCLUDED.description;
    v_restored_categories := v_restored_categories + 1;
  END LOOP;

  -- Restore suppliers
  FOR v_rec IN SELECT value FROM jsonb_array_elements(COALESCE(p_backup -> 'suppliers', '[]'::jsonb))
  LOOP
    INSERT INTO public.suppliers (id, shop_id, name, contact_number, email, address, notes, created_by)
    VALUES (
      (v_rec ->> 'id')::UUID,
      p_shop_id,
      v_rec ->> 'name',
      COALESCE(v_rec ->> 'contact_number', ''),
      COALESCE(v_rec ->> 'email', ''),
      COALESCE(v_rec ->> 'address', ''),
      COALESCE(v_rec ->> 'notes', ''),
      v_user_id
    )
    ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          contact_number = EXCLUDED.contact_number,
          email = EXCLUDED.email,
          address = EXCLUDED.address,
          notes = EXCLUDED.notes
      WHERE public.suppliers.shop_id = p_shop_id;
    v_restored_suppliers := v_restored_suppliers + 1;
  END LOOP;

  -- Restore customers
  FOR v_rec IN SELECT value FROM jsonb_array_elements(COALESCE(p_backup -> 'customers', '[]'::jsonb))
  LOOP
    INSERT INTO public.customers (id, shop_id, name, phone, email, address, notes, created_by)
    VALUES (
      (v_rec ->> 'id')::UUID,
      p_shop_id,
      v_rec ->> 'name',
      COALESCE(v_rec ->> 'phone', ''),
      COALESCE(v_rec ->> 'email', ''),
      COALESCE(v_rec ->> 'address', ''),
      COALESCE(v_rec ->> 'notes', ''),
      v_user_id
    )
    ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          phone = EXCLUDED.phone,
          email = EXCLUDED.email,
          address = EXCLUDED.address,
          notes = EXCLUDED.notes
      WHERE public.customers.shop_id = p_shop_id;
    v_restored_customers := v_restored_customers + 1;
  END LOOP;

  -- Restore products (upsert safely by id or (shop_id, sku))
  FOR v_rec IN SELECT value FROM jsonb_array_elements(COALESCE(p_backup -> 'products', '[]'::jsonb))
  LOOP
    INSERT INTO public.products (
      id, shop_id, category_id, name, brand, model, sku, barcode,
      purchase_price, selling_price, quantity, min_stock_level,
      description, image_url, is_active, created_by, updated_by
    )
    VALUES (
      (v_rec ->> 'id')::UUID,
      p_shop_id,
      NULLIF(v_rec ->> 'category_id', '')::UUID,
      v_rec ->> 'name',
      COALESCE(v_rec ->> 'brand', ''),
      COALESCE(v_rec ->> 'model', ''),
      v_rec ->> 'sku',
      NULLIF(btrim(COALESCE(v_rec ->> 'barcode', '')), ''),
      COALESCE((v_rec ->> 'purchase_price')::NUMERIC, 0),
      COALESCE((v_rec ->> 'selling_price')::NUMERIC, 0),
      GREATEST(COALESCE((v_rec ->> 'quantity')::INTEGER, 0), 0),
      GREATEST(COALESCE((v_rec ->> 'min_stock_level')::INTEGER, 3), 0),
      COALESCE(v_rec ->> 'description', ''),
      COALESCE(v_rec ->> 'image_url', ''),
      COALESCE((v_rec ->> 'is_active')::BOOLEAN, true),
      v_user_id,
      v_user_id
    )
    ON CONFLICT (shop_id, sku) DO UPDATE
      SET name = EXCLUDED.name,
          brand = EXCLUDED.brand,
          model = EXCLUDED.model,
          barcode = EXCLUDED.barcode,
          purchase_price = EXCLUDED.purchase_price,
          selling_price = EXCLUDED.selling_price,
          quantity = EXCLUDED.quantity,
          min_stock_level = EXCLUDED.min_stock_level,
          description = EXCLUDED.description,
          is_active = EXCLUDED.is_active,
          updated_by = v_user_id;
    v_restored_products := v_restored_products + 1;
  END LOOP;

  -- Restore services catalog
  FOR v_rec IN SELECT value FROM jsonb_array_elements(COALESCE(p_backup -> 'services', '[]'::jsonb))
  LOOP
    INSERT INTO public.services (id, shop_id, name, category, service_charge, estimated_cost, description, is_active, created_by)
    VALUES (
      (v_rec ->> 'id')::UUID,
      p_shop_id,
      v_rec ->> 'name',
      COALESCE(v_rec ->> 'category', 'General Repair'),
      COALESCE((v_rec ->> 'service_charge')::NUMERIC, 0),
      COALESCE((v_rec ->> 'estimated_cost')::NUMERIC, 0),
      COALESCE(v_rec ->> 'description', ''),
      COALESCE((v_rec ->> 'is_active')::BOOLEAN, true),
      v_user_id
    )
    ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          category = EXCLUDED.category,
          service_charge = EXCLUDED.service_charge,
          estimated_cost = EXCLUDED.estimated_cost,
          description = EXCLUDED.description,
          is_active = EXCLUDED.is_active
      WHERE public.services.shop_id = p_shop_id;
    v_restored_services := v_restored_services + 1;
  END LOOP;

  INSERT INTO public.audit_logs (shop_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    p_shop_id,
    v_user_id,
    'restore_backup',
    'shops',
    p_shop_id,
    jsonb_build_object(
      'categories', v_restored_categories,
      'products', v_restored_products,
      'customers', v_restored_customers,
      'suppliers', v_restored_suppliers,
      'services', v_restored_services
    )
  );

  RETURN jsonb_build_object(
    'categories', v_restored_categories,
    'products', v_restored_products,
    'customers', v_restored_customers,
    'suppliers', v_restored_suppliers,
    'services', v_restored_services
  );
END;
$$;

REVOKE ALL ON FUNCTION public.restore_backup_atomic(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restore_backup_atomic(UUID, JSONB) TO authenticated;
