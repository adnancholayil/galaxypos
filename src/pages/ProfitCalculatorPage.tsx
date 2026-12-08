import { useCallback, useEffect, useMemo, useState } from 'react'
import { Calculator, Download, Printer, Share2, TrendingUp } from 'lucide-react'
import { jsPDF } from 'jspdf'
import { apiGet } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { calculateProfitMetrics } from '../lib/calculations'
import { formatINR, roundMoney, toISTDateString } from '../lib/format'
import type { Sale, SalesReturn } from '../types/database'
import { PageHeader, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function ProfitCalculatorPage() {
  const { health } = useShop()
  const { showToast } = useToast()
  const [purchasePrice, setPurchasePrice] = useState('15000')
  const [sellingPrice, setSellingPrice] = useState('17500')
  const [quantity, setQuantity] = useState('1')
  const [discount, setDiscount] = useState('0')

  const [actualStats, setActualStats] = useState<{
    revenue: number
    cost: number
    returnsTotal: number
    profit: number
    salesCount: number
  } | null>(null)

  const calc = useMemo(() => {
    const metrics = calculateProfitMetrics({
      purchasePrice: Number(purchasePrice || 0),
      sellingPrice: Number(sellingPrice || 0),
      quantity: Number(quantity || 0),
      discount: Number(discount || 0),
    })
    const marginPercent =
      metrics.netSellingAmount > 0 ? roundMoney((metrics.grossProfit / metrics.netSellingAmount) * 100) : 0
    return { ...metrics, marginPercent }
  }, [purchasePrice, sellingPrice, quantity, discount])

  const loadActualProfit = useCallback(async () => {
    if (!health.ok) return
    try {
      const today = toISTDateString()
      const monthStart = `${today.slice(0, 7)}-01`
      const res = await apiGet<{ sales: Sale[]; returns: SalesReturn[] }>(
        `/api/reports/summary?start=${encodeURIComponent(monthStart)}&end=${encodeURIComponent(today)}`
      )
      const rows = res.sales || []
      const revenue = roundMoney(rows.reduce((s, r) => s + Number(r.total_amount || 0), 0))
      const cost = roundMoney(rows.reduce((s, r) => s + Number(r.total_cost || 0), 0))
      const returnsTotal = roundMoney((res.returns || []).reduce((s, r) => s + Number(r.refund_amount || 0), 0))
      const profit = roundMoney(rows.reduce((s, r) => s + Number(r.gross_profit || 0), 0) - returnsTotal)
      setActualStats({ revenue, cost, returnsTotal, profit, salesCount: rows.length })
    } catch {
      // ignore offline
    }
  }, [health.ok])

  useEffect(() => {
    loadActualProfit()
  }, [loadActualProfit])

  const handleDownloadPdf = () => {
    const doc = new jsPDF()
    doc.setFontSize(16)
    doc.text('GALAXY MOBILES — Profit Calculation Summary', 14, 18)
    doc.setFontSize(10)
    const rows = [
      ['Cost Price per Unit', formatINR(Number(purchasePrice || 0))],
      ['Selling Price per Unit', formatINR(Number(sellingPrice || 0))],
      ['Quantity', String(quantity || 1)],
      ['Discount', formatINR(Number(discount || 0))],
      ['Total Purchase Cost', formatINR(calc.totalPurchaseCost)],
      ['Net Selling Revenue', formatINR(calc.netSellingAmount)],
      ['Unit Profit', formatINR(calc.profitPerUnit)],
      ['Total Profit', formatINR(calc.grossProfit)],
      ['Profit Margin %', `${calc.marginPercent.toFixed(2)}%`],
      ['Markup % (on Cost)', `${calc.profitPercentage.toFixed(2)}%`],
    ]
    let y = 30
    rows.forEach(([k, v]) => {
      doc.text(k, 14, y)
      doc.text(v, 190, y, { align: 'right' })
      y += 8
    })
    doc.save(`galaxy-profit-calc-${toISTDateString()}.pdf`)
    showToast('Profit summary PDF downloaded', 'success')
  }

  const handleShare = async () => {
    const text = [
      'GALAXY MOBILES — Profit Estimate',
      `Cost: ${formatINR(Number(purchasePrice || 0))} | Sell: ${formatINR(Number(sellingPrice || 0))} | Qty: ${quantity}`,
      `Total Profit: ${formatINR(calc.grossProfit)} (${calc.marginPercent.toFixed(1)}% margin)`,
    ].join('\n')
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Profit Calculation', text })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text)
        showToast('Profit summary copied to clipboard', 'success')
      }
    } catch {
      // user cancelled share
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profit Calculator"
        subtitle="Clear Cost, Selling, Quantity, Profit, and Margin % calculator"
        breadcrumbs={[{ label: 'Profit Calculator' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton size="sm" variant="tonal" onClick={handleShare}>
              <Share2 className="h-4 w-4" />
              Share
            </PixelButton>
            <PixelButton size="sm" variant="tonal" onClick={handleDownloadPdf}>
              <Download className="h-4 w-4" />
              Save PDF
            </PixelButton>
            <PixelButton size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print
            </PixelButton>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <PixelCard className="space-y-4 p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-[#0b57d0] dark:text-[#a8c7fa]">
            <Calculator className="h-5 w-5" />
            <h2 className="text-base font-bold text-[var(--pixel-text)]">Cost &amp; Selling Inputs</h2>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <PixelInput
              label="Purchase Price per Unit (Cost ₹)"
              type="number"
              min="0"
              step="0.01"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
            />
            <PixelInput
              label="Selling Price per Unit (₹)"
              type="number"
              min="0"
              step="0.01"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
            />
            <PixelInput
              label="Quantity"
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <PixelInput
              label="Total Discount (₹)"
              type="number"
              min="0"
              step="0.01"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
            />
          </div>
        </PixelCard>

        <PixelCard className="space-y-4 p-5 lg:col-span-7">
          <h2 className="text-base font-bold text-[var(--pixel-text)]">Calculation Output</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Total Cost</p>
              <p className="mt-1 text-base sm:text-lg font-bold">{formatINR(calc.totalPurchaseCost)}</p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Net Selling Total</p>
              <p className="mt-1 text-base sm:text-lg font-bold">{formatINR(calc.netSellingAmount)}</p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Profit Per Unit</p>
              <p className={`mt-1 text-base sm:text-lg font-bold ${calc.profitPerUnit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatINR(calc.profitPerUnit)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-tonal)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Total Profit</p>
              <p className={`mt-1 text-lg sm:text-xl font-bold ${calc.grossProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatINR(calc.grossProfit)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-tonal)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Profit Margin %</p>
              <p className={`mt-1 text-lg sm:text-xl font-bold ${calc.marginPercent >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {calc.marginPercent.toFixed(2)}%
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--pixel-border)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--pixel-text-muted)]">Markup % (on Cost)</p>
              <p className="mt-1 text-base sm:text-lg font-bold">{calc.profitPercentage.toFixed(2)}%</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[var(--pixel-border)]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--pixel-surface-container)] uppercase text-[var(--pixel-text-muted)]">
                <tr>
                  <th className="px-3 py-2">Cost / Unit</th>
                  <th className="px-3 py-2">Selling / Unit</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Total Profit</th>
                  <th className="px-3 py-2 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3 py-2.5 font-medium">{formatINR(Number(purchasePrice || 0))}</td>
                  <td className="px-3 py-2.5 font-medium">{formatINR(Number(sellingPrice || 0))}</td>
                  <td className="px-3 py-2.5 text-right">{quantity}</td>
                  <td className="px-3 py-2.5 text-right font-bold text-emerald-600">{formatINR(calc.grossProfit)}</td>
                  <td className="px-3 py-2.5 text-right font-bold">{calc.marginPercent.toFixed(2)}%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </PixelCard>
      </div>

      {actualStats && (
        <PixelCard className="p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">This Month&apos;s Actual Product Profit ({actualStats.salesCount} Bills)</h2>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-4">
              <p className="text-xs text-[var(--pixel-text-muted)]">Retail Revenue</p>
              <p className="mt-1 text-xl font-bold">{formatINR(actualStats.revenue)}</p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-4">
              <p className="text-xs text-[var(--pixel-text-muted)]">Cost of Goods</p>
              <p className="mt-1 text-xl font-bold">{formatINR(actualStats.cost)}</p>
            </div>
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-4">
              <p className="text-xs text-[var(--pixel-text-muted)]">Returns Deducted</p>
              <p className="mt-1 text-xl font-bold text-rose-600">{formatINR(actualStats.returnsTotal)}</p>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Net Product Profit</p>
              <p className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300">{formatINR(actualStats.profit)}</p>
            </div>
          </div>
        </PixelCard>
      )}
    </div>
  )
}
