import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Barcode,
  CreditCard,
  DatabaseBackup,
  FileText,
  History,
  IndianRupee,
  Package,
  PackagePlus,
  Receipt,
  RotateCcw,
  Search,
  ServerCrash,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
} from 'lucide-react'
import { useShop } from '../context/ShopContext'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { formatINR, formatISTDateTime } from '../lib/format'
import type { DashboardMetrics, Product, Purchase, Sale, ServiceRecord } from '../types/database'
import type { FeatureSettings } from '../types/database'
import { CreatorTag, PageHeader, PixelBadge, PixelButton, PixelCard, SkeletonBox } from '../components/ui/PixelComponents'

interface ModuleCardDef {
  title: string
  description: string
  to: string
  icon: React.ComponentType<{ className?: string }>
  accent: string
  feature?: keyof FeatureSettings
}

const POS_MODULES: ModuleCardDef[] = [
  { title: 'New Bill / POS', description: 'Fast cart, tax, discount & invoice', to: '/pos', icon: ShoppingCart, accent: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' },
  { title: 'Product Search', description: 'Search by name, SKU, barcode or IMEI', to: '/products/search', icon: Search, accent: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' },
  { title: 'Add New Product', description: 'Smartphones, IMEI, RAM/storage & parts', to: '/products/new', icon: PackagePlus, accent: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' },
  { title: 'Product Management', description: 'Full catalog CRUD, filter & sort', to: '/products', icon: Package, accent: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' },
  { title: 'Sales History', description: 'Invoices, thermal/A4 print & WhatsApp', to: '/sales/history', icon: History, accent: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  { title: 'Purchase Management', description: 'Supplier bills & automatic restock', to: '/purchases', icon: ShoppingBag, accent: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' },
  { title: 'Stock Management', description: 'Current stock, values & movement log', to: '/stock', icon: Warehouse, accent: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  { title: 'Stock Adjustment', description: 'Audited stock add/reduce with reasons', to: '/stock/adjustment', icon: SlidersHorizontal, accent: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300' },
  { title: 'Customers', description: 'Customer CRUD & purchase history', to: '/customers', icon: Users, accent: 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300' },
  { title: 'Suppliers', description: 'Distributors & purchase records', to: '/suppliers', icon: Truck, accent: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950 dark:text-fuchsia-300', feature: 'supplier_management' },
  { title: 'Mobile Service Management', description: 'Register repairs & service bills', to: '/services', icon: Wrench, accent: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300', feature: 'repair_management' },
  { title: 'Service Rates', description: 'Manage service rate cards & parts cost', to: '/services/rates', icon: ShieldCheck, accent: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300', feature: 'repair_management' },
  { title: 'Repair Job Tracking', description: 'Status, delivery, IMEI & service bills', to: '/services/jobs', icon: Smartphone, accent: 'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300', feature: 'repair_management' },
  { title: 'Expenses', description: 'Shop rent, bills & daily expenses', to: '/expenses', icon: Receipt, accent: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300', feature: 'expense_management' },
  { title: 'Payments', description: 'Cash/UPI/Card ledger & partial dues', to: '/payments', icon: CreditCard, accent: 'bg-lime-100 text-lime-700 dark:bg-lime-950 dark:text-lime-300' },
  { title: 'Sales Returns', description: 'Process returns, refunds & restocking', to: '/returns', icon: RotateCcw, accent: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300', feature: 'sales_returns' },
  { title: 'Exchange Management', description: 'Swap returned items for replacements', to: '/exchanges', icon: ArrowLeftRight, accent: 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300', feature: 'product_exchange' },
  { title: 'Barcode Management', description: 'Assign barcodes & print label stickers', to: '/barcodes', icon: Barcode, accent: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300', feature: 'barcode_scanner' },
  { title: 'Reports', description: 'Sales, tax, discounts & CSV exports', to: '/reports', icon: FileText, accent: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  { title: 'Profit & Loss', description: 'COGS, service margin & net P&L', to: '/reports/profit-loss', icon: BarChart3, accent: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300', feature: 'profit_reports' },
  { title: 'Daily Cash Summary', description: 'Cash drawer, UPI, card & outflows', to: '/reports/daily-cash', icon: Wallet, accent: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300', feature: 'daily_cash_closing' },
  { title: 'Low Stock Alerts', description: 'Out-of-stock & reorder threshold list', to: '/alerts/low-stock', icon: AlertTriangle, accent: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', feature: 'low_stock_alerts' },
  { title: 'Warranty Tracking', description: 'Track warranty validity by IMEI / bill', to: '/warranty', icon: ShieldCheck, accent: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300', feature: 'warranty_tracking' },
  { title: 'Settings', description: 'Galaxy Mobiles profile & print setup', to: '/settings', icon: Settings, accent: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  { title: 'Backup & Restore', description: 'Export CSVs & full JSON restore', to: '/backup', icon: DatabaseBackup, accent: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300', feature: 'backup_restore' },
]

export function DashboardPage() {
  const { shop, health, isFeatureEnabled, dashboardWidgets, isOnline, queuedBills, syncingOffline, syncQueuedBills, syncTick } = useShop()
  const navigate = useNavigate()

  const cachedDash = readCache<{
    metrics: DashboardMetrics
    recentSales: Sale[]
    recentPurchases?: Purchase[]
    lowStockProducts: Product[]
    pendingRepairs: ServiceRecord[]
  }>('dashboard')
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(cachedDash?.metrics || null)
  const [recentSales, setRecentSales] = useState<Sale[]>(cachedDash?.recentSales || [])
  const [recentPurchases, setRecentPurchases] = useState<Purchase[]>(cachedDash?.recentPurchases || [])
  const [lowStockProducts, setLowStockProducts] = useState<Product[]>(cachedDash?.lowStockProducts || [])
  const [pendingRepairs, setPendingRepairs] = useState<ServiceRecord[]>(cachedDash?.pendingRepairs || [])
  const [loading, setLoading] = useState(!cachedDash)

  const loadDashboard = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const { data } = await apiGetWithCache<{
        metrics: DashboardMetrics
        recentSales: Sale[]
        recentPurchases?: Purchase[]
        lowStockProducts: Product[]
        pendingRepairs: ServiceRecord[]
      }>('dashboard', '/api/dashboard')
      setMetrics(data.metrics)
      setRecentSales(data.recentSales || [])
      setRecentPurchases(data.recentPurchases || [])
      setLowStockProducts(data.lowStockProducts || [])
      setPendingRepairs(data.pendingRepairs || [])
    } catch {
      // handled gracefully
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline])

  useEffect(() => {
    loadDashboard()
  }, [loadDashboard, syncTick])

  const kpis = [
    {
      label: "Today's Total Sales",
      value: loading ? '—' : formatINR(metrics?.today_sales ?? 0),
      sub: `${formatINR(metrics?.today_product_sales ?? 0)} retail + ${formatINR(metrics?.today_service_income ?? 0)} service`,
      icon: IndianRupee,
      tone: 'bg-blue-50 text-[#1a73e8] dark:bg-blue-950/50 dark:text-blue-300',
    },
    {
      label: "Today's Net Profit",
      value: loading ? '—' : formatINR(metrics?.today_profit ?? 0),
      sub: `After ${formatINR(metrics?.today_expenses ?? 0)} expenses`,
      icon: TrendingUp,
      tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    },
    {
      label: 'Total Products & Stock Value',
      value: loading ? '—' : `${metrics?.total_products ?? 0} SKUs`,
      sub: `Cost Value: ${formatINR(metrics?.total_stock_value ?? 0)}`,
      icon: Warehouse,
      tone: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
    },
    {
      label: 'Alerts & Pending Repairs',
      value: loading ? '—' : `${metrics?.low_stock_count ?? 0} Low • ${metrics?.pending_repairs ?? 0} Jobs`,
      sub: `${metrics?.today_transactions ?? 0} sales billed today`,
      icon: AlertTriangle,
      tone: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    },
  ]

  const visibleModules = POS_MODULES.filter((m) => !m.feature || isFeatureEnabled(m.feature))

  return (
    <div className="space-y-4">
      <PageHeader
        title="POS Main Dashboard"
        subtitle={`${shop?.name || 'GALAXY MOBILES'} • Single-Shop POS Overview`}
        breadcrumbs={[{ label: 'Dashboard' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton size="sm" variant="secondary" onClick={() => navigate('/services')}>
              <Wrench className="h-3.5 w-3.5 text-[#0b57d0] dark:text-[#a8c7fa]" />
              New Repair Job
            </PixelButton>
            <PixelButton size="sm" onClick={() => navigate('/pos')}>
              <ShoppingCart className="h-3.5 w-3.5" />
              New Bill / POS
            </PixelButton>
          </div>
        }
      />

      {/* Server Config Notice (shown only when backend service_role key isn't set yet) */}
      {!health.ok && (
        <PixelCard className="border-amber-300 bg-amber-50/90 p-3.5 sm:p-4 dark:border-amber-800/70 dark:bg-amber-950/30">
          <div className="flex items-start gap-2.5">
            <ServerCrash className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1 text-xs text-amber-900 dark:text-amber-200/90">
              <p className="text-xs sm:text-sm font-semibold text-amber-950 dark:text-amber-200">
                Server Database Configuration Required
              </p>
              <p>{health.message}</p>
              <p>
                Add <code className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[11px] dark:bg-amber-900/50 dark:text-amber-100">SUPABASE_SERVICE_ROLE_KEY</code> to{' '}
                <code className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[11px] dark:bg-amber-900/50 dark:text-amber-100">.env</code> (server-only, never{' '}
                <code className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[11px] dark:bg-amber-900/50 dark:text-amber-100">VITE_*</code>) and run SQL migrations <code className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[11px] dark:bg-amber-900/50 dark:text-amber-100">0004</code>–<code className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[11px] dark:bg-amber-900/50 dark:text-amber-100">0007</code> in Supabase.
              </p>
            </div>
          </div>
        </PixelCard>
      )}

      {/* Offline Queued Bills Notice */}
      {queuedBills.length > 0 && (
        <PixelCard className="border-amber-300 bg-amber-50/90 p-3.5 dark:border-amber-800/70 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <p className="font-semibold text-xs sm:text-sm">
                {queuedBills.length} Offline POS Bill(s) Waiting to Sync
              </p>
              <p>These bills are stored locally on this device and have not been written to Supabase yet.</p>
            </div>
            <PixelButton size="sm" loading={syncingOffline} disabled={!isOnline} onClick={syncQueuedBills}>
              {isOnline ? 'Sync Now' : 'Waiting for Internet'}
            </PixelButton>
          </div>
        </PixelCard>
      )}

      {/* Top KPI Cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => <SkeletonBox key={i} className="h-28 rounded-2xl" />)
          : kpis.map((item) => {
              const Icon = item.icon
              return (
                <PixelCard key={item.label} className="p-3.5 sm:p-4">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">
                        {item.label}
                      </p>
                      <p className="mt-1.5 text-lg sm:text-2xl font-semibold tracking-tight text-[var(--pixel-text)]">
                        {item.value}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-[var(--pixel-text-muted)]">{item.sub}</p>
                    </div>
                    <div className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl ${item.tone}`}>
                      <Icon className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    </div>
                  </div>
                </PixelCard>
              )
            })}
      </section>

      {/* Payment Methods, Customer Dues & Daily Closing Summary Strip */}
      {(dashboardWidgets.show_payment_breakdown ||
        dashboardWidgets.show_outstanding_dues ||
        dashboardWidgets.show_daily_closing) && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {dashboardWidgets.show_payment_breakdown && (
            <>
              <PixelCard className="p-3.5">
                <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Cash Received</p>
                <p className="mt-1 text-base font-semibold text-emerald-600">{formatINR(metrics?.cash_received ?? 0)}</p>
              </PixelCard>
              <PixelCard className="p-3.5">
                <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">UPI Received</p>
                <p className="mt-1 text-base font-semibold text-[#0b57d0] dark:text-[#a8c7fa]">{formatINR(metrics?.upi_received ?? 0)}</p>
              </PixelCard>
              <PixelCard className="p-3.5">
                <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Card / Bank</p>
                <p className="mt-1 text-base font-semibold">{formatINR(metrics?.card_bank_received ?? 0)}</p>
              </PixelCard>
            </>
          )}
          {dashboardWidgets.show_outstanding_dues && isFeatureEnabled('customer_due') && (
            <PixelCard onClick={() => navigate('/customers')} className="p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Customer Dues</p>
              <p className="mt-1 text-base font-semibold text-rose-600">{formatINR(metrics?.customer_outstanding ?? 0)}</p>
            </PixelCard>
          )}
          {dashboardWidgets.show_daily_closing && isFeatureEnabled('daily_cash_closing') && (
            <PixelCard onClick={() => navigate('/reports/daily-cash')} className="p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Daily Cash Register</p>
              <div className="mt-1.5">
                <PixelBadge tone={metrics?.daily_closed ? 'green' : 'amber'}>
                  {metrics?.daily_closed ? 'Day Closed' : 'Register Open'}
                </PixelBadge>
              </div>
            </PixelCard>
          )}
        </section>
      )}

      {/* Compact App-Icon Shop Operations Grid */}
      {dashboardWidgets.show_quick_modules && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-semibold text-[var(--pixel-text)]">
              All Shop Operations ({visibleModules.length})
            </h2>
            <span className="text-[11px] text-[var(--pixel-text-muted)]">Tap any option to open</span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
            {visibleModules.map((card) => {
              const Icon = card.icon
              return (
                <button
                  key={card.to}
                  type="button"
                  onClick={() => navigate(card.to)}
                  title={card.description}
                  className="group flex flex-col items-center gap-1.5 rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-2.5 sm:p-3 text-center transition-all hover:border-[#0b57d0]/40 hover:bg-[var(--pixel-surface-container)] active:scale-95 cursor-pointer"
                >
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.accent}`}>
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <span className="line-clamp-2 text-[11px] sm:text-xs font-medium leading-tight text-[var(--pixel-text)]">
                    {card.title}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Recent Purchases Widget (if enabled) */}
      {dashboardWidgets.show_recent_purchases && recentPurchases.length > 0 && (
        <PixelCard className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-semibold text-[var(--pixel-text)]">Recent Purchases</h2>
            <button type="button" onClick={() => navigate('/purchases')} className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] hover:underline cursor-pointer">
              View All
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {recentPurchases.slice(0, 3).map((pur) => (
              <div key={pur.id} className="rounded-xl bg-[var(--pixel-surface-container)] p-2.5 text-xs flex justify-between items-center">
                <div className="min-w-0">
                  <p className="font-medium truncate">{pur.invoice_number}</p>
                  <p className="text-[var(--pixel-text-muted)] truncate">{pur.supplier_name || 'Direct'}</p>
                </div>
                <span className="font-semibold">{formatINR(pur.total_amount)}</span>
              </div>
            ))}
          </div>
        </PixelCard>
      )}

      {/* Live Activity Panels: Recent Sales, Low Stock, Pending Repairs */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <PixelCard className="p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-semibold text-[var(--pixel-text)]">Recent Sales</h2>
            <button
              type="button"
              onClick={() => navigate('/sales/history')}
              className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {recentSales.length === 0 ? (
            <p className="py-5 text-center text-xs sm:text-sm text-[var(--pixel-text-muted)]">No sales recorded yet.</p>
          ) : (
            <div className="divide-y divide-[var(--pixel-border)]">
              {recentSales.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => navigate(`/sales/invoice/${s.id}`)}
                  className="flex w-full items-center justify-between py-2.5 text-left text-xs hover:bg-[var(--pixel-surface-container)] rounded-xl px-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-medium text-[var(--pixel-text)]">{s.invoice_number}</p>
                    <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                      {s.customer_name || 'Walk-in'} • {formatISTDateTime(s.sale_date)}
                    </p>
                    <CreatorTag name={s.created_by_name} show={isFeatureEnabled('show_creator_name')} />
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs sm:text-sm font-semibold text-[var(--pixel-text)]">{formatINR(s.total_amount)}</p>
                    <PixelBadge tone={s.payment_status === 'paid' ? 'green' : 'amber'}>
                      {s.payment_status}
                    </PixelBadge>
                  </div>
                </button>
              ))}
            </div>
          )}
        </PixelCard>

        <PixelCard className="p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-semibold text-[var(--pixel-text)]">Low Stock Alerts</h2>
            <button
              type="button"
              onClick={() => navigate('/alerts/low-stock')}
              className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {lowStockProducts.length === 0 ? (
            <p className="py-5 text-center text-xs sm:text-sm text-[var(--pixel-text-muted)]">All stock levels healthy.</p>
          ) : (
            <div className="divide-y divide-[var(--pixel-border)]">
              {lowStockProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(`/products/${p.id}`)}
                  className="flex w-full items-center justify-between py-2.5 text-left text-xs hover:bg-[var(--pixel-surface-container)] rounded-xl px-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-medium text-[var(--pixel-text)]">{p.name}</p>
                    <p className="text-[11px] text-[var(--pixel-text-muted)]">Min: {p.min_stock_level}</p>
                  </div>
                  <PixelBadge tone={p.quantity === 0 ? 'red' : 'amber'}>
                    {p.quantity === 0 ? 'Out' : `${p.quantity} left`}
                  </PixelBadge>
                </button>
              ))}
            </div>
          )}
        </PixelCard>

        <PixelCard className="p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-semibold text-[var(--pixel-text)]">Active Repair Jobs</h2>
            <button
              type="button"
              onClick={() => navigate('/services/jobs')}
              className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] hover:underline cursor-pointer"
            >
              Track All
            </button>
          </div>
          {pendingRepairs.length === 0 ? (
            <p className="py-5 text-center text-xs sm:text-sm text-[var(--pixel-text-muted)]">No pending repair jobs.</p>
          ) : (
            <div className="divide-y divide-[var(--pixel-border)]">
              {pendingRepairs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate('/services/jobs')}
                  className="flex w-full items-center justify-between py-2.5 text-left text-xs hover:bg-[var(--pixel-surface-container)] rounded-xl px-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-medium text-[var(--pixel-text)]">
                      {r.mobile_model} — {r.service_name}
                    </p>
                    <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                      {r.customer_name || 'Walk-in'} {r.job_number ? `• ${r.job_number}` : ''}
                    </p>
                  </div>
                  <PixelBadge tone={r.status === 'in_progress' ? 'blue' : 'amber'}>
                    {r.status.replace('_', ' ')}
                  </PixelBadge>
                </button>
              ))}
            </div>
          )}
        </PixelCard>
      </section>
    </div>
  )
}
