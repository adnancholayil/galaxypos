import React, { useCallback, useEffect, useState } from 'react'
import { Plus, RotateCcw } from 'lucide-react'
import { apiGet, apiPost } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS } from '../lib/format'
import type { PaymentMethod, Product, Sale, SaleItem, SalesReturn } from '../types/database'
import {
  CreatorTag,
  EmptyState,
  PageHeader,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
} from '../components/ui/PixelComponents'

export function SalesReturnsPage() {
  const { health, syncTick, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()

  const [returns, setReturns] = useState<SalesReturn[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)

  const [modalOpen, setModalOpen] = useState(false)
  const [selectedSaleId, setSelectedSaleId] = useState('')
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unitPrice, setUnitPrice] = useState('0')
  const [reason, setReason] = useState('')
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash')
  const [restock, setRestock] = useState(true)
  const [conditionStatus, setConditionStatus] = useState<'sellable' | 'damaged'>('sellable')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useUnsavedChangesWarning(
    modalOpen && Boolean(selectedSaleId || productId || reason.trim() || notes.trim()),
    {
      title: 'Discard Sales Return?',
      message: 'You have unsaved sales return details entered. Going back or leaving now will discard them.',
    }
  )

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const [rRes, sRes, pRes] = await Promise.all([
        apiGet<{ returns: SalesReturn[] }>('/api/returns'),
        apiGet<{ sales: Sale[] }>('/api/sales'),
        apiGet<{ products: Product[] }>('/api/products'),
      ])
      setReturns(rRes.returns || [])
      setSales((sRes.sales || []).filter((s) => s.status === 'completed'))
      setProducts(pRes.products || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load sales returns', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  const [saleLineItems, setSaleLineItems] = useState<SaleItem[]>([])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const handleSelectSale = async (saleId: string) => {
    setSelectedSaleId(saleId)
    setSaleLineItems([])
    if (!saleId) return
    try {
      const res = await apiGet<{ items: SaleItem[] }>(`/api/sales/${saleId}`)
      setSaleLineItems(res.items || [])
      const first = res.items?.[0]
      if (first) {
        setProductId(first.product_id)
        setQuantity(String(first.quantity))
        setUnitPrice(String(first.unit_price))
      }
    } catch {
      // ignore
    }
  }

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!productId || !reason.trim()) return
    const prod = products.find((p) => p.id === productId)
    const qtyNum = Math.max(Math.floor(Number(quantity || 1)), 1)
    const priceNum = Math.max(Number(unitPrice || 0), 0)
    const ok = await confirm({
      title: 'Confirm Sales Return & Refund?',
      message: `Process return for ${qtyNum} × "${prod?.name || 'Item'}" (Refund: ${formatINR(qtyNum * priceNum)} via ${refundMethod.toUpperCase()})?`,
      confirmLabel: 'Confirm Return',
      tone: 'warning',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      await apiPost('/api/returns', {
        sale_id: selectedSaleId || null,
        items: [
          {
            product_id: productId,
            product_name: prod?.name || 'Returned Item',
            quantity: Math.max(Math.floor(Number(quantity || 1)), 1),
            unit_price: Math.max(Number(unitPrice || 0), 0),
          },
        ],
        reason: reason.trim(),
        refund_method: refundMethod,
        restock_items: conditionStatus === 'damaged' ? false : restock,
        condition_status: conditionStatus,
        notes: notes.trim(),
      })
      showToast('Sales return processed!', 'success')
      setModalOpen(false)
      setSelectedSaleId('')
      setProductId('')
      setQuantity('1')
      setUnitPrice('0')
      setReason('')
      setNotes('')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Return failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Returns"
        subtitle="Handle customer product returns, refund payouts, and optional inventory restocking"
        breadcrumbs={[{ label: 'Sales Returns' }]}
        actions={
          <PixelButton onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            New Sales Return
          </PixelButton>
        }
      />

      {!loading && returns.length === 0 ? (
        <EmptyState
          icon={<RotateCcw className="h-7 w-7" />}
          title="No sales returns yet"
          description="Process returned items from completed invoices with full refund & stock tracking."
          action={<PixelButton onClick={() => setModalOpen(true)}>Process First Return</PixelButton>}
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Return #</th>
                  <th className="px-4 py-3.5">Date (IST)</th>
                  <th className="px-4 py-3.5">Invoice / Customer</th>
                  <th className="px-4 py-3.5">Reason & Restock</th>
                  <th className="px-4 py-3.5">Method</th>
                  <th className="px-4 py-3.5 text-right">Refund</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3.5 font-bold text-[#1a73e8]">
                      <div>{r.return_number}</div>
                      <CreatorTag name={r.created_by_name} show={showCreator} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{formatISTDateTime(r.return_date)}</td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium">{r.invoice_number || 'Direct Return'}</p>
                      <p className="text-xs text-slate-500">{r.customer_name || 'Walk-in'}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p>{r.reason}</p>
                      <PixelBadge tone={r.condition_status === 'damaged' ? 'red' : r.restock_items ? 'green' : 'amber'}>
                        {r.condition_status === 'damaged'
                          ? 'Damaged Stock (Quarantined)'
                          : r.restock_items
                            ? 'Restocked'
                            : 'Not Restocked'}
                      </PixelBadge>
                    </td>
                    <td className="px-4 py-3.5 text-xs">{PAYMENT_METHOD_LABELS[r.refund_method] || r.refund_method}</td>
                    <td className="px-4 py-3.5 text-right font-bold text-rose-600">{formatINR(r.refund_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PixelCard>
      )}

      <PixelModal open={modalOpen} onClose={() => setModalOpen(false)} title="Process Sales Return">
        <form onSubmit={handleCreateReturn} className="space-y-4">
          <PixelSelect label="Link Original Invoice (Optional)" value={selectedSaleId} onChange={(e) => handleSelectSale(e.target.value)}>
            <option value="">Direct Return (No Invoice Selected)</option>
            {sales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.invoice_number} — {s.customer_name || 'Walk-in'} ({formatINR(s.total_amount)})
              </option>
            ))}
          </PixelSelect>
          {saleLineItems.length > 0 && (
            <PixelSelect
              label="Invoice Line Item"
              value={productId}
              onChange={(e) => {
                const picked = saleLineItems.find((li) => li.product_id === e.target.value)
                if (picked) {
                  setProductId(picked.product_id)
                  setQuantity(String(picked.quantity))
                  setUnitPrice(String(picked.unit_price))
                }
              }}
            >
              {saleLineItems.map((li) => (
                <option key={li.id} value={li.product_id}>
                  {li.product_name} × {li.quantity} ({formatINR(li.unit_price)})
                </option>
              ))}
            </PixelSelect>
          )}
          <PixelSelect
            label="Returned Product *"
            value={productId}
            onChange={(e) => {
              const id = e.target.value
              setProductId(id)
              const fromInvoice = saleLineItems.find((li) => li.product_id === id)
              const p = products.find((x) => x.id === id)
              if (fromInvoice) setUnitPrice(String(fromInvoice.unit_price))
              else if (p) setUnitPrice(String(p.selling_price))
            }}
            required
          >
            <option value="">Select Product…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({formatINR(p.selling_price)})</option>
            ))}
          </PixelSelect>
          <PixelSelect
            label="Returned Item Condition"
            value={conditionStatus}
            onChange={(e) => {
              const cond = e.target.value as 'sellable' | 'damaged'
              setConditionStatus(cond)
              if (cond === 'damaged') setRestock(false)
            }}
          >
            <option value="sellable">Good / Sellable Condition (Eligible for Restock)</option>
            <option value="damaged">Damaged / Defective (Do NOT add to Sellable Stock)</option>
          </PixelSelect>
          <div className="grid grid-cols-2 gap-3">
            <PixelInput label="Return Qty *" type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
            <PixelInput label="Refund Unit Price (₹) *" type="number" min="0" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
          </div>
          <PixelSelect label="Refund Method" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </PixelSelect>
          <PixelTextarea label="Return Reason *" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required />
          <label className={`flex items-center gap-2 text-sm font-medium ${conditionStatus === 'damaged' ? 'opacity-50' : ''}`}>
            <input
              type="checkbox"
              disabled={conditionStatus === 'damaged'}
              checked={conditionStatus === 'damaged' ? false : restock}
              onChange={(e) => setRestock(e.target.checked)}
              className="h-4 w-4 accent-[#1a73e8]"
            />
            Add returned item back into active stock
          </label>
          <PixelInput label="Additional Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" variant="danger" loading={submitting}>Confirm Return & Refund</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
