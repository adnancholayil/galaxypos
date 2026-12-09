import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { jsPDF } from 'jspdf'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatINR, roundMoney, toISTDateString } from '../lib/format'
import type { Expense, Sale, SalesReturn, ServiceRecord } from '../types/database'
import { PageHeader, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function ProfitLossPage() {
  const { health, syncTick } = useShop()
  const { showToast } = useToast()
  const [startDate, setStartDate] = useState(() => `${toISTDateString().slice(0, 7)}-01`)
  const [endDate, setEndDate] = useState(() => toISTDateString())
  const cachedSummary = readCache<{
    sales: Sale[]
    services: ServiceRecord[]
    expenses: Expense[]
    returns: SalesReturn[]
  }>(`report_summary_${startDate}_${endDate}`)
  const [sales, setSales] = useState<Sale[]>(cachedSummary?.sales || [])
  const [services, setServices] = useState<ServiceRecord[]>(cachedSummary?.services || [])
  const [expenses, setExpenses] = useState<Expense[]>(cachedSummary?.expenses || [])
  const [returns, setReturns] = useState<SalesReturn[]>(cachedSummary?.returns || [])
  const [loading, setLoading] = useState(!cachedSummary)

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    const cacheKey = `report_summary_${startDate}_${endDate}`
    if (!readCache(cacheKey)) setLoading(true)
    try {
      const { data: res } = await apiGetWithCache<{
        sales: Sale[]
        services: ServiceRecord[]
        expenses: Expense[]
        returns: SalesReturn[]
      }>(cacheKey, `/api/reports/summary?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`)
      setSales(res.sales || [])
      setServices(res.services || [])
      setExpenses(res.expenses || [])
      setReturns(res.returns || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load Profit & Loss statement', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, startDate, endDate, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const pl = useMemo(() => {
    const productSales = roundMoney(sales.reduce((s, r) => s + Number(r.total_amount || 0), 0))
    const productCogs = roundMoney(sales.reduce((s, r) => s + Number(r.total_cost || 0), 0))
    const productGrossProfit = roundMoney(sales.reduce((s, r) => s + Number(r.gross_profit || 0), 0))
    const serviceIncome = roundMoney(services.reduce((s, r) => s + Number(r.service_charge || 0), 0))
    const servicePartsCost = roundMoney(services.reduce((s, r) => s + Number(r.estimated_cost || 0), 0))
    const serviceProfit = roundMoney(serviceIncome - servicePartsCost)
    const totalReturns = roundMoney(returns.reduce((s, r) => s + Number(r.refund_amount || 0), 0))
    const totalExpenses = roundMoney(expenses.reduce((s, r) => s + Number(r.amount || 0), 0))
    const netProductRevenue = roundMoney(productSales - totalReturns)
    const netProductProfit = roundMoney(productGrossProfit - totalReturns)
    const totalGrossProfit = roundMoney(netProductProfit + serviceProfit)
    const netProfit = roundMoney(totalGrossProfit - totalExpenses)

    return {
      productSales,
      netProductRevenue,
      productCogs,
      productGrossProfit,
      netProductProfit,
      serviceIncome,
      servicePartsCost,
      serviceProfit,
      totalReturns,
      totalExpenses,
      totalGrossProfit,
      netProfit,
    }
  }, [sales, services, expenses, returns])

  const handleDownloadPdf = () => {
    const doc = new jsPDF()
    doc.setFontSize(16)
    doc.text('GALAXY MOBILES — Profit & Loss Statement', 14, 18)
    doc.setFontSize(10)
    doc.text(`Period: ${startDate} to ${endDate} (IST)`, 14, 25)
    const rows = [
      ['Retail Product Revenue', formatINR(pl.productSales)],
      ['Less: Sales Returns / Refunds', `- ${formatINR(pl.totalReturns)}`],
      ['Less: Cost of Goods Sold (COGS)', `- ${formatINR(pl.productCogs)}`],
      ['Net Retail Product Profit', formatINR(pl.netProductProfit)],
      ['Service & Repair Revenue', formatINR(pl.serviceIncome)],
      ['Less: Service Parts & Cost', `- ${formatINR(pl.servicePartsCost)}`],
      ['Net Service Profit', formatINR(pl.serviceProfit)],
      ['Total Gross Profit', formatINR(pl.totalGrossProfit)],
      ['Less: Operating Expenses', `- ${formatINR(pl.totalExpenses)}`],
      ['NET PROFIT / (LOSS)', formatINR(pl.netProfit)],
    ]
    let y = 36
    rows.forEach(([k, v]) => {
      doc.text(k, 14, y)
      doc.text(v, 190, y, { align: 'right' })
      y += 8
    })
    doc.save(`galaxy-profit-loss-${startDate}-to-${endDate}.pdf`)
    showToast('Profit & Loss PDF downloaded', 'success')
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profit & Loss Statement"
        subtitle={`Financial P&L from ${startDate} to ${endDate} (IST)`}
        breadcrumbs={[{ label: 'Profit & Loss' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton size="sm" variant="tonal" onClick={handleDownloadPdf}>
              <Download className="h-4 w-4" />
              Save PDF
            </PixelButton>
            <PixelButton size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print P&amp;L
            </PixelButton>
          </div>
        }
      />

      <PixelCard className="no-print p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PixelInput label="From Date (IST)" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <PixelInput label="To Date (IST)" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </PixelCard>

      <PixelCard className="p-6 space-y-4">
        <h2 className="text-base font-bold">Income, Cost & Net Profit</h2>
        {loading ? (
          <p className="text-sm text-slate-500">Calculating P&L…</p>
        ) : (
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between py-1">
              <span>Retail Product Revenue ({sales.length} completed bills)</span>
              <span className="font-semibold">{formatINR(pl.productSales)}</span>
            </div>
            <div className="flex justify-between py-1 text-slate-500">
              <span>Less: Cost of Goods Sold (COGS)</span>
              <span>- {formatINR(pl.productCogs)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold dark:border-slate-800">
              <span>Gross Product Profit</span>
              <span className="text-emerald-600">{formatINR(pl.productGrossProfit)}</span>
            </div>

            <div className="flex justify-between pt-3 py-1">
              <span>Service & Repair Revenue ({services.length} jobs)</span>
              <span className="font-semibold">{formatINR(pl.serviceIncome)}</span>
            </div>
            <div className="flex justify-between py-1 text-slate-500">
              <span>Less: Service Parts & Estimated Cost</span>
              <span>- {formatINR(pl.servicePartsCost)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold dark:border-slate-800">
              <span>Net Service Profit</span>
              <span className="text-emerald-600">{formatINR(pl.serviceProfit)}</span>
            </div>

            <div className="flex justify-between border-t border-slate-200 pt-3 font-bold dark:border-slate-700">
              <span>Total Gross Profit (Retail + Service)</span>
              <span>{formatINR(pl.totalGrossProfit)}</span>
            </div>
            <div className="flex justify-between py-1 text-rose-600">
              <span>Less: Operating Expenses ({expenses.length} entries)</span>
              <span>- {formatINR(pl.totalExpenses)}</span>
            </div>
            <div className="flex justify-between py-1 text-rose-600">
              <span>Less: Sales Returns / Refunds Issued ({returns.length} entries)</span>
              <span>- {formatINR(pl.totalReturns)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold dark:border-slate-800">
              <span>Net Product Profit</span>
              <span className={pl.netProductProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                {formatINR(pl.netProductProfit)}
              </span>
            </div>

            <div className="flex justify-between rounded-2xl bg-[var(--pixel-surface-tonal)] p-4 text-lg font-bold">
              <span>Net Profit / (Loss)</span>
              <span className={pl.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                {formatINR(pl.netProfit)}
              </span>
            </div>
          </div>
        )}
      </PixelCard>
    </div>
  )
}
