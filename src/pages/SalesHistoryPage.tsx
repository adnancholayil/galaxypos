import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Edit3, Eye, History, Printer, Search } from 'lucide-react'
import { apiGetWithCache, apiPatch } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS, roundMoney, toISTDateString } from '../lib/format'
import type { Customer, PaymentMethod, Sale } from '../types/database'
import {
  CreatorTag,
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
  SearchableSelect,
  TableSkeleton,
} from '../components/ui/PixelComponents'

export function SalesHistoryPage() {
  const { health, isOnline, syncTick, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [startDate, setStartDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return toISTDateString(d)
  })
  const [endDate, setEndDate] = useState(() => toISTDateString())

  const cacheKey = `sales_${startDate}_${endDate}`
  const cachedSales = readCache<{ sales?: Sale[] }>(cacheKey)?.sales

  const [sales, setSales] = useState<Sale[]>(() => cachedSales || [])
  const [customers, setCustomers] = useState<Customer[]>(
    () => readCache<{ customers?: Customer[] }>('customers')?.customers || []
  )
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 160)
  const [paymentFilter, setPaymentFilter] = useState('all')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(() => !cachedSales)

  // Edit Sale Modal State
  const [editSale, setEditSale] = useState<Sale | null>(null)
  const [editCustId, setEditCustId] = useState('')
  const [editCustName, setEditCustName] = useState('')
  const [editCustPhone, setEditCustPhone] = useState('')
  const [editDiscount, setEditDiscount] = useState('0')
  const [editMethod, setEditMethod] = useState<PaymentMethod>('cash')
  const [editPaid, setEditPaid] = useState('0')
  const [editNotes, setEditNotes] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  const loadSales = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const [salesRes, custRes] = await Promise.all([
        apiGetWithCache<{ sales: Sale[] }>(
          cacheKey,
          `/api/sales?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
        ),
        apiGetWithCache<{ customers: Customer[] }>('customers', '/api/customers').catch(() => ({
          data: { customers: [] },
        })),
      ])
      setSales(salesRes.data.sales || [])
      if (custRes.data.customers) {
        setCustomers(custRes.data.customers)
      }
    } catch {
      // ignore if offline with empty cache
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline, cacheKey, startDate, endDate])

  useEffect(() => {
    loadSales()
  }, [loadSales, syncTick])

  const openEditSale = (s: Sale) => {
    setEditSale(s)
    setEditCustId(s.customer_id || '')
    setEditCustName(s.customer_name || '')
    setEditCustPhone(s.customer_phone || '')
    setEditDiscount(String(s.discount ?? 0))
    setEditMethod(s.payment_method || 'cash')
    setEditPaid(String(s.paid_amount ?? s.total_amount ?? 0))
    setEditNotes(s.notes || '')
  }

  const editPreviewTotal = useMemo(() => {
    if (!editSale) return 0
    if (editSale.status !== 'completed') return Number(editSale.total_amount || 0)
    const sub = Number(editSale.subtotal || 0)
    const disc = Math.max(Number(editDiscount || 0), 0)
    const tax = Number(editSale.tax_amount || 0)
    return roundMoney(Math.max(sub - disc + tax, 0))
  }, [editSale, editDiscount])

  const editPreviewBalance = useMemo(() => {
    if (!editSale || editSale.status !== 'completed') return Number(editSale?.balance_due || 0)
    const paid = Math.min(Math.max(Number(editPaid || 0), 0), editPreviewTotal)
    return roundMoney(Math.max(editPreviewTotal - paid, 0))
  }, [editSale, editPaid, editPreviewTotal])

  const handleSaveEditSale = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editSale || savingEdit) return
    const ok = await confirm({
      title: 'Save Sale Changes?',
      message: `Update invoice ${editSale.invoice_number} (${formatINR(editPreviewTotal)})?`,
      confirmLabel: 'Save Changes',
      tone: 'warning',
    })
    if (!ok) return
    setSavingEdit(true)
    try {
      const payload: Record<string, unknown> = {
        customer_id: editCustId || null,
        customer_name: editCustName.trim(),
        customer_phone: editCustPhone.trim(),
        payment_method: editMethod,
        notes: editNotes.trim(),
      }
      if (editSale.status === 'completed') {
        payload.discount = Math.max(Number(editDiscount || 0), 0)
        payload.paid_amount = Math.max(Number(editPaid || 0), 0)
      }
      await apiPatch(`/api/sales/${editSale.id}`, payload)
      showToast(`Invoice ${editSale.invoice_number} updated!`, 'success')
      setEditSale(null)
      triggerSyncRefresh()
      await loadSales()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update sale', 'error')
    } finally {
      setSavingEdit(false)
    }
  }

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
        subtitle="Search invoices, edit bill details, reprint A4/Thermal bills, collect partial dues, or reverse bills"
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
                          onClick={() => openEditSale(s)}
                          className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                          title="Edit Sale"
                          aria-label={`Edit ${s.invoice_number}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/sales/invoice/${s.id}`)}
                          className="rounded-full p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                          title="View Invoice"
                          aria-label={`View ${s.invoice_number}`}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/sales/invoice/${s.id}`)}
                          className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                          title="Print / PDF"
                          aria-label={`Print ${s.invoice_number}`}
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

      {/* Edit Sale Modal */}
      <PixelModal
        open={Boolean(editSale)}
        onClose={() => setEditSale(null)}
        title={`Edit Sale: ${editSale?.invoice_number || ''}`}
        subtitle={
          editSale?.status === 'completed'
            ? 'Update customer, discount, payment method, paid amount, or notes'
            : 'Update customer details or notes'
        }
      >
        {editSale && (
          <form onSubmit={handleSaveEditSale} className="space-y-3">
            <SearchableSelect
              label="Select Customer"
              value={editCustId}
              placeholder="Walk-in / Custom Customer"
              searchPlaceholder="Search customer name or phone…"
              options={[
                { value: '', label: 'Walk-in / Custom Customer' },
                ...customers.map((c) => ({
                  value: c.id,
                  label: c.name,
                  sublabel: c.phone || undefined,
                })),
              ]}
              onChange={(cid) => {
                setEditCustId(cid)
                const c = customers.find((x) => x.id === cid)
                if (c) {
                  setEditCustName(c.name)
                  setEditCustPhone(c.phone || '')
                }
              }}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <PixelInput
                label="Customer Name"
                value={editCustName}
                onChange={(e) => setEditCustName(e.target.value)}
                placeholder="Walk-in Customer"
              />
              <PixelInput
                label="Customer Phone"
                value={editCustPhone}
                onChange={(e) => setEditCustPhone(e.target.value)}
                placeholder="Phone number"
              />
            </div>

            {editSale.status === 'completed' && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <PixelInput
                    label="Discount (₹)"
                    type="number"
                    min="0"
                    step="0.01"
                    value={editDiscount}
                    onChange={(e) => setEditDiscount(e.target.value)}
                  />
                  <PixelInput
                    label="Paid Amount (₹)"
                    type="number"
                    min="0"
                    max={editPreviewTotal}
                    step="0.01"
                    value={editPaid}
                    onChange={(e) => setEditPaid(e.target.value)}
                  />
                  <PixelSelect
                    label="Payment Method"
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value as PaymentMethod)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </PixelSelect>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-[var(--pixel-surface-container)] px-3.5 py-2.5 text-xs">
                  <span>
                    Updated Total: <strong className="text-sm">{formatINR(editPreviewTotal)}</strong>
                  </span>
                  <span>
                    Balance Due:{' '}
                    <strong className={editPreviewBalance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                      {formatINR(editPreviewBalance)}
                    </strong>
                  </span>
                </div>
              </>
            )}

            <PixelTextarea
              label="Notes"
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-1">
              <PixelButton type="button" variant="secondary" onClick={() => setEditSale(null)}>
                Cancel
              </PixelButton>
              <PixelButton type="submit" loading={savingEdit}>
                Save Changes
              </PixelButton>
            </div>
          </form>
        )}
      </PixelModal>
    </div>
  )
}
