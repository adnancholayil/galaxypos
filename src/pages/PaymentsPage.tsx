import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CreditCard, Search } from 'lucide-react'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useShop } from '../context/ShopContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS } from '../lib/format'
import type { PaymentRecord, Sale } from '../types/database'
import {
  CreatorTag,
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelSelect,
  TableSkeleton,
} from '../components/ui/PixelComponents'

export function PaymentsPage() {
  const { health, isOnline, syncTick, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const navigate = useNavigate()

  const cachedPay = readCache<{ payments: PaymentRecord[]; dueSales?: Sale[] }>('payments')
  const [payments, setPayments] = useState<PaymentRecord[]>(cachedPay?.payments || [])
  const [partialSales, setPartialSales] = useState<Sale[]>(cachedPay?.dueSales || [])
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 160)
  const [directionFilter, setDirectionFilter] = useState('all')
  const [methodFilter, setMethodFilter] = useState('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedPay)

  const loadData = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const qs = new URLSearchParams({ includeDues: 'true' })
      if (startDate) qs.set('start', startDate)
      if (endDate) qs.set('end', endDate)
      const cacheKey = startDate || endDate ? `payments_${startDate}_${endDate}` : 'payments'
      const pRes = await apiGetWithCache<{ payments: PaymentRecord[]; dueSales?: Sale[] }>(
        cacheKey,
        `/api/payments?${qs.toString()}`
      )
      setPayments(pRes.data.payments || [])
      if (pRes.data.dueSales) {
        setPartialSales(pRes.data.dueSales)
      } else {
        const sRes = await apiGetWithCache<{ sales: Sale[] }>('sales_recent', '/api/sales')
        setPartialSales(
          (sRes.data.sales || []).filter((s) => s.status === 'completed' && Number(s.balance_due || 0) > 0)
        )
      }
    } catch {
      // ignore if offline without cache
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline, startDate, endDate])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return payments.filter((p) => {
      if (directionFilter !== 'all' && p.direction !== directionFilter) return false
      if (methodFilter !== 'all' && p.payment_method !== methodFilter) return false
      if (!q) return true
      return p.notes.toLowerCase().includes(q) || p.reference_type.toLowerCase().includes(q)
    })
  }, [payments, debouncedSearch, directionFilter, methodFilter])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, directionFilter, methodFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  const totalIn = filtered.filter((p) => p.direction === 'in').reduce((s, p) => s + Number(p.amount || 0), 0)
  const totalOut = filtered.filter((p) => p.direction === 'out').reduce((s, p) => s + Number(p.amount || 0), 0)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payments Ledger"
        subtitle="Track all incoming collections, outgoing supplier/refund payments, and pending customer dues"
        breadcrumbs={[{ label: 'Payments' }]}
      />

      {partialSales.length > 0 && (
        <PixelCard className="border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/20">
          <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200 mb-2">
            Pending Partial-Payment Balances ({partialSales.length})
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {partialSales.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-2xl border border-amber-200 bg-white px-3.5 py-2.5 text-xs dark:border-amber-800 dark:bg-slate-900"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{s.invoice_number}</p>
                  <p className="text-slate-500">{s.customer_name || 'Walk-in'} • Due: <strong className="text-rose-600">{formatINR(s.balance_due)}</strong></p>
                </div>
                <PixelButton size="sm" variant="tonal" onClick={() => navigate(`/sales/invoice/${s.id}`)}>
                  Collect
                </PixelButton>
              </div>
            ))}
          </div>
        </PixelCard>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PixelCard className="p-4">
          <p className="text-xs font-semibold uppercase text-emerald-700">Total Receipts (IN)</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{formatINR(totalIn)}</p>
        </PixelCard>
        <PixelCard className="p-4">
          <p className="text-xs font-semibold uppercase text-rose-700">Total Payouts (OUT)</p>
          <p className="mt-1 text-2xl font-bold text-rose-600">{formatINR(totalOut)}</p>
        </PixelCard>
      </div>

      <PixelCard className="p-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="sm:col-span-2 lg:col-span-1">
            <PixelInput placeholder="Search notes or type…" value={search} onChange={(e) => setSearch(e.target.value)} leftIcon={<Search className="h-4 w-4" />} />
          </div>
          <PixelSelect value={directionFilter} onChange={(e) => setDirectionFilter(e.target.value)}>
            <option value="all">All Directions (IN &amp; OUT)</option>
            <option value="in">Money In (Sales / Services)</option>
            <option value="out">Money Out (Purchases / Refunds)</option>
          </PixelSelect>
          <PixelSelect value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)}>
            <option value="all">All Payment Methods</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </PixelSelect>
          <PixelInput type="date" aria-label="Start Date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <div className="flex items-center gap-2">
            <PixelInput type="date" aria-label="End Date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            {(startDate || endDate) && (
              <PixelButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  setStartDate('')
                  setEndDate('')
                }}
              >
                Clear
              </PixelButton>
            )}
          </div>
        </div>
      </PixelCard>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="h-7 w-7" />}
          title="No payments found"
          description="Payments are logged automatically when sales, purchases, services, or refunds occur."
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Date & Time (IST)</th>
                  <th className="px-4 py-3.5">Type</th>
                  <th className="px-4 py-3.5">Notes</th>
                  <th className="px-4 py-3.5">Method</th>
                  <th className="px-4 py-3.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginated.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatISTDateTime(p.paid_at)}</td>
                    <td className="px-4 py-3">
                      <PixelBadge tone={p.direction === 'in' ? 'green' : 'red'}>
                        {p.direction === 'in' ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                        {p.reference_type.replace('_', ' ')}
                      </PixelBadge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-200">
                      <div>{p.notes || '—'}</div>
                      <CreatorTag name={p.created_by_name} show={showCreator} />
                    </td>
                    <td className="px-4 py-3 text-xs">{PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method}</td>
                    <td className={`px-4 py-3 text-right font-bold ${p.direction === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {p.direction === 'in' ? '+' : '-'}{formatINR(p.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </PixelCard>
      )}
    </div>
  )
}
