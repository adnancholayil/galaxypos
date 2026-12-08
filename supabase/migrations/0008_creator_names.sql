-- GALAXY MOBILES POS — 0008_creator_names.sql
-- Safely adds created_by_name tracking across Orders/To-Do, Billing/Sales,
-- Purchases, Expenses, Repair Jobs, Returns, Exchanges, Payments & Stock Movements.

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'shop_orders',
    'sales',
    'purchases',
    'expenses',
    'service_records',
    'sales_returns',
    'exchanges',
    'payments',
    'stock_movements'
  ]
  LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS created_by_name TEXT NOT NULL DEFAULT '''';',
        tbl
      );
    END IF;
  END LOOP;
END $$;
