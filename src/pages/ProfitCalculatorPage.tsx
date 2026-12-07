import { useCallback, useEffect, useMemo, useState } from 'react'
import { Calculator, TrendingUp } from 'lucide-react'
import { apiGet } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { calculateProfitMetrics } from '../lib/calculations'
import { formatINR } from '../lib/format'
import type { Sale } from '../types/database'
import { PageHeader, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function ProfitCalculatorPage() {
  const { health } = useShop()
  const [purchasePrice, setPurchasePrice] = useState('15000')
  const [sellingPrice, setSellingPrice] = useState('17500')
  const [quantity, setQuantity] = useState('1')
  const [discount, setDiscount] = useState('0')

  const [actualStats, setActualStats] = useState<{
    revenue: number
    cost: number
    profit: number
    salesCount: number
  } | null>(null)

  const calc = useMemo(() => {
    return calculateProfitMetrics({
      purchasePrice: Number(purchasePrice || 0),
      sellingPrice: Number(sellingPrice || 0),
      quantity: Number(quantity || 0),
      discount: Number(discount || 0),
    })
  }, [purchasePrice, sellingPrice, quantity, discount])

  const loadActualProfit = useCallback(async () => {
    if (!health.ok) return
    try {
      const res = await apiGet<{ sales: Sale[] }>('/api/sales')
      const rows = (res.sales || []).filter((s) => s.status === 'completed')
      const revenue = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0)
      const cost = rows.reduce((s, r) => s + Number(r.total_cost || 0), 0)
      const profit = rows.reduce((s, r) => s + Number(r.gross_profit || 0), 0)
      setActualStats({ revenue, cost, profit, salesCount: rows.length })
    } catch {
      // ignore
    }
  }, [health.ok])

  useEffect(() => {
    loadActualProfit()
  }, [loadActualProfit])

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profit Calculator"
        subtitle="Calculate gross profit, profit per unit, and margin percentage"
        breadcrumbs={[{ label: 'Profit Calculator' }]}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <PixelCard className="space-y-4 p-6 lg:col-span-6">
          <div className="flex items-center gap-2 text-[#1a73e8]">
            <Calculator className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Deal Inputs</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <PixelInput label="Purchase Price per Unit (₹)" type="number" min="0" step="0.01" value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
            <PixelInput label="Selling Price per Unit (₹)" type="number" min="0" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
            <PixelInput label="Quantity" type="number" min="1" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            <PixelInput label="Total Discount (₹)" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </div>
        </PixelCard>

        <PixelCard className="space-y-4 p-6 lg:col-span-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Profit Breakdown</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <p className="text-xs text-slate-500">Total Purchase Cost</p>
              <p className="mt-1 text-lg font-bold">{formatINR(calc.totalPurchaseCost)}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <p className="text-xs text-slate-500">Total Selling Amount (Net)</p>
              <p className="mt-1 text-lg font-bold">{formatINR(calc.netSellingAmount)}</p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-tonal)] p-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">Gross Profit</p>
              <p className={`mt-1 text-xl font-bold ${calc.grossProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatINR(calc.grossProfit)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-tonal)] p-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">Profit Per Unit</p>
              <p className={`mt-1 text-xl font-bold ${calc.profitPerUnit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatINR(calc.profitPerUnit)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-[var(--pixel-border)] p-4">
            <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Markup % (on Cost)</span>
            <span className={`text-lg font-bold ${calc.profitPercentage >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {calc.profitPercentage.toFixed(2)}%
            </span>
          </div>
        </PixelCard>
      </div>

      {actualStats && (
        <PixelCard className="p-6">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">Actual Product Profit ({actualStats.salesCount} Completed Sales)</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">Total Retail Revenue</p>
              <p className="mt-1 text-xl font-bold">{formatINR(actualStats.revenue)}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">Total Cost of Goods Sold</p>
              <p className="mt-1 text-xl font-bold">{formatINR(actualStats.cost)}</p>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Actual Gross Product Profit</p>
              <p className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300">{formatINR(actualStats.profit)}</p>
            </div>
          </div>
        </PixelCard>
      )}
    </div>
  )
}
