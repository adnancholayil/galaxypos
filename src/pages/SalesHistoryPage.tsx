import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, History, Printer, Search } from 'lucide-react'
import { apiGetWithCache } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS, toISTDateString } from '../lib/format'
import type { Sale } from '../types/database'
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

export function SalesHistoryPage() {
  const { health, isOnline, syncTick, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const navigate = useNavigate()

  const [sales, setSales] = useState<Sale[]>([])
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 160)
  const [paymentFilter, setPaymentFilter] = useState('all')
  const [startDate, setStartDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return toISTDateString(d)
  })
  const [endDate, setEndDate] = useState(() => toISTDateString())
  const [page, setPage] = useState(1)
  const pageSize = 25
  const [loading, setLoading] = useState(true)

  const loadSales = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const { data } = await apiGetWithCache<{ sales: Sale[] }>(
        `sales_${startDate}_${endDate}`,
        `/api/sales?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
      )
      setSales(data.sales || [])
    } catch {
      // ignore if offline with empty cache
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline, startDate, endDate])

  useEffect(() => {
    loadSales()
  }, [loadSales, syncTick])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return sales.filter((s) => {
      if (paymentFilter !== 'all' && s.payment_method !== paymentFilter) return false
      if (!q) return true
      return (
        s.invoice_number.toLowerCase().includes(q) ||
        s.customer_name.toLowerCase().includes(q) ||
        s.customer_phone.toLowerCase().includes(q)
      )
    })
  }, [sales, debouncedSearch, paymentFilter])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, paymentFilter, startDate, endDate])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales History"
        subtitle="Search invoices, reprint A4/Thermal bills, collect partial dues, or reverse bills"
        breadcrumbs={[{ label: 'Sales History' }]}
        actions={<PixelButton onClick={() => navigate('/pos')}>New Bill / POS</PixelButton>}
      />

      <PixelCard className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <PixelInput
            label="Search Invoice / Customer"
            placeholder="GM-2026... or customer name/phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
          <PixelSelect label="Payment Method" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
            <option value="all">All Methods</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </PixelSelect>
          <PixelInput label="From Date (IST)" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <PixelInput label="To Date (IST)" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </PixelCard>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<History className="h-7 w-7" />}
          title="No sales found"
          description="No invoices match your selected date range or search filters."
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Invoice #</th>
                  <th className="px-4 py-3.5">Date & Time (IST)</th>
                  <th className="px-4 py-3.5">Customer</th>
                  <th className="px-4 py-3.5">Payment</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Amount</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginated.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3.5 font-semibold text-[#1a73e8]">
                      <button
                        type="button"
                        onClick={() => navigate(`/sales/invoice/${s.id}`)}
                        className="hover:underline cursor-pointer"
                      >
                        {s.invoice_number}
                      </button>
                      <div className="mt-0.5">
                        <CreatorTag name={s.created_by_name} show={showCreator} />
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{formatISTDateTime(s.sale_date)}</td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-white">{s.customer_name || 'Walk-in'}</p>
                      {s.customer_phone && <p className="text-xs text-slate-500">{s.customer_phone}</p>}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}
                      {s.balance_due > 0 && <span className="block text-rose-600">Due: {formatINR(s.balance_due)}</span>}
                    </td>
                    <td className="px-4 py-3.5">
                      <PixelBadge tone={s.status === 'completed' ? 'green' : s.status === 'refunded' ? 'amber' : 'red'}>
                        {s.status}
                      </PixelBadge>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-slate-900 dark:text-white">
                      {formatINR(s.total_amount)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => navigate(`/sales/invoice/${s.id}`)}
                          className="rounded-full p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                          title="View Invoice"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/sales/invoice/${s.id}`)}
                          className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                          title="Print / PDF"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                      </div>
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
