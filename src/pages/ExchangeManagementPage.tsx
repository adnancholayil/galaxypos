import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Plus, Search } from 'lucide-react'
import { apiGetWithCache, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime } from '../lib/format'
import type { ExchangeRecord, PaymentMethod, Product } from '../types/database'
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
} from '../components/ui/PixelComponents'

export function ExchangeManagementPage() {
  const { health, syncTick, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()

  const cachedExchanges = readCache<{ exchanges: ExchangeRecord[] }>('exchanges')
  const [exchanges, setExchanges] = useState<ExchangeRecord[]>(cachedExchanges?.exchanges || [])
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedExchanges)

  const [modalOpen, setModalOpen] = useState(false)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [returnedId, setReturnedId] = useState('')
  const [returnedPrice, setReturnedPrice] = useState('0')
  const [replacementId, setReplacementId] = useState('')
  const [replacementPrice, setReplacementPrice] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [restockReturned, setRestockReturned] = useState(true)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useUnsavedChangesWarning(
    modalOpen &&
      Boolean(returnedId || replacementId || customerName.trim() || customerPhone.trim() || notes.trim()),
    {
      title: 'Discard Exchange Entry?',
      message: 'You have unsaved exchange details entered. Going back or leaving now will discard them.',
    }
  )

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const [eRes, pRes] = await Promise.all([
        apiGetWithCache<{ exchanges: ExchangeRecord[] }>('exchanges', '/api/exchanges'),
        apiGetWithCache<{ products: Product[] }>('products', '/api/products'),
      ])
      setExchanges(eRes.data.exchanges || [])
      setProducts(pRes.data.products || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load exchanges', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const netDiff = Number(replacementPrice || 0) - Number(returnedPrice || 0)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!returnedId || !replacementId) return
    const retProd = products.find((p) => p.id === returnedId)
    const repProd = products.find((p) => p.id === replacementId)
    const ok = await confirm({
      title: 'Confirm Product Exchange?',
      message: `Swap "${retProd?.name || 'Returned Item'}" for "${repProd?.name || 'Replacement Item'}" (Net difference: ${formatINR(netDiff)})?`,
      confirmLabel: 'Confirm Exchange',
      tone: 'warning',
    })
    if (!ok) return

    setSubmitting(true)
    try {
      await apiPost('/api/exchanges', {
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        returned_items: [
          {
            product_id: returnedId,
            product_name: retProd?.name || 'Returned Item',
            quantity: 1,
            unit_price: Math.max(Number(returnedPrice || 0), 0),
          },
        ],
        replacement_items: [
          {
            product_id: replacementId,
            product_name: repProd?.name || 'Replacement Item',
            quantity: 1,
            unit_price: Math.max(Number(replacementPrice || 0), 0),
          },
        ],
        payment_method: paymentMethod,
        restock_returned: restockReturned,
        notes: notes.trim(),
      })
      showToast('Exchange completed and stock updated!', 'success')
      setModalOpen(false)
      setCustomerName('')
      setCustomerPhone('')
      setReturnedId('')
      setReplacementId('')
      setNotes('')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Exchange failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    setPage(1)
  }, [search])

  const filteredExchanges = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return exchanges
    return exchanges.filter(
      (ex) =>
        ex.exchange_number.toLowerCase().includes(q) ||
        (ex.customer_name || '').toLowerCase().includes(q) ||
        (ex.customer_phone || '').toLowerCase().includes(q) ||
        (ex.returned_items || []).some((i) => i.product_name.toLowerCase().includes(q)) ||
        (ex.replacement_items || []).some((i) => i.product_name.toLowerCase().includes(q))
    )
  }, [exchanges, search])

  const totalPages = Math.max(1, Math.ceil(filteredExchanges.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedExchanges = filteredExchanges.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Exchange Management"
        subtitle="Swap returned phones/accessories for replacement items and settle net difference"
        breadcrumbs={[{ label: 'Exchange Management' }]}
        actions={
          <PixelButton onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            New Exchange
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <PixelInput
          placeholder="Search exchanges by number, customer, or product..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
        />
      </PixelCard>

      {!loading && filteredExchanges.length === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight className="h-7 w-7" />}
          title={search ? 'No matching exchanges' : 'No product exchanges yet'}
          description={search ? 'Try clearing your search filter.' : 'Record product swaps here with automatic stock adjustments and payment settlement.'}
          action={!search ? <PixelButton onClick={() => setModalOpen(true)}>Record Exchange</PixelButton> : undefined}
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Exchange #</th>
                  <th className="px-4 py-3.5">Date (IST)</th>
                  <th className="px-4 py-3.5">Customer</th>
                  <th className="px-4 py-3.5">Returned → Replacement</th>
                  <th className="px-4 py-3.5 text-right">Net Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedExchanges.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3.5 font-bold text-[#1a73e8]">
                      <div>{ex.exchange_number}</div>
                      <CreatorTag name={ex.created_by_name} show={showCreator} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{formatISTDateTime(ex.exchange_date)}</td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium">{ex.customer_name || 'Walk-in'}</p>
                      {ex.customer_phone && <p className="text-xs text-slate-500">{ex.customer_phone}</p>}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <span>{ex.returned_items?.map((i) => i.product_name).join(', ')}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="font-semibold">{ex.replacement_items?.map((i) => i.product_name).join(', ')}</span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <PixelBadge tone={ex.net_difference >= 0 ? 'green' : 'amber'}>
                        {ex.net_difference >= 0 ? `Collect ${formatINR(ex.net_difference)}` : `Refund ${formatINR(Math.abs(ex.net_difference))}`}
                      </PixelBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4 py-3 dark:border-slate-800">
            <PaginationBar page={safePage} totalPages={totalPages} totalItems={filteredExchanges.length} pageSize={pageSize} onPageChange={setPage} />
          </div>
        </PixelCard>
      )}

      <PixelModal open={modalOpen} onClose={() => setModalOpen(false)} title="Process Product Exchange" maxWidth="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <PixelInput label="Customer Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            <PixelInput label="Customer Phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelSelect
              label="Returned Item *"
              value={returnedId}
              onChange={(e) => {
                const id = e.target.value
                setReturnedId(id)
                const p = products.find((x) => x.id === id)
                if (p) setReturnedPrice(String(p.selling_price))
              }}
              required
            >
              <option value="">Select Returned Product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({formatINR(p.selling_price)})</option>
              ))}
            </PixelSelect>
            <PixelInput label="Return Credit Value (₹)" type="number" min="0" step="0.01" value={returnedPrice} onChange={(e) => setReturnedPrice(e.target.value)} required />

            <PixelSelect
              label="Replacement Item *"
              value={replacementId}
              onChange={(e) => {
                const id = e.target.value
                setReplacementId(id)
                const p = products.find((x) => x.id === id)
                if (p) setReplacementPrice(String(p.selling_price))
              }}
              required
            >
              <option value="">Select Replacement Product…</option>
              {products.filter((p) => p.quantity > 0).map((p) => (
                <option key={p.id} value={p.id}>{p.name} (Stock: {p.quantity} • {formatINR(p.selling_price)})</option>
              ))}
            </PixelSelect>
            <PixelInput label="Replacement Price (₹)" type="number" min="0" step="0.01" value={replacementPrice} onChange={(e) => setReplacementPrice(e.target.value)} required />
          </div>

          <div className="rounded-2xl bg-[var(--pixel-surface-tonal)] p-3.5 flex items-center justify-between text-sm font-bold">
            <span>{netDiff >= 0 ? 'Customer Pays Difference' : 'Shop Refunds Difference'}</span>
            <span>{formatINR(Math.abs(netDiff))}</span>
          </div>

          <PixelSelect label="Settlement Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </PixelSelect>

          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={restockReturned} onChange={(e) => setRestockReturned(e.target.checked)} className="h-4 w-4 accent-[#1a73e8]" />
            Restock returned item back into inventory
          </label>

          <PixelTextarea label="Exchange Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />

          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={submitting}>Confirm Exchange</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
