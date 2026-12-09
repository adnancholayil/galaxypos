import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, FileText, Printer, Search } from 'lucide-react'
import { jsPDF } from 'jspdf'
import { apiDownload, apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import {
  downloadTextFile,
  formatINR,
  formatISTDateTime,
  PAYMENT_METHOD_LABELS,
  roundMoney,
  toCSV,
  toISTDateString,
} from '../lib/format'
import type { Expense, PaymentRecord, Product, Purchase, Sale, SalesReturn, ServiceRecord } from '../types/database'
import { PageHeader, PaginationBar, PixelBadge, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

type ReportMode = 'daily' | 'weekly' | 'monthly' | 'range'

interface AnalyticsPayload {
  productSales: Array<{ product_id: string; name: string; quantity: number; revenue: number; profit: number }>
  categorySales: Array<{ category: string; quantity: number; revenue: number; profit: number }>
  deadStock: Array<{ id: string; name: string; sku: string; quantity: number; purchase_price: number }>
  locationValuation: Array<{ location: string; units: number; costValue: number }>
}

export function DailyReportPage() {
  const { health, isFeatureEnabled, syncTick } = useShop()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [mode, setMode] = useState<ReportMode>('daily')
  const [selectedDay, setSelectedDay] = useState(() => toISTDateString())
  const [selectedMonth, setSelectedMonth] = useState(() => toISTDateString().slice(0, 7))
  const [rangeStart, setRangeStart] = useState(() => toISTDateString())
  const [rangeEnd, setRangeEnd] = useState(() => toISTDateString())

  const [sales, setSales] = useState<Sale[]>([])
  const [unitsSold, setUnitsSold] = useState(0)
  const [services, setServices] = useState<ServiceRecord[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [returns, setReturns] = useState<SalesReturn[]>([])
  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null)
  const [salesSearch, setSalesSearch] = useState('')
  const [salesPage, setSalesPage] = useState(1)
  const salesPageSize = 8
  const [loading, setLoading] = useState(true)

  const activeRange = useMemo(() => {
    if (mode === 'daily') return { start: selectedDay, end: selectedDay }
    if (mode === 'weekly') {
      const [y, m, d] = selectedDay.split('-').map(Number)
      const utcStart = new Date(Date.UTC(y, m - 1, d - 6))
      const startStr = `${utcStart.getUTCFullYear()}-${String(utcStart.getUTCMonth() + 1).padStart(2, '0')}-${String(utcStart.getUTCDate()).padStart(2, '0')}`
      return { start: startStr, end: selectedDay }
    }
    if (mode === 'monthly') {
      const [y, m] = selectedMonth.split('-').map(Number)
      const lastDay = new Date(y, m, 0).getDate()
      return { start: `${selectedMonth}-01`, end: `${selectedMonth}-${String(lastDay).padStart(2, '0')}` }
    }
    return { start: rangeStart, end: rangeEnd }
  }, [mode, selectedDay, selectedMonth, rangeStart, rangeEnd])

  const loadReport = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    const summaryCacheKey = `report_summary_${activeRange.start}_${activeRange.end}`
    const cachedSummary = readCache<{
      sales: Sale[]
      unitsSold: number
      services: ServiceRecord[]
      expenses: Expense[]
      returns: SalesReturn[]
      payments: PaymentRecord[]
    }>(summaryCacheKey)
    if (cachedSummary) {
      setSales(cachedSummary.sales || [])
      setUnitsSold(cachedSummary.unitsSold || 0)
      setServices(cachedSummary.services || [])
      setExpenses(cachedSummary.expenses || [])
      setReturns(cachedSummary.returns || [])
      setPayments(cachedSummary.payments || [])
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const [resWrap, anaWrap, prodWrap, purWrap] = await Promise.all([
        apiGetWithCache<{
          sales: Sale[]
          unitsSold: number
          services: ServiceRecord[]
          expenses: Expense[]
          returns: SalesReturn[]
          payments: PaymentRecord[]
        }>(
          summaryCacheKey,
          `/api/reports/summary?start=${encodeURIComponent(activeRange.start)}&end=${encodeURIComponent(activeRange.end)}`
        ),
        isFeatureEnabled('advanced_analytics')
          ? apiGetWithCache<AnalyticsPayload>(
              `report_analytics_${activeRange.start}_${activeRange.end}`,
              `/api/reports/analytics?start=${encodeURIComponent(activeRange.start)}&end=${encodeURIComponent(activeRange.end)}`
            ).catch(() => null)
          : Promise.resolve(null),
        apiGetWithCache<{ products: Product[] }>('products', '/api/products').catch(() => ({ data: { products: [] } })),
        apiGetWithCache<{ purchases: Purchase[] }>('purchases', '/api/purchases').catch(() => ({ data: { purchases: [] } })),
      ])
      const res = resWrap.data
      setSales(res.sales || [])
      setUnitsSold(res.unitsSold || 0)
      setServices(res.services || [])
      setExpenses(res.expenses || [])
      setReturns(res.returns || [])
      setPayments(res.payments || [])
      setProducts(prodWrap.data.products || [])
      setPurchases(purWrap.data.purchases || [])
      setAnalytics(anaWrap?.data || null)
      setSalesPage(1)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load reports', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, activeRange, isFeatureEnabled, showToast])

  useEffect(() => {
    loadReport()
  }, [loadReport, syncTick])

  const summary = useMemo(() => {
    const productRevenue = roundMoney(sales.reduce((s, r) => s + Number(r.total_amount || 0), 0))
    const cashCollectedFromSales = roundMoney(sales.reduce((s, r) => s + Number(r.paid_amount ?? r.total_amount ?? 0), 0))
    const unpaidCustomerDues = roundMoney(sales.reduce((s, r) => s + Number(r.balance_due || 0), 0))
    const totalCost = roundMoney(sales.reduce((s, r) => s + Number(r.total_cost || 0), 0))
    const returnsTotal = roundMoney(returns.reduce((s, r) => s + Number(r.refund_amount || 0), 0))
    const expensesTotal = roundMoney(expenses.reduce((s, r) => s + Number(r.amount || 0), 0))
    const grossProductProfit = roundMoney(sales.reduce((s, r) => s + Number(r.gross_profit || 0), 0) - returnsTotal)
    const totalTax = roundMoney(sales.reduce((s, r) => s + Number(r.tax_amount || 0), 0))
    const totalDiscounts = roundMoney(sales.reduce((s, r) => s + Number(r.discount || 0), 0))
    const serviceIncome = roundMoney(services.reduce((s, r) => s + Number(r.service_charge || 0), 0))
    const serviceCost = roundMoney(services.reduce((s, r) => s + Number(r.estimated_cost || 0), 0))
    const totalRevenue = roundMoney(productRevenue + serviceIncome - returnsTotal)
    const netProfit = roundMoney(grossProductProfit + (serviceIncome - serviceCost) - expensesTotal)

    const periodPurchases = purchases.filter((p) => {
      const pDate = toISTDateString(new Date(p.purchase_date))
      return pDate >= activeRange.start && pDate <= activeRange.end
    })
    const purchaseTotal = roundMoney(periodPurchases.reduce((s, p) => s + Number(p.total_amount || 0), 0))

    const totalStockValue = roundMoney(products.reduce((s, p) => s + Number(p.purchase_price || 0) * Number(p.quantity || 0), 0))
    const lowStockCount = products.filter((p) => p.quantity <= p.min_stock_level).length

    const paymentBreakdown: Record<string, number> = { cash: 0, upi: 0, card: 0, bank_transfer: 0, other: 0 }
    for (const p of payments) {
      if (p.direction === 'in') {
        paymentBreakdown[p.payment_method] = roundMoney((paymentBreakdown[p.payment_method] || 0) + Number(p.amount || 0))
      }
    }

    return {
      totalTransactions: sales.length,
      unitsSold,
      productRevenue,
      returnsTotal,
      expensesTotal,
      netProfit,
      purchaseCount: periodPurchases.length,
      purchaseTotal,
      totalStockValue,
      lowStockCount,
      cashCollectedFromSales,
      unpaidCustomerDues,
      totalCost,
      grossProductProfit,
      totalTax,
      serviceIncome,
      totalRevenue,
      totalDiscounts,
      paymentBreakdown,
    }
  }, [sales, services, expenses, returns, payments, products, purchases, unitsSold, activeRange])

  const handleExportCsv = () => {
    const csv = toCSV(sales as unknown as Record<string, unknown>[])
    downloadTextFile(`galaxy-mobiles-report-${activeRange.start}-to-${activeRange.end}.csv`, csv || 'No sales', 'text/csv;charset=utf-8;')
  }

  const handleExportXlsx = async () => {
    try {
      await apiDownload(
        `/api/export/sales?format=xlsx&start=${encodeURIComponent(activeRange.start)}&end=${encodeURIComponent(activeRange.end)}`,
        `galaxy-mobiles-sales-${activeRange.start}-to-${activeRange.end}.xlsx`
      )
      showToast('Excel sales report downloaded', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Excel export failed', 'error')
    }
  }

  const handleDownloadPdf = () => {
    const doc = new jsPDF()
    doc.setFontSize(15)
    doc.text('GALAXY MOBILES — Business Summary Report', 14, 18)
    doc.setFontSize(10)
    doc.text(`Period: ${activeRange.start} to ${activeRange.end} (IST)`, 14, 25)
    const rows = [
      ['Net Total Revenue', formatINR(summary.totalRevenue)],
      ['Product Sales', `${formatINR(summary.productRevenue)} (${summary.totalTransactions} bills)`],
      ['Service Income', `${formatINR(summary.serviceIncome)} (${services.length} jobs)`],
      ['Sales Returns', formatINR(summary.returnsTotal)],
      ['Expenses', formatINR(summary.expensesTotal)],
      ['Net Profit', formatINR(summary.netProfit)],
      ['Purchases (Period)', `${formatINR(summary.purchaseTotal)} (${summary.purchaseCount} orders)`],
      ['Current Inventory Value', `${formatINR(summary.totalStockValue)} (${products.length} items)`],
    ]
    let y = 36
    rows.forEach(([label, val]) => {
      doc.text(label, 14, y)
      doc.text(val, 190, y, { align: 'right' })
      y += 8
    })
    doc.save(`galaxy-report-${activeRange.start}-to-${activeRange.end}.pdf`)
    showToast('Report PDF downloaded', 'success')
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales & Business Reports"
        subtitle={`Period: ${activeRange.start} to ${activeRange.end} (IST)`}
        breadcrumbs={[{ label: 'Reports' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton size="sm" variant="tonal" onClick={handleDownloadPdf}>
              <FileText className="h-4 w-4" />
              Save PDF
            </PixelButton>
            <PixelButton size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print
            </PixelButton>
            <PixelButton size="sm" variant="tonal" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              CSV
            </PixelButton>
            <PixelButton size="sm" onClick={handleExportXlsx}>
              <Download className="h-4 w-4" />
              Excel (.xlsx)
            </PixelButton>
          </div>
        }
      />

      <PixelCard className="no-print space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          {(['daily', 'weekly', 'monthly', 'range'] as ReportMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold capitalize cursor-pointer ${
                mode === m ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'bg-[var(--pixel-surface-container)] text-[var(--pixel-text-muted)]'
              }`}
            >
              {m === 'range' ? 'Custom Range' : `${m} Report`}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(mode === 'daily' || mode === 'weekly') && (
            <PixelInput
              label={mode === 'weekly' ? 'Week Ending Date (IST)' : 'Select Date (IST)'}
              type="date"
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
            />
          )}
          {mode === 'monthly' && <PixelInput label="Select Month" type="month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} />}
          {mode === 'range' && (
            <>
              <PixelInput label="From Date" type="date" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} />
              <PixelInput label="To Date" type="date" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} />
            </>
          )}
        </div>
      </PixelCard>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <PixelCard className="p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">Total Revenue (All)</p>
          <p className="mt-1.5 text-2xl font-bold">{loading ? '—' : formatINR(summary.totalRevenue)}</p>
          <p className="mt-1 text-xs text-slate-500">Retail + Service Income</p>
        </PixelCard>
        <PixelCard className="p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">Product Sales</p>
          <p className="mt-1.5 text-2xl font-bold">{loading ? '—' : formatINR(summary.productRevenue)}</p>
          <p className="mt-1 text-xs text-slate-500">{summary.totalTransactions} bills • {summary.unitsSold} units</p>
        </PixelCard>
        <PixelCard className="p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">Tax & Discounts</p>
          <p className="mt-1.5 text-2xl font-bold">{loading ? '—' : formatINR(summary.totalTax)}</p>
          <p className="mt-1 text-xs text-slate-500">Discounts: {formatINR(summary.totalDiscounts)}</p>
        </PixelCard>
        <PixelCard className="p-5">
          <p className="text-xs font-semibold uppercase text-emerald-700">Net Profit Summary</p>
          <p className={`mt-1.5 text-2xl font-bold ${summary.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {loading ? '—' : formatINR(summary.netProfit)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Service: {formatINR(summary.serviceIncome)} • Exp: {formatINR(summary.expensesTotal)}
          </p>
        </PixelCard>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <PixelCard className="p-4">
          <p className="text-xs font-semibold uppercase text-[var(--pixel-text-muted)]">Stock Valuation</p>
          <p className="mt-1 text-xl font-bold">{formatINR(summary.totalStockValue)}</p>
          <p className="mt-0.5 text-xs text-[var(--pixel-text-muted)]">{products.length} active items</p>
        </PixelCard>
        <PixelCard className="p-4">
          <p className="text-xs font-semibold uppercase text-amber-600">Low / Out of Stock</p>
          <p className="mt-1 text-xl font-bold text-amber-600">{summary.lowStockCount} items</p>
          <p className="mt-0.5 text-xs text-[var(--pixel-text-muted)]">Check Low Stock alerts to reorder</p>
        </PixelCard>
        <PixelCard className="p-4">
          <p className="text-xs font-semibold uppercase text-[var(--pixel-text-muted)]">Purchases (Period)</p>
          <p className="mt-1 text-xl font-bold">{formatINR(summary.purchaseTotal)}</p>
          <p className="mt-0.5 text-xs text-[var(--pixel-text-muted)]">{summary.purchaseCount} supplier order(s)</p>
        </PixelCard>
      </div>

      <PixelCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold">Received Payments Breakdown (Unpaid Dues Excluded)</h3>
          <span className="text-xs font-extrabold text-rose-600">
            Unpaid Customer Dues: {formatINR(summary.unpaidCustomerDues)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {Object.entries(summary.paymentBreakdown).map(([method, amt]) => (
            <div key={method} className="rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] p-3.5">
              <p className="text-xs font-semibold text-[var(--pixel-text-muted)]">{PAYMENT_METHOD_LABELS[method] || method}</p>
              <p className="mt-1 text-base font-extrabold">{formatINR(amt)}</p>
            </div>
          ))}
        </div>
      </PixelCard>

      {analytics && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <PixelCard className="p-5 space-y-3">
            <h3 className="text-base font-extrabold">Product-Wise Sales &amp; Profit</h3>
            {analytics.productSales.length === 0 ? (
              <p className="text-xs text-[var(--pixel-text-muted)]">No product sales in selected period.</p>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--pixel-border)] text-xs">
                {analytics.productSales.map((p) => (
                  <div key={p.product_id} className="flex justify-between py-2">
                    <span className="font-bold">{p.name} ({p.quantity} qty)</span>
                    <span>Rev {formatINR(p.revenue)} • <strong className="text-emerald-600">Profit {formatINR(p.profit)}</strong></span>
                  </div>
                ))}
              </div>
            )}
          </PixelCard>

          <PixelCard className="p-5 space-y-3">
            <h3 className="text-base font-extrabold">Category-Wise &amp; Location Stock Valuation</h3>
            <div className="space-y-3 text-xs">
              <div>
                <p className="font-bold uppercase text-[var(--pixel-text-muted)] mb-1">By Category</p>
                {analytics.categorySales.length === 0 ? (
                  <p className="text-[var(--pixel-text-muted)]">No category data.</p>
                ) : (
                  analytics.categorySales.map((c) => (
                    <div key={c.category} className="flex justify-between py-1">
                      <span className="font-semibold">{c.category} ({c.quantity} sold)</span>
                      <span className="font-bold">{formatINR(c.revenue)}</span>
                    </div>
                  ))
                )}
              </div>
              {analytics.locationValuation.length > 0 && (
                <div className="pt-2 border-t border-[var(--pixel-border)]">
                  <p className="font-bold uppercase text-[var(--pixel-text-muted)] mb-1">Location-Wise Valuation</p>
                  {analytics.locationValuation.map((lv) => (
                    <div key={lv.location} className="flex justify-between py-1">
                      <span className="font-semibold">{lv.location} ({lv.units} units)</span>
                      <span className="font-bold">{formatINR(lv.costValue)}</span>
                    </div>
                  ))}
                </div>
              )}
              {analytics.deadStock.length > 0 && (
                <div className="pt-2 border-t border-[var(--pixel-border)]">
                  <p className="font-bold uppercase text-amber-600 mb-1">Dead Stock (Unsold 60+ Days)</p>
                  {analytics.deadStock.slice(0, 6).map((d) => (
                    <div key={d.id} className="flex justify-between py-1">
                      <span>{d.name}</span>
                      <span>{d.quantity} units ({formatINR(d.quantity * d.purchase_price)})</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </PixelCard>
        </div>
      )}
      <PixelCard className="overflow-hidden">
        <div className="border-b border-[var(--pixel-border)] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold">Sales History ({sales.length})</h3>
            <span className="text-xs text-[var(--pixel-text-muted)]">Tap invoice to view / print</span>
          </div>
          <div className="w-full sm:w-64">
            <PixelInput
              placeholder="Search invoices or customers..."
              value={salesSearch}
              onChange={(e) => {
                setSalesSearch(e.target.value)
                setSalesPage(1)
              }}
              leftIcon={<Search className="h-3.5 w-3.5" />}
            />
          </div>
        </div>
        {(() => {
          const q = salesSearch.trim().toLowerCase()
          const filteredReportSales = !q
            ? sales
            : sales.filter(
                (s) =>
                  s.invoice_number.toLowerCase().includes(q) ||
                  (s.customer_name || '').toLowerCase().includes(q) ||
                  (s.customer_phone || '').toLowerCase().includes(q)
              )
          if (filteredReportSales.length === 0) {
            return (
              <p className="px-5 py-6 text-center text-xs text-[var(--pixel-text-muted)]">
                {salesSearch ? 'No matching invoices in this period.' : 'No completed sales in this period.'}
              </p>
            )
          }
          const totalSalesPages = Math.max(1, Math.ceil(filteredReportSales.length / salesPageSize))
          const safeSalesPage = Math.min(salesPage, totalSalesPages)
          return (
            <>
              <div className="divide-y divide-[var(--pixel-border)]">
                {filteredReportSales
                  .slice((safeSalesPage - 1) * salesPageSize, safeSalesPage * salesPageSize)
                  .map((s) => (
                    <div
                      key={s.id}
                      onClick={() => navigate(`/sales/invoice/${s.id}`)}
                      className="flex items-center justify-between px-5 py-3 text-xs sm:text-sm hover:bg-[var(--pixel-surface-container)]/50 cursor-pointer"
                    >
                      <div>
                        <p className="font-semibold text-[var(--pixel-text)]">
                          {s.invoice_number} — {s.customer_name || 'Walk-in'}
                        </p>
                        <p className="text-[11px] text-[var(--pixel-text-muted)]">{formatISTDateTime(s.sale_date)}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold">{formatINR(s.total_amount)}</p>
                        <PixelBadge tone={s.balance_due > 0 ? 'amber' : 'green'}>
                          {PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}
                        </PixelBadge>
                      </div>
                    </div>
                  ))}
              </div>
              <PaginationBar
                page={safeSalesPage}
                totalPages={totalSalesPages}
                totalItems={filteredReportSales.length}
                pageSize={salesPageSize}
                onPageChange={setSalesPage}
              />
            </>
          )
        })()}
      </PixelCard>
    </div>
  )
}
