import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { apiDownload, apiGet } from '../lib/api'
import { useShop } from '../context/ShopContext'
import {
  downloadTextFile,
  formatINR,
  PAYMENT_METHOD_LABELS,
  roundMoney,
  toCSV,
  toISTDateString,
} from '../lib/format'
import type { Sale, ServiceRecord } from '../types/database'
import { PageHeader, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

type ReportMode = 'daily' | 'weekly' | 'monthly' | 'range'

interface AnalyticsPayload {
  productSales: Array<{ product_id: string; name: string; quantity: number; revenue: number; profit: number }>
  categorySales: Array<{ category: string; quantity: number; revenue: number; profit: number }>
  deadStock: Array<{ id: string; name: string; sku: string; quantity: number; purchase_price: number }>
  locationValuation: Array<{ location: string; units: number; costValue: number }>
}

export function DailyReportPage() {
  const { health, isFeatureEnabled, syncTick } = useShop()

  const [mode, setMode] = useState<ReportMode>('daily')
  const [selectedDay, setSelectedDay] = useState(() => toISTDateString())
  const [selectedMonth, setSelectedMonth] = useState(() => toISTDateString().slice(0, 7))
  const [rangeStart, setRangeStart] = useState(() => toISTDateString())
  const [rangeEnd, setRangeEnd] = useState(() => toISTDateString())

  const [sales, setSales] = useState<Sale[]>([])
  const [unitsSold, setUnitsSold] = useState(0)
  const [services, setServices] = useState<ServiceRecord[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null)
  const [loading, setLoading] = useState(true)

  const activeRange = useMemo(() => {
    if (mode === 'daily') return { start: selectedDay, end: selectedDay }
    if (mode === 'weekly') {
      const end = new Date(`${selectedDay}T00:00:00`)
      const start = new Date(end)
      start.setDate(start.getDate() - 6)
      return { start: toISTDateString(start), end: selectedDay }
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
    setLoading(true)
    try {
      const [res, ana] = await Promise.all([
        apiGet<{ sales: Sale[]; unitsSold: number; services: ServiceRecord[] }>(
          `/api/reports/summary?start=${encodeURIComponent(activeRange.start)}&end=${encodeURIComponent(activeRange.end)}`
        ),
        isFeatureEnabled('advanced_analytics')
          ? apiGet<AnalyticsPayload>(
              `/api/reports/analytics?start=${encodeURIComponent(activeRange.start)}&end=${encodeURIComponent(activeRange.end)}`
            ).catch(() => null)
          : Promise.resolve(null),
      ])
      setSales(res.sales || [])
      setUnitsSold(res.unitsSold || 0)
      setServices(res.services || [])
      setAnalytics(ana)
    } finally {
      setLoading(false)
    }
  }, [health.ok, activeRange, isFeatureEnabled])

  useEffect(() => {
    loadReport()
  }, [loadReport, syncTick])

  const summary = useMemo(() => {
    const productRevenue = roundMoney(sales.reduce((s, r) => s + Number(r.total_amount || 0), 0))
    const cashCollectedFromSales = roundMoney(sales.reduce((s, r) => s + Number(r.paid_amount ?? r.total_amount ?? 0), 0))
    const unpaidCustomerDues = roundMoney(sales.reduce((s, r) => s + Number(r.balance_due || 0), 0))
    const totalCost = roundMoney(sales.reduce((s, r) => s + Number(r.total_cost || 0), 0))
    const grossProductProfit = roundMoney(sales.reduce((s, r) => s + Number(r.gross_profit || 0), 0))
    const totalTax = roundMoney(sales.reduce((s, r) => s + Number(r.tax_amount || 0), 0))
    const totalDiscounts = roundMoney(sales.reduce((s, r) => s + Number(r.discount || 0), 0))
    const serviceIncome = roundMoney(services.reduce((s, r) => s + Number(r.service_charge || 0), 0))
    const totalRevenue = roundMoney(productRevenue + serviceIncome)

    const paymentBreakdown: Record<string, number> = { cash: 0, upi: 0, card: 0, bank_transfer: 0, other: 0 }
    for (const s of sales) {
      const paidNow = Number(s.paid_amount ?? s.total_amount ?? 0)
      paymentBreakdown[s.payment_method] = roundMoney((paymentBreakdown[s.payment_method] || 0) + paidNow)
    }
    for (const sv of services) {
      if (sv.payment_status === 'paid' || Number(sv.paid_amount || 0) > 0) {
        const svPaid = sv.payment_status === 'paid' ? Number(sv.service_charge || 0) : Number(sv.paid_amount || 0)
        paymentBreakdown[sv.payment_method] = roundMoney((paymentBreakdown[sv.payment_method] || 0) + svPaid)
      }
    }

    return {
      totalTransactions: sales.length,
      unitsSold,
      productRevenue,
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
  }, [sales, services, unitsSold])

  const handleExportCsv = () => {
    const csv = toCSV(sales as unknown as Record<string, unknown>[])
    downloadTextFile(`galaxy-mobiles-report-${activeRange.start}-to-${activeRange.end}.csv`, csv || 'No sales', 'text/csv;charset=utf-8;')
  }

  const handleExportXlsx = () => {
    apiDownload(
      `/api/export/sales?format=xlsx&start=${encodeURIComponent(activeRange.start)}&end=${encodeURIComponent(activeRange.end)}`,
      `galaxy-mobiles-sales-${activeRange.start}-to-${activeRange.end}.xlsx`
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales & Business Reports"
        subtitle={`Period: ${activeRange.start} to ${activeRange.end} (IST)`}
        breadcrumbs={[{ label: 'Reports' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print
            </PixelButton>
            <PixelButton variant="tonal" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              CSV
            </PixelButton>
            <PixelButton onClick={handleExportXlsx}>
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
          <p className="text-xs font-semibold uppercase text-emerald-700">Gross Product Profit</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600">{loading ? '—' : formatINR(summary.grossProductProfit)}</p>
          <p className="mt-1 text-xs text-slate-500">Service Income: {formatINR(summary.serviceIncome)}</p>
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
    </div>
  )
}
