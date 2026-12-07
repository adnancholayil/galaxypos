import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Save, Search, ShoppingBag, Trash2 } from 'lucide-react'
import { apiDelete, apiGet, apiPost } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatINR, formatISTDateTime, generateIdempotencyKey, roundMoney } from '../lib/format'
import type { Product, Purchase, PurchasePaymentMethod, Supplier } from '../types/database'
import {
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

interface PurchaseDraftLine {
  productId: string
  variantId?: string
  imeisText?: string
  quantity: string
  unitCost: string
}

export function PurchasesPage() {
  const { health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()

  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)

  const [formOpen, setFormOpen] = useState(false)
  const [supplierModalOpen, setSupplierModalOpen] = useState(false)
  const [newSupplierName, setNewSupplierName] = useState('')
  const [newSupplierPhone, setNewSupplierPhone] = useState('')

  const [supplierId, setSupplierId] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [lines, setLines] = useState<PurchaseDraftLine[]>([{ productId: '', quantity: '1', unitCost: '0' }])
  const [discount, setDiscount] = useState('0')
  const [charges, setCharges] = useState('0')
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'partial' | 'unpaid'>('paid')
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>('bank_transfer')
  const [paidAmount, setPaidAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey())

  const [deleteTarget, setDeleteTarget] = useState<Purchase | null>(null)
  const [deleting, setDeleting] = useState(false)

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const [purRes, supRes, prodRes] = await Promise.all([
        apiGet<{ purchases: Purchase[] }>('/api/purchases'),
        apiGet<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiGet<{ products: Product[] }>('/api/products'),
      ])
      setPurchases(purRes.purchases || [])
      setSuppliers(supRes.suppliers || [])
      setProducts(prodRes.products || [])
    } finally {
      setLoading(false)
    }
  }, [health.ok])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return purchases.filter((p) => {
      if (statusFilter !== 'all' && p.payment_status !== statusFilter) return false
      if (!q) return true
      return (
        p.invoice_number.toLowerCase().includes(q) ||
        p.supplier_name.toLowerCase().includes(q)
      )
    })
  }, [purchases, search, statusFilter])

  const totals = useMemo(() => {
    const sub = lines.reduce((sum, l) => {
      const q = Math.max(Number(l.quantity) || 0, 0)
      const c = Math.max(Number(l.unitCost) || 0, 0)
      return roundMoney(sum + q * c)
    }, 0)
    const disc = Math.max(Number(discount) || 0, 0)
    const extra = Math.max(Number(charges) || 0, 0)
    const total = roundMoney(Math.max(sub - disc + extra, 0))
    return { subtotal: sub, total }
  }, [lines, discount, charges])

  const handleQuickAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSupplierName.trim()) return
    try {
      const { supplier } = await apiPost<{ supplier: Supplier }>('/api/suppliers', {
        name: newSupplierName.trim(),
        contact_number: newSupplierPhone.trim(),
      })
      setSuppliers((prev) => [...prev, supplier].sort((a, b) => a.name.localeCompare(b.name)))
      setSupplierId(supplier.id)
      setNewSupplierName('')
      setNewSupplierPhone('')
      setSupplierModalOpen(false)
      showToast(`Supplier "${supplier.name}" added`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add supplier', 'error')
    }
  }

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault()
    const validLines = lines.filter((l) => l.productId && Number(l.quantity) > 0)
    if (validLines.length === 0) {
      showToast('Add at least one valid product line item.', 'error')
      return
    }
    setSubmitting(true)
    try {
      const computedPaid =
        paymentStatus === 'paid' ? totals.total : paymentStatus === 'unpaid' ? 0 : Number(paidAmount || 0)

      await apiPost('/api/purchases', {
        supplier_id: supplierId || null,
        invoice_number: invoiceNumber.trim(),
        purchase_date: new Date().toISOString(),
        items: validLines.map((l) => ({
          product_id: l.productId,
          variant_id: l.variantId || null,
          quantity: Math.floor(Number(l.quantity)),
          unit_cost: Number(l.unitCost || 0),
          imeis: (l.imeisText || '')
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean),
        })),
        discount: Number(discount || 0),
        additional_charges: Number(charges || 0),
        paid_amount: computedPaid,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        notes: notes.trim(),
        idempotency_key: idempotencyKey,
      })

      showToast('Purchase recorded and product stock increased!', 'success')
      setIdempotencyKey(generateIdempotencyKey())
      setFormOpen(false)
      setInvoiceNumber('')
      setLines([{ productId: '', quantity: '1', unitCost: '0' }])
      setDiscount('0')
      setCharges('0')
      setNotes('')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save purchase', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeletePurchase = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiDelete(`/api/purchases/${deleteTarget.id}`)
      showToast('Purchase deleted and stock adjusted.', 'success')
      setDeleteTarget(null)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Management"
        subtitle="Record supplier invoices and automatically increase inventory stock"
        breadcrumbs={[{ label: 'Purchases' }]}
        actions={
          <PixelButton onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4" />
            New Purchase
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PixelInput
            placeholder="Search invoice # or supplier…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
          <PixelSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Payment Status</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="unpaid">Unpaid</option>
          </PixelSelect>
        </div>
      </PixelCard>

      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-7 w-7" />}
          title="No purchase records found"
          description="Record supplier stock purchases here to automatically restock products."
          action={
            <PixelButton onClick={() => setFormOpen(true)}>
              <Plus className="h-4 w-4" />
              Record First Purchase
            </PixelButton>
          }
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Invoice #</th>
                  <th className="px-4 py-3.5">Supplier</th>
                  <th className="px-4 py-3.5">Date (IST)</th>
                  <th className="px-4 py-3.5">Payment</th>
                  <th className="px-4 py-3.5 text-right">Total</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-white">{p.invoice_number}</td>
                    <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{p.supplier_name || 'Direct'}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{formatISTDateTime(p.purchase_date)}</td>
                    <td className="px-4 py-3.5">
                      <PixelBadge tone={p.payment_status === 'paid' ? 'green' : p.payment_status === 'partial' ? 'amber' : 'red'}>
                        {p.payment_status} ({p.payment_method})
                      </PixelBadge>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold">{formatINR(p.total_amount)}</td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        className="rounded-full p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete Purchase"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PixelCard>
      )}

      <PixelModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Record New Purchase"
        subtitle="Confirming increases product stock atomically."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmitPurchase} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <PixelSelect label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">Select Supplier…</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </PixelSelect>
              </div>
              <PixelButton type="button" variant="tonal" onClick={() => setSupplierModalOpen(true)}>
                <Plus className="h-4 w-4" />
              </PixelButton>
            </div>
            <PixelInput
              label="Supplier Invoice Number"
              placeholder="e.g. SUP-2026-019"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Purchased Products</span>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, { productId: '', quantity: '1', unitCost: '0' }])}
                className="text-xs font-semibold text-[#1a73e8] hover:underline cursor-pointer"
              >
                + Add Row
              </button>
            </div>
            {lines.map((line, idx) => {
              const selectedProd = products.find((p) => p.id === line.productId)
              const variants = (selectedProd?.product_variants || []).filter((v) => v.is_active)
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-end gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="col-span-12 sm:col-span-6">
                    <PixelSelect
                      label="Product"
                      value={line.productId}
                      onChange={(e) => {
                        const prodId = e.target.value
                        const found = products.find((p) => p.id === prodId)
                        setLines((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx
                              ? {
                                  ...row,
                                  productId: prodId,
                                  variantId: '',
                                  unitCost: found?.purchase_price ? String(found.purchase_price) : row.unitCost,
                                }
                              : row
                          )
                        )
                      }}
                      required
                    >
                      <option value="">Select Product…</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Stock: {p.quantity})
                        </option>
                      ))}
                    </PixelSelect>
                  </div>
                  <div className="col-span-5 sm:col-span-2">
                    <PixelInput
                      label="Qty"
                      type="number"
                      min="1"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) => prev.map((row, rIdx) => (rIdx === idx ? { ...row, quantity: e.target.value } : row)))
                      }
                      required
                    />
                  </div>
                  <div className="col-span-5 sm:col-span-3">
                    <PixelInput
                      label="Cost (₹)"
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitCost}
                      onChange={(e) =>
                        setLines((prev) => prev.map((row, rIdx) => (rIdx === idx ? { ...row, unitCost: e.target.value } : row)))
                      }
                      required
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex justify-end pb-1">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, rIdx) => rIdx !== idx))}
                        className="rounded-full p-2 text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {variants.length > 0 && (
                    <div className="col-span-12 sm:col-span-6">
                      <PixelSelect
                        label="Variant / Quality"
                        value={line.variantId || ''}
                        onChange={(e) => {
                          const vId = e.target.value
                          const vObj = variants.find((v) => v.id === vId)
                          setLines((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx
                                ? {
                                    ...row,
                                    variantId: vId,
                                    unitCost: vObj ? String(vObj.purchase_price) : row.unitCost,
                                  }
                                : row
                            )
                          )
                        }}
                      >
                        <option value="">Base Product</option>
                        {variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.variant_name} ({v.quality_level}) — Stock {v.quantity}
                          </option>
                        ))}
                      </PixelSelect>
                    </div>
                  )}
                  <div className={variants.length > 0 ? 'col-span-12 sm:col-span-6' : 'col-span-12'}>
                    <PixelInput
                      label="IMEIs (Optional, comma-separated)"
                      placeholder="3599..., 3598..."
                      value={line.imeisText || ''}
                      onChange={(e) =>
                        setLines((prev) => prev.map((row, rIdx) => (rIdx === idx ? { ...row, imeisText: e.target.value } : row)))
                      }
                    />
                  </div>
                </div>
              )
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <PixelInput label="Discount (₹)" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            <PixelInput label="Extra Charges (₹)" type="number" min="0" step="0.01" value={charges} onChange={(e) => setCharges(e.target.value)} />
            <PixelSelect
              label="Status"
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as 'paid' | 'partial' | 'unpaid')}
            >
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="unpaid">Unpaid</option>
            </PixelSelect>
            <PixelSelect
              label="Method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PurchasePaymentMethod)}
            >
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="credit">Credit</option>
            </PixelSelect>
          </div>

          {paymentStatus === 'partial' && (
            <PixelInput label="Paid Amount (₹)" type="number" min="0" step="0.01" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
          )}

          <PixelTextarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />

          <div className="flex items-center justify-between rounded-2xl bg-[var(--pixel-surface-tonal)] p-4">
            <span className="text-sm font-medium">Subtotal: {formatINR(totals.subtotal)}</span>
            <span className="text-lg font-bold text-slate-900 dark:text-white">Total: {formatINR(totals.total)}</span>
          </div>

          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" loading={submitting}>
              <Save className="h-4 w-4" />
              Confirm Purchase & Restock
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      <PixelModal open={supplierModalOpen} onClose={() => setSupplierModalOpen(false)} title="Add Supplier">
        <form onSubmit={handleQuickAddSupplier} className="space-y-4">
          <PixelInput label="Supplier Name *" value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} required />
          <PixelInput label="Contact Number" value={newSupplierPhone} onChange={(e) => setNewSupplierPhone(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setSupplierModalOpen(false)}>
              Cancel
            </PixelButton>
            <PixelButton type="submit">Save Supplier</PixelButton>
          </div>
        </form>
      </PixelModal>

      <PixelModal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Purchase">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Delete purchase <strong>{deleteTarget?.invoice_number}</strong>? Stock added by this purchase will be deducted if still available.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PixelButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PixelButton>
          <PixelButton variant="danger" loading={deleting} onClick={handleDeletePurchase}>Delete</PixelButton>
        </div>
      </PixelModal>
    </div>
  )
}
