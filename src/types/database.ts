export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'other'
export type PurchasePaymentMethod = PaymentMethod | 'credit'
export type ProductType = 'smartphone' | 'feature_phone' | 'accessory' | 'spare_part' | 'other'
export type VariantQualityLevel = 'basic' | 'standard' | 'premium'
export type ImeiStatus = 'available' | 'sold' | 'returned' | 'damaged' | 'reserved'
export type RepairJobStatus =
  | 'pending'
  | 'diagnosing'
  | 'waiting_for_parts'
  | 'in_progress'
  | 'completed'
  | 'delivered'
  | 'cancelled'

export interface Shop {
  id: string
  name: string
  address: string
  phone: string
  email: string
  gstin: string | null
  logo_url: string | null
  currency: string
  timezone: string
  date_format: string
  invoice_prefix: string
  invoice_footer: string
  created_at: string
  updated_at: string
}

export interface ProductCategory {
  id: string
  shop_id: string
  name: string
  description: string
  created_at: string
  updated_at: string
}

export interface StockLocation {
  id: string
  shop_id: string
  name: string
  code: string
  description: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ProductVariant {
  id: string
  shop_id: string
  product_id: string
  variant_name: string
  quality_level: VariantQualityLevel
  sku: string
  barcode: string
  purchase_price: number
  selling_price: number
  quantity: number
  min_stock_level: number
  location_id: string | null
  supplier_id: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ProductImei {
  id: string
  shop_id: string
  product_id: string
  variant_id: string | null
  imei_1: string
  imei_2: string
  serial_number: string
  purchase_id: string | null
  purchase_price: number
  selling_price: number
  warranty_months: number
  warranty_notes: string
  status: ImeiStatus
  location_id: string | null
  sale_id: string | null
  customer_id: string | null
  notes: string
  created_at: string
  updated_at: string
  products?: { name: string; brand: string; model: string; sku: string }
  customers?: { name: string; phone: string } | null
  stock_locations?: { name: string } | null
}

export interface LocationStockRow {
  id: string
  shop_id: string
  location_id: string
  product_id: string
  variant_id: string | null
  quantity: number
  updated_at: string
  products?: { name: string; sku: string; brand: string }
  product_variants?: { variant_name: string; quality_level: VariantQualityLevel; sku: string } | null
  stock_locations?: { name: string; code: string }
}

export interface StockTransfer {
  id: string
  shop_id: string
  product_id: string
  variant_id: string | null
  from_location_id: string
  to_location_id: string
  quantity: number
  reason: string
  transferred_at: string
  created_at: string
  products?: { name: string; sku: string }
  from_location?: { name: string }
  to_location?: { name: string }
}

export interface Product {
  id: string
  shop_id: string
  category_id: string | null
  subcategory?: string
  supplier_id?: string | null
  default_location_id?: string | null
  has_variants?: boolean
  product_type: ProductType
  name: string
  brand: string
  model: string
  sku: string
  barcode: string | null
  imei_number: string
  serial_number: string
  ram: string
  storage: string
  color: string
  purchase_price: number
  selling_price: number
  quantity: number
  min_stock_level: number
  warranty_months: number
  warranty_notes: string
  tax_rate: number
  description: string
  image_url: string
  is_active: boolean
  created_at: string
  updated_at: string
  last_purchased_at?: string
  product_variants?: ProductVariant[]
}

export interface Customer {
  id: string
  shop_id: string
  name: string
  phone: string
  email: string
  address: string
  notes: string
  created_at: string
  updated_at: string
}

export interface Supplier {
  id: string
  shop_id: string
  name: string
  company_name?: string
  gstin?: string
  contact_number: string
  email: string
  address: string
  notes: string
  created_at: string
  updated_at: string
}

export interface PurchaseItem {
  id: string
  shop_id: string
  purchase_id: string
  product_id: string
  variant_id?: string | null
  variant_name?: string
  product_name: string
  quantity: number
  unit_cost: number
  line_total: number
  created_at: string
}

export interface Purchase {
  id: string
  shop_id: string
  supplier_id: string | null
  supplier_name: string
  invoice_number: string
  purchase_date: string
  subtotal: number
  discount: number
  additional_charges: number
  total_amount: number
  paid_amount: number
  payment_status: 'paid' | 'partial' | 'unpaid'
  payment_method: PurchasePaymentMethod
  notes: string
  created_by_name?: string
  created_at: string
  purchase_items?: PurchaseItem[]
}

export interface Sale {
  id: string
  shop_id: string
  customer_id: string | null
  customer_name: string
  customer_phone: string
  invoice_number: string
  sale_date: string
  subtotal: number
  discount: number
  tax_amount: number
  total_amount: number
  paid_amount: number
  balance_due: number
  total_cost: number
  gross_profit: number
  payment_method: PaymentMethod
  payment_status: 'paid' | 'partial' | 'refunded' | 'cancelled'
  status: 'completed' | 'cancelled' | 'refunded'
  reversal_reason: string | null
  reversed_at: string | null
  notes: string
  created_by_name?: string
  created_at: string
}

export interface SaleItem {
  id: string
  shop_id: string
  sale_id: string
  product_id: string
  variant_id?: string | null
  variant_name?: string
  imei_id?: string | null
  product_name: string
  brand: string
  model: string
  sku: string
  imei_number: string
  serial_number: string
  warranty_months: number
  quantity: number
  unit_price: number
  unit_cost: number
  discount: number
  tax_rate: number
  tax_amount: number
  line_total: number
  line_profit: number
  created_at: string
  sales?: {
    invoice_number: string
    customer_name: string
    customer_phone: string
    sale_date: string
    status: string
  }
}

export interface ServiceCatalogItem {
  id: string
  shop_id: string
  name: string
  category: string
  service_type?: string
  quality_variant?: string
  parts_cost?: number
  labour_cost?: number
  estimated_minutes?: number
  warranty_months?: number
  service_charge: number
  estimated_cost: number
  description: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ServicePartUsed {
  product_id?: string | null
  variant_id?: string | null
  name: string
  qty: number
  cost: number
}

export interface ServiceRecord {
  id: string
  shop_id: string
  service_id: string | null
  customer_id: string | null
  job_number: string
  customer_name: string
  customer_phone: string
  device_brand: string
  mobile_model: string
  imei_number: string
  service_name: string
  problem_description: string
  device_condition?: string
  accessories_received?: string
  estimated_delivery_at?: string | null
  parts_used: ServicePartUsed[]
  parts_deducted?: boolean
  technician_notes: string
  service_notes: string
  service_charge: number
  estimated_cost: number
  paid_amount: number
  payment_status: 'paid' | 'pending' | 'partial'
  payment_method: PaymentMethod
  status: RepairJobStatus
  delivery_status: 'pending' | 'ready' | 'delivered'
  service_date: string
  delivered_at: string | null
  created_by_name?: string
  created_at: string
}

export interface StockMovement {
  id: string
  shop_id: string
  product_id: string
  variant_id?: string | null
  location_id?: string | null
  movement_type:
    | 'initial'
    | 'purchase'
    | 'sale'
    | 'adjustment_in'
    | 'adjustment_out'
    | 'sale_reversal'
    | 'transfer_in'
    | 'transfer_out'
    | 'damaged_return'
    | 'repair_part'
  quantity_change: number
  quantity_before: number
  quantity_after: number
  reference_type: string
  reference_id: string | null
  reason: string
  created_by_name?: string
  created_at: string
  products?: { name: string; sku: string; brand: string }
  stock_locations?: { name: string } | null
}

export interface Expense {
  id: string
  shop_id: string
  category: string
  title: string
  amount: number
  payment_method: PaymentMethod
  expense_date: string
  notes: string
  created_by_name?: string
  created_at: string
  updated_at: string
}

export interface PaymentRecord {
  id: string
  shop_id: string
  reference_type: 'sale' | 'purchase' | 'service' | 'sale_reversal'
  reference_id: string
  amount: number
  payment_method: string
  payment_status: string
  direction: 'in' | 'out'
  notes: string
  paid_at: string
  created_by_name?: string
  created_at: string
}

export interface ReturnLineItem {
  product_id: string | null
  product_name: string
  quantity: number
  unit_price: number
}

export interface SalesReturn {
  id: string
  shop_id: string
  sale_id: string | null
  invoice_number: string
  return_number: string
  customer_name: string
  customer_phone: string
  return_date: string
  reason: string
  refund_amount: number
  refund_method: PaymentMethod
  restock_items: boolean
  condition_status?: 'sellable' | 'damaged'
  items: ReturnLineItem[]
  notes: string
  created_by_name?: string
  created_at: string
}

export interface DailyCashClosing {
  id: string
  shop_id: string
  business_date: string
  opening_cash: number
  cash_sales: number
  upi_sales: number
  card_sales: number
  bank_transfer_sales: number
  other_sales: number
  cash_expenses: number
  cash_refunds: number
  cash_dues_collected: number
  cash_paid_suppliers: number
  expected_cash: number
  actual_cash: number
  difference: number
  notes: string
  closed_at: string
  created_at: string
}

export interface FeatureSettings {
  imei_tracking: boolean
  barcode_scanner: boolean
  product_variants: boolean
  stock_locations: boolean
  sales_returns: boolean
  product_exchange: boolean
  repair_management: boolean
  customer_due: boolean
  supplier_management: boolean
  expense_management: boolean
  daily_cash_closing: boolean
  profit_reports: boolean
  advanced_analytics: boolean
  warranty_tracking: boolean
  low_stock_alerts: boolean
  notifications: boolean
  excel_import_export: boolean
  backup_restore: boolean
  dark_mode: boolean
  allow_negative_stock: boolean
  show_creator_name: boolean
}

export interface DashboardWidgetSettings {
  show_payment_breakdown: boolean
  show_outstanding_dues: boolean
  show_recent_purchases: boolean
  show_daily_closing: boolean
  show_quick_modules: boolean
}

export type WeeklyBackupDatasetKey =
  | 'sales'
  | 'orders'
  | 'products'
  | 'purchases'
  | 'expenses'
  | 'payments'
  | 'repair_jobs'
  | 'customers'
  | 'suppliers'

export interface WeeklyBackupSettings {
  reminder_enabled: boolean
  auto_sync_google_sheet: boolean
  sheet_layout: 'single_partitioned' | 'multiple_tabs'
  datasets: WeeklyBackupDatasetKey[]
  category_ids: string[]
  google_sheet_url: string
  apps_script_webhook_url: string
  last_backup_weekend_key: string
  last_auto_sync_week_key?: string
  last_backup_at: string
}

export interface ExchangeRecord {
  id: string
  shop_id: string
  original_sale_id: string | null
  exchange_number: string
  exchange_date: string
  customer_name: string
  customer_phone: string
  returned_items: ReturnLineItem[]
  replacement_items: ReturnLineItem[]
  returned_total: number
  replacement_total: number
  net_difference: number
  payment_method: PaymentMethod
  restock_returned: boolean
  notes: string
  created_by_name?: string
  created_at: string
}

export interface AppNotification {
  id: string
  shop_id: string
  type: 'low_stock' | 'out_of_stock' | 'new_sale' | 'new_purchase' | 'service' | 'system'
  title: string
  message: string
  severity: 'info' | 'success' | 'warning' | 'error'
  entity_type: string | null
  entity_id: string | null
  is_read: boolean
  created_at: string
}

export interface AppSetting {
  id: string
  shop_id: string
  key: string
  value: Record<string, unknown>
  updated_at: string
}

export interface DashboardMetrics {
  today_sales: number
  today_product_sales: number
  today_service_income: number
  today_profit: number
  today_expenses: number
  total_products: number
  total_stock_value: number
  low_stock_count: number
  pending_repairs: number
  today_transactions: number
  cash_received?: number
  upi_received?: number
  card_bank_received?: number
  customer_outstanding?: number
  daily_closed?: boolean
}

export interface ShopOrder {
  id: string
  shop_id: string
  item_name: string
  customer_name: string
  customer_phone: string
  quantity: number
  notes: string
  status: 'pending' | 'ordered'
  ordered_at: string | null
  created_by_name?: string
  created_at: string
  updated_at: string
}

export interface CatalogOption {
  id: string
  shop_id?: string
  option_type: 'brand' | 'model' | 'accessory_type'
  name: string
  parent_brand: string
  is_active: boolean
  created_at?: string
}

export interface ProductFieldSettings {
  subcategory: boolean
  supplier_id: boolean
  default_location_id: boolean
  imei_number: boolean
  serial_number: boolean
  ram_gb: boolean
  storage_gb: boolean
  color: boolean
  tax_rate: boolean
  warranty_months: boolean
  description: boolean
  image_url: boolean
  show_cost_in_search: boolean
}
