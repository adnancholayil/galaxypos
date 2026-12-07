import { useCallback, useEffect, useMemo, useState } from 'react'
import { Printer } from 'lucide-react'
import { apiGet } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { formatINR, roundMoney, toISTDateString } from '../lib/format'
import type { Expense, Sale, SalesReturn, ServiceRecord } from '../types/database'
import { PageHeader, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function ProfitLossPage() {
  const { health, syncTick } = useShop()
  const [startDate, setStartDate] = useState(() => `${toISTDateString().slice(0, 7)}-01`)
  const [endDate, setEndDate] = useState(() => toISTDateString())
  const [sales, setSales] = useState<Sale[]>([])
  const [services, setServices] = useState<ServiceRecord[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [returns, setReturns] = useState<SalesReturn[]>([])
  const [loading, setLoading] = useState(true)

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const res = await apiGet<{
        sales: Sale[]
        services: ServiceRecord[]
        expenses: Expense[]
        returns: SalesReturn[]
      }>(`/api/reports/summary?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`)
      setSales(res.sales || [])
      setServices(res.services || [])
      setExpenses(res.expenses || [])
      setReturns(res.returns || [])
    } finally {
      setLoading(false)
    }
  }, [health.ok, startDate, endDate])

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
    const totalGrossProfit = roundMoney(productGrossProfit + serviceProfit)
    const netProfit = roundMoney(totalGrossProfit - totalExpenses)

    return {
      productSales,
      productCogs,
      productGrossProfit,
      serviceIncome,
      servicePartsCost,
      serviceProfit,
      totalReturns,
      totalExpenses,
      totalGrossProfit,
      netProfit,
    }
  }, [sales, services, expenses, returns])

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profit & Loss Statement"
        subtitle={`Financial P&L from ${startDate} to ${endDate} (IST)`}
        breadcrumbs={[{ label: 'Profit & Loss' }]}
        actions={
          <PixelButton variant="secondary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print P&L
          </PixelButton>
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
            <div className="flex justify-between py-1 text-xs text-slate-500">
              <span>Sales Returns / Refunds Issued (Info)</span>
              <span>{formatINR(pl.totalReturns)}</span>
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
