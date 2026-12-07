-- ============================================================================
-- GALAXY MOBILES – POS PERFORMANCE INDEXES
-- Migration 0005: Additive Query Optimization Indexes (Non-Destructive)
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_products_shop_active_name
  ON public.products(shop_id, is_active, name);

CREATE INDEX IF NOT EXISTS idx_sales_shop_status_date
  ON public.sales(shop_id, status, sale_date DESC);

CREATE INDEX IF NOT EXISTS idx_service_records_shop_status_date
  ON public.service_records(shop_id, status, service_date DESC);

CREATE INDEX IF NOT EXISTS idx_sale_items_warranty
  ON public.sale_items(shop_id, warranty_months, created_at DESC)
  WHERE warranty_months > 0;

CREATE INDEX IF NOT EXISTS idx_notifications_shop_unread
  ON public.notifications(shop_id, is_read, created_at DESC);
