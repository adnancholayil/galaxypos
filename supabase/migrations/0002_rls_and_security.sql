-- ============================================================================
-- GALAXY MOBILES – SMART SHOP MANAGEMENT SYSTEM
-- Migration 0002: Row Level Security (RLS) & Permission Enforcement
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Security Helper Functions (SECURITY DEFINER to avoid RLS recursion)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shop_members sm
    WHERE sm.shop_id = p_shop_id
      AND sm.user_id = auth.uid()
      AND sm.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_shop_admin(p_shop_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shop_members sm
    WHERE sm.shop_id = p_shop_id
      AND sm.user_id = auth.uid()
      AND sm.is_active = true
      AND sm.role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id UUID, p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member RECORD;
  v_override BOOLEAN;
  v_role_allowed BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  SELECT sm.role, sm.role_id, sm.is_active, sm.custom_permissions
  INTO v_member
  FROM public.shop_members sm
  WHERE sm.shop_id = p_shop_id
    AND sm.user_id = auth.uid()
  LIMIT 1;

  IF NOT FOUND OR NOT v_member.is_active THEN
    RETURN false;
  END IF;

  -- Admins always have full permissions within their shop
  IF v_member.role = 'admin' THEN
    RETURN true;
  END IF;

  -- Check per-member override first
  IF v_member.custom_permissions ? p_perm THEN
    v_override := (v_member.custom_permissions ->> p_perm)::BOOLEAN;
    RETURN COALESCE(v_override, false);
  END IF;

  -- Fall back to role_permissions table
  SELECT rp.allowed
  INTO v_role_allowed
  FROM public.role_permissions rp
  WHERE rp.role_id = v_member.role_id
    AND rp.permission_key = p_perm
  LIMIT 1;

  RETURN COALESCE(v_role_allowed, false);
END;
$$;

-- Helper: Check if any shop exists yet (used safely for first-admin onboarding screen)
CREATE OR REPLACE FUNCTION public.has_any_shop()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.shops LIMIT 1);
$$;

REVOKE ALL ON FUNCTION public.has_any_shop() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_any_shop() TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- Enable RLS on ALL tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Profiles Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "profiles_select_own_or_coworkers"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.shop_members me
      JOIN public.shop_members them ON them.shop_id = me.shop_id
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND them.user_id = profiles.id
    )
  );

CREATE POLICY "profiles_insert_self"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = auth.uid());

CREATE POLICY "profiles_update_self"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ----------------------------------------------------------------------------
-- Shops Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "shops_select_member"
  ON public.shops FOR SELECT
  TO authenticated
  USING (public.is_shop_member(id));

-- Shop creation happens strictly through bootstrap_first_admin() RPC
CREATE POLICY "shops_update_admin"
  ON public.shops FOR UPDATE
  TO authenticated
  USING (public.has_shop_permission(id, 'manage_settings'))
  WITH CHECK (public.has_shop_permission(id, 'manage_settings'));

-- ----------------------------------------------------------------------------
-- Roles & Role Permissions Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "roles_select_member"
  ON public.roles FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "roles_manage_admin"
  ON public.roles FOR ALL
  TO authenticated
  USING (public.is_shop_admin(shop_id))
  WITH CHECK (public.is_shop_admin(shop_id));

CREATE POLICY "role_permissions_select_member"
  ON public.role_permissions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND public.is_shop_member(r.shop_id)
    )
  );

CREATE POLICY "role_permissions_manage_admin"
  ON public.role_permissions FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND public.is_shop_admin(r.shop_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND public.is_shop_admin(r.shop_id)
    )
  );

-- ----------------------------------------------------------------------------
-- Shop Members & Invitations Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "shop_members_select"
  ON public.shop_members FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_shop_member(shop_id));

CREATE POLICY "shop_members_manage_admin"
  ON public.shop_members FOR ALL
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_users'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_users'));

CREATE POLICY "shop_invitations_select"
  ON public.shop_invitations FOR SELECT
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'manage_users')
    OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

CREATE POLICY "shop_invitations_manage_admin"
  ON public.shop_invitations FOR ALL
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_users'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_users'));

-- ----------------------------------------------------------------------------
-- Product Categories & Products Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "categories_select_member"
  ON public.product_categories FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "categories_manage"
  ON public.product_categories FOR ALL
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_products'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_products'));

CREATE POLICY "products_select_member"
  ON public.products FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "products_insert_permitted"
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_products'));

CREATE POLICY "products_update_permitted"
  ON public.products FOR UPDATE
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_products'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_products'));

CREATE POLICY "products_delete_permitted"
  ON public.products FOR DELETE
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_products'));

-- Secure View that masks purchase_price for staff without view_purchase_price
CREATE OR REPLACE VIEW public.products_secure
WITH (security_invoker = true)
AS
SELECT
  id,
  shop_id,
  category_id,
  name,
  brand,
  model,
  sku,
  barcode,
  CASE
    WHEN public.has_shop_permission(shop_id, 'view_purchase_price') THEN purchase_price
    ELSE NULL::NUMERIC(12,2)
  END AS purchase_price,
  selling_price,
  quantity,
  min_stock_level,
  description,
  image_url,
  is_active,
  created_by,
  updated_by,
  created_at,
  updated_at
FROM public.products;

GRANT SELECT ON public.products_secure TO authenticated;

-- ----------------------------------------------------------------------------
-- Customers & Suppliers Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "customers_select_member"
  ON public.customers FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "customers_insert_member"
  ON public.customers FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_shop_permission(shop_id, 'manage_customers')
    OR public.has_shop_permission(shop_id, 'create_sale')
    OR public.has_shop_permission(shop_id, 'record_services')
  );

CREATE POLICY "customers_update_permitted"
  ON public.customers FOR UPDATE
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_customers'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_customers'));

CREATE POLICY "customers_delete_permitted"
  ON public.customers FOR DELETE
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_customers'));

CREATE POLICY "suppliers_select_member"
  ON public.suppliers FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "suppliers_manage_permitted"
  ON public.suppliers FOR ALL
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'manage_suppliers')
    OR public.has_shop_permission(shop_id, 'manage_purchases')
  )
  WITH CHECK (
    public.has_shop_permission(shop_id, 'manage_suppliers')
    OR public.has_shop_permission(shop_id, 'manage_purchases')
  );

-- ----------------------------------------------------------------------------
-- Purchases & Purchase Items Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "purchases_select_permitted"
  ON public.purchases FOR SELECT
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'manage_purchases')
    OR public.has_shop_permission(shop_id, 'view_reports')
  );

CREATE POLICY "purchases_insert_permitted"
  ON public.purchases FOR INSERT
  TO authenticated
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_purchases'));

CREATE POLICY "purchase_items_select_permitted"
  ON public.purchase_items FOR SELECT
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'manage_purchases')
    OR public.has_shop_permission(shop_id, 'view_reports')
    OR public.has_shop_permission(shop_id, 'view_purchase_price')
  );

CREATE POLICY "purchase_items_insert_permitted"
  ON public.purchase_items FOR INSERT
  TO authenticated
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_purchases'));

-- ----------------------------------------------------------------------------
-- Sales & Sale Items Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "sales_select_member"
  ON public.sales FOR SELECT
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'view_sales_history')
    OR public.has_shop_permission(shop_id, 'create_sale')
    OR public.has_shop_permission(shop_id, 'view_reports')
    OR public.has_shop_permission(shop_id, 'view_dashboard')
  );

-- Sales writes should go through create_sale_atomic / reverse_sale_atomic RPCs
CREATE POLICY "sales_insert_permitted"
  ON public.sales FOR INSERT
  TO authenticated
  WITH CHECK (public.has_shop_permission(shop_id, 'create_sale'));

CREATE POLICY "sales_update_permitted"
  ON public.sales FOR UPDATE
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'cancel_refund_sale'))
  WITH CHECK (public.has_shop_permission(shop_id, 'cancel_refund_sale'));

CREATE POLICY "sale_items_select_member"
  ON public.sale_items FOR SELECT
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'view_sales_history')
    OR public.has_shop_permission(shop_id, 'create_sale')
    OR public.has_shop_permission(shop_id, 'view_reports')
    OR public.has_shop_permission(shop_id, 'view_dashboard')
  );

CREATE POLICY "sale_items_insert_permitted"
  ON public.sale_items FOR INSERT
  TO authenticated
  WITH CHECK (public.has_shop_permission(shop_id, 'create_sale'));

-- ----------------------------------------------------------------------------
-- Services & Service Records Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "services_select_member"
  ON public.services FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "services_manage_permitted"
  ON public.services FOR ALL
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_services'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_services'));

CREATE POLICY "service_records_select_member"
  ON public.service_records FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "service_records_insert_permitted"
  ON public.service_records FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_shop_permission(shop_id, 'record_services')
    OR public.has_shop_permission(shop_id, 'manage_services')
  );

CREATE POLICY "service_records_update_permitted"
  ON public.service_records FOR UPDATE
  TO authenticated
  USING (
    public.has_shop_permission(shop_id, 'record_services')
    OR public.has_shop_permission(shop_id, 'manage_services')
  )
  WITH CHECK (
    public.has_shop_permission(shop_id, 'record_services')
    OR public.has_shop_permission(shop_id, 'manage_services')
  );

-- ----------------------------------------------------------------------------
-- Stock Movements, Payments, Settings, Notifications & Audit Logs
-- ----------------------------------------------------------------------------
CREATE POLICY "stock_movements_select_member"
  ON public.stock_movements FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "stock_movements_insert_permitted"
  ON public.stock_movements FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_shop_permission(shop_id, 'manage_stock')
    OR public.has_shop_permission(shop_id, 'manage_products')
    OR public.has_shop_permission(shop_id, 'create_sale')
    OR public.has_shop_permission(shop_id, 'manage_purchases')
  );

CREATE POLICY "payments_select_member"
  ON public.payments FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "payments_insert_permitted"
  ON public.payments FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_shop_permission(shop_id, 'create_sale')
    OR public.has_shop_permission(shop_id, 'manage_purchases')
    OR public.has_shop_permission(shop_id, 'record_services')
  );

CREATE POLICY "app_settings_select_member"
  ON public.app_settings FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "app_settings_manage_admin"
  ON public.app_settings FOR ALL
  TO authenticated
  USING (public.has_shop_permission(shop_id, 'manage_settings'))
  WITH CHECK (public.has_shop_permission(shop_id, 'manage_settings'));

CREATE POLICY "notifications_select_member"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (public.is_shop_member(shop_id));

CREATE POLICY "notifications_insert_member"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (public.is_shop_member(shop_id));

CREATE POLICY "notifications_update_member"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (public.is_shop_member(shop_id))
  WITH CHECK (public.is_shop_member(shop_id));

CREATE POLICY "audit_logs_select_admin_or_reports"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (
    public.is_shop_admin(shop_id)
    OR public.has_shop_permission(shop_id, 'view_reports')
  );

CREATE POLICY "audit_logs_insert_member"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_shop_member(shop_id));
