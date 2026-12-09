import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Edit3, Eye, Plus, Save, Search, ShoppingBag, Trash2 } from 'lucide-react'
import { apiDelete, apiGet, apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime, generateIdempotencyKey, roundMoney } from '../lib/format'
import type {
  Product,
  ProductCategory,
  ProductType,
  Purchase,
  PurchaseItem,
  PurchasePaymentMethod,
  Supplier,
} from '../types/database'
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

interface PurchaseDraftLine {
  productId: string
  variantId?: string
  imeisText?: string
  quantity: string
  unitCost: string
}

export function PurchasesPage() {
  const { health, syncTick, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()

  const cachedPur = readCache<{ purchases?: Purchase[] }>('purchases')?.purchases
  const [purchases, setPurchases] = useState<Purchase[]>(() => cachedPur || [])
  const [suppliers, setSuppliers] = useState<Supplier[]>(
    () => readCache<{ suppliers?: Supplier[] }>('suppliers')?.suppliers || []
  )
  const [products, setProducts] = useState<Product[]>(
    () => readCache<{ products?: Product[] }>('products')?.products || []
  )
  const [categories, setCategories] = useState<ProductCategory[]>(
    () => readCache<{ categories?: ProductCategory[] }>('categories')?.categories || []
  )
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(() => !cachedPur)

  const [formOpen, setFormOpen] = useState(false)
  const [supplierModalOpen, setSupplierModalOpen] = useState(false)
  const [newSupplierName, setNewSupplierName] = useState('')
  const [newSupplierPhone, setNewSupplierPhone] = useState('')

  // Quick-create product modal directly from Purchase line item
  const [quickProdLineIdx, setQuickProdLineIdx] = useState<number | null>(null)
  const [qpName, setQpName] = useState('')
  const [qpBrand, setQpBrand] = useState('')
  const [qpModel, setQpModel] = useState('')
  const [qpType, setQpType] = useState<ProductType>('smartphone')
  const [qpCatId, setQpCatId] = useState('')
  const [qpSku, setQpSku] = useState('')
  const [qpBarcode, setQpBarcode] = useState('')
  const [qpBuyPrice, setQpBuyPrice] = useState('')
  const [qpSellPrice, setQpSellPrice] = useState('')
  const [savingQp, setSavingQp] = useState(false)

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
  const [viewPurchase, setViewPurchase] = useState<{ purchase: Purchase; items: PurchaseItem[] } | null>(null)
  const [editPurchase, setEditPurchase] = useState<Purchase | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 8

  const hasUnsavedPurchase =
    (formOpen &&
      (Boolean(supplierId) ||
        Boolean(invoiceNumber.trim()) ||
        Boolean(notes.trim()) ||
        Boolean(paidAmount.trim()) ||
        lines.some((l) => Boolean(l.productId) || Number(l.unitCost || 0) > 0 || Boolean(l.imeisText?.trim())))) ||
    Boolean(editPurchase)

  useUnsavedChangesWarning(hasUnsavedPurchase, {
    title: 'Discard Purchase Entry?',
    message: 'You have unsaved purchase details or line items entered. Going back or leaving now will discard them.',
  })

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const [purRes, supRes, prodRes, catRes] = await Promise.all([
        apiGetWithCache<{ purchases: Purchase[] }>('purchases', '/api/purchases'),
        apiGetWithCache<{ suppliers: Supplier[] }>('suppliers', '/api/suppliers'),
        apiGetWithCache<{ products: Product[] }>('products', '/api/products'),
        apiGetWithCache<{ categories: ProductCategory[] }>('categories', '/api/categories').catch(() => ({
          data: { categories: [] },
        })),
      ])
      setPurchases(purRes.data.purchases || [])
      setSuppliers(supRes.data.suppliers || [])
      setProducts(prodRes.data.products || [])
      setCategories(catRes.data.categories || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load purchases', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  const openQuickProductModal = (lineIdx: number) => {
    setQuickProdLineIdx(lineIdx)
    setQpName('')
    setQpBrand('')
    setQpModel('')
    setQpType('smartphone')
    setQpCatId(categories[0]?.id || '')
    const rand = Math.floor(10000 + Math.random() * 90000)
    setQpSku(`GM-${rand}`)
    setQpBarcode('')
    setQpBuyPrice('')
    setQpSellPrice('')
  }

  const handleQuickAddProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!qpName.trim() || !qpSku.trim() || savingQp) return
    setSavingQp(true)
    try {
      const { product } = await apiPost<{ product: Product }>('/api/products', {
        name: qpName.trim(),
        brand: qpBrand.trim(),
        model: qpModel.trim(),
        product_type: qpType,
        category_id: qpCatId || null,
        sku: qpSku.trim(),
        barcode: qpBarcode.trim() || null,
        purchase_price: Math.max(Number(qpBuyPrice || 0), 0),
        selling_price: Math.max(Number(qpSellPrice || 0), 0),
        quantity: 0,
      })
      setProducts((prev) => [...prev, product].sort((a, b) => a.name.localeCompare(b.name)))
      if (quickProdLineIdx !== null) {
        setLines((prev) =>
          prev.map((row, rIdx) =>
            rIdx === quickProdLineIdx
              ? {
                  ...row,
                  productId: product.id,
                  variantId: '',
                  unitCost: String(product.purchase_price || 0),
                }
              : row
          )
        )
      }
      setQuickProdLineIdx(null)
      showToast(`Product "${product.name}" created and selected!`, 'success')
      triggerSyncRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create product', 'error')
    } finally {
      setSavingQp(false)
    }
  }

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

  useEffect(() => {
    setPage(1)
  }, [search, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  const openViewPurchase = async (p: Purchase) => {
    try {
      const res = await apiGet<{ purchase: Purchase; items: PurchaseItem[] }>(`/api/purchases/${p.id}`)
      setViewPurchase(res)
    } catch (err) {
      setViewPurchase({ purchase: p, items: p.purchase_items || [] })
      showToast(err instanceof Error ? err.message : 'Showing summary details', 'info')
    }
  }

  const handleSaveEditPurchase = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editPurchase || savingEdit) return
    const ok = await confirm({
      title: 'Update Purchase Order?',
      message: `Save changes to purchase invoice "${editPurchase.invoice_number}"?`,
      confirmLabel: 'Save Purchase',
      tone: 'warning',
    })
    if (!ok) return
    setSavingEdit(true)
    try {
      await apiPatch(`/api/purchases/${editPurchase.id}`, {
        supplier_id: editPurchase.supplier_id || null,
        invoice_number: editPurchase.invoice_number,
        discount: editPurchase.discount,
        additional_charges: editPurchase.additional_charges,
        paid_amount: editPurchase.paid_amount,
        payment_status: editPurchase.payment_status,
        payment_method: editPurchase.payment_method,
        notes: editPurchase.notes,
      })
      showToast('Purchase order updated cleanly.', 'success')
      setEditPurchase(null)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error')
    } finally {
      setSavingEdit(false)
    }
  }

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
    const ok = await confirm({
      title: 'Add New Supplier?',
      message: `Create supplier "${newSupplierName.trim()}" and select it for this purchase?`,
      confirmLabel: 'Add Supplier',
      tone: 'primary',
    })
    if (!ok) return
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
    const ok = await confirm({
      title: 'Confirm Purchase & Restock?',
      message: `Record purchase order (${validLines.length} item line(s), Total: ${formatINR(totals.total)}) and increase inventory stock?`,
      confirmLabel: 'Confirm Purchase',
      tone: 'primary',
    })
    if (!ok) return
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
      setSupplierId('')
      setInvoiceNumber('')
      setLines([{ productId: '', quantity: '1', unitCost: '0' }])
      setDiscount('0')
      setCharges('0')
      setPaymentStatus('paid')
      setPaymentMethod('bank_transfer')
      setPaidAmount('')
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
          <div className="divide-y divide-[var(--pixel-border)] sm:hidden">
            {paginated.map((p) => (
              <div
                key={p.id}
                onClick={() => openViewPurchase(p)}
                className="p-3.5 space-y-2 cursor-pointer hover:bg-[var(--pixel-surface-container)]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-sm text-[var(--pixel-text)]">{p.invoice_number}</p>
                    <p className="text-xs text-[var(--pixel-text-muted)]">
                      {p.supplier_name || 'Direct'} • {formatISTDateTime(p.purchase_date)}
                    </p>
                    <CreatorTag name={p.created_by_name} show={showCreator} />
                  </div>
                  <PixelBadge tone={p.payment_status === 'paid' ? 'green' : p.payment_status === 'partial' ? 'amber' : 'red'}>
                    {p.payment_status}
                  </PixelBadge>
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="font-bold text-sm">{formatINR(p.total_amount)}</span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => openViewPurchase(p)} className="rounded-full p-2 text-[var(--pixel-text-muted)]" title="View Purchase">
                      <Eye className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => setEditPurchase({ ...p })} className="rounded-full p-2 text-[#0b57d0]" title="Edit Purchase">
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(p)} className="rounded-full p-2 text-rose-600" title="Delete Purchase">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto sm:block">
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
                {paginated.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-white">
                      <div>{p.invoice_number}</div>
                      <CreatorTag name={p.created_by_name} show={showCreator} />
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{p.supplier_name || 'Direct'}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{formatISTDateTime(p.purchase_date)}</td>
                    <td className="px-4 py-3.5">
                      <PixelBadge tone={p.payment_status === 'paid' ? 'green' : p.payment_status === 'partial' ? 'amber' : 'red'}>
                        {p.payment_status} ({p.payment_method})
                      </PixelBadge>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold">{formatINR(p.total_amount)}</td>
                    <td className="px-4 py-3.5 text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => openViewPurchase(p)}
                        className="rounded-full p-2 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                        title="View Purchase"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPurchase({ ...p })}
                        className="rounded-full p-2 text-[#0b57d0] hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                        title="Edit Purchase"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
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
          <PaginationBar page={page} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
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
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--pixel-text-muted)]">
                        Product *
                      </span>
                      <button
                        type="button"
                        onClick={() => openQuickProductModal(idx)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#d3e3fd] px-2.5 py-0.5 text-[11px] font-semibold text-[#041e49] hover:bg-[#c2d7fa] dark:bg-[#0842a0] dark:text-[#d3e3fd] cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        New Product
                      </button>
                    </div>
                    <PixelSelect
                      value={line.productId}
                      searchPlaceholder="Search product name, brand, or SKU…"
                      onAddNew={() => openQuickProductModal(idx)}
                      addNewLabel="+ New Product"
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

      <PixelModal open={Boolean(viewPurchase)} onClose={() => setViewPurchase(null)} title={`Purchase: ${viewPurchase?.purchase.invoice_number || ''}`} subtitle={viewPurchase ? `${viewPurchase.purchase.supplier_name || 'Direct'} • ${formatISTDateTime(viewPurchase.purchase.purchase_date)}` : ''}>
        {viewPurchase && (
          <div className="space-y-3 text-sm">
            <div className="divide-y divide-[var(--pixel-border)] rounded-2xl border border-[var(--pixel-border)]">
              {viewPurchase.items.map((it) => (
                <div key={it.id} className="flex items-center justify-between p-3 text-xs">
                  <div>
                    <p className="font-bold text-[var(--pixel-text)]">{it.product_name} {it.variant_name ? `(${it.variant_name})` : ''}</p>
                    <p className="text-[var(--pixel-text-muted)]">{it.quantity} × {formatINR(it.unit_cost)}</p>
                  </div>
                  <span className="font-bold">{formatINR(it.line_total)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 rounded-2xl bg-[var(--pixel-surface-container)] p-3 text-xs">
              <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(viewPurchase.purchase.subtotal)}</span></div>
              <div className="flex justify-between"><span>Discount</span><span>- {formatINR(viewPurchase.purchase.discount)}</span></div>
              <div className="flex justify-between"><span>Extra Charges</span><span>+ {formatINR(viewPurchase.purchase.additional_charges)}</span></div>
              <div className="flex justify-between font-bold text-sm border-t border-[var(--pixel-border)] pt-1.5"><span>Total</span><span>{formatINR(viewPurchase.purchase.total_amount)}</span></div>
              <div className="flex justify-between"><span>Paid ({viewPurchase.purchase.payment_method})</span><span>{formatINR(viewPurchase.purchase.paid_amount)}</span></div>
            </div>
            {viewPurchase.purchase.notes && <p className="text-xs text-[var(--pixel-text-muted)]">Notes: {viewPurchase.purchase.notes}</p>}
            <div className="flex justify-end gap-2">
              <PixelButton size="sm" variant="tonal" onClick={() => { setEditPurchase({ ...viewPurchase.purchase }); setViewPurchase(null) }}>
                <Edit3 className="h-3.5 w-3.5" /> Edit Purchase
              </PixelButton>
              <PixelButton size="sm" variant="secondary" onClick={() => setViewPurchase(null)}>Close</PixelButton>
            </div>
          </div>
        )}
      </PixelModal>

      <PixelModal open={Boolean(editPurchase)} onClose={() => setEditPurchase(null)} title={`Edit Purchase: ${editPurchase?.invoice_number || ''}`}>
        {editPurchase && (
          <form onSubmit={handleSaveEditPurchase} className="space-y-3">
            <PixelSelect label="Supplier" value={editPurchase.supplier_id || ''} onChange={(e) => setEditPurchase({ ...editPurchase, supplier_id: e.target.value || null })}>
              <option value="">Direct / None</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </PixelSelect>
            <PixelInput label="Invoice Number *" value={editPurchase.invoice_number} onChange={(e) => setEditPurchase({ ...editPurchase, invoice_number: e.target.value })} required />
            <div className="grid grid-cols-3 gap-2.5">
              <PixelInput label="Discount (₹)" type="number" step="0.01" value={String(editPurchase.discount)} onChange={(e) => setEditPurchase({ ...editPurchase, discount: Number(e.target.value || 0) })} />
              <PixelInput label="Charges (₹)" type="number" step="0.01" value={String(editPurchase.additional_charges)} onChange={(e) => setEditPurchase({ ...editPurchase, additional_charges: Number(e.target.value || 0) })} />
              <PixelInput label="Paid (₹)" type="number" step="0.01" value={String(editPurchase.paid_amount)} onChange={(e) => setEditPurchase({ ...editPurchase, paid_amount: Number(e.target.value || 0) })} />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <PixelSelect label="Status" value={editPurchase.payment_status} onChange={(e) => setEditPurchase({ ...editPurchase, payment_status: e.target.value as 'paid' | 'partial' | 'unpaid' })}>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="unpaid">Unpaid</option>
              </PixelSelect>
              <PixelSelect label="Method" value={editPurchase.payment_method} onChange={(e) => setEditPurchase({ ...editPurchase, payment_method: e.target.value as PurchasePaymentMethod })}>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="credit">Credit</option>
              </PixelSelect>
            </div>
            <PixelTextarea label="Notes" rows={2} value={editPurchase.notes || ''} onChange={(e) => setEditPurchase({ ...editPurchase, notes: e.target.value })} />
            <div className="flex justify-end gap-2">
              <PixelButton type="button" variant="secondary" onClick={() => setEditPurchase(null)}>Cancel</PixelButton>
              <PixelButton type="submit" loading={savingEdit}>Save Changes</PixelButton>
            </div>
          </form>
        )}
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

      {/* Quick Create New Product Modal (directly from Purchase Product column) */}
      <PixelModal
        open={quickProdLineIdx !== null}
        onClose={() => setQuickProdLineIdx(null)}
        title="New Product (Quick Add)"
        subtitle="Creates the product and selects it in this purchase row automatically."
      >
        <form onSubmit={handleQuickAddProduct} className="space-y-3">
          <PixelInput
            label="Product Name *"
            placeholder="e.g. Samsung Galaxy A55 5G"
            value={qpName}
            onChange={(e) => setQpName(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelSelect
              label="Product Type"
              value={qpType}
              onChange={(e) => setQpType(e.target.value as ProductType)}
            >
              <option value="smartphone">Smartphone</option>
              <option value="feature_phone">Feature Phone</option>
              <option value="accessory">Accessory</option>
              <option value="spare_part">Spare Part</option>
              <option value="charger">Charger</option>
              <option value="earphone">Earphone / Audio</option>
              <option value="smartwatch">Smartwatch</option>
              <option value="tablet">Tablet</option>
              <option value="other">Other</option>
            </PixelSelect>
            <PixelSelect
              label="Category"
              value={qpCatId}
              onChange={(e) => setQpCatId(e.target.value)}
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </PixelSelect>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelInput label="Brand" placeholder="e.g. Samsung" value={qpBrand} onChange={(e) => setQpBrand(e.target.value)} />
            <PixelInput label="Model" placeholder="e.g. A55 5G" value={qpModel} onChange={(e) => setQpModel(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelInput label="SKU *" value={qpSku} onChange={(e) => setQpSku(e.target.value)} required />
            <PixelInput label="Barcode (Optional)" value={qpBarcode} onChange={(e) => setQpBarcode(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelInput
              label="Purchase Cost (₹)"
              type="number"
              min="0"
              step="0.01"
              value={qpBuyPrice}
              onChange={(e) => setQpBuyPrice(e.target.value)}
            />
            <PixelInput
              label="Selling Price (₹)"
              type="number"
              min="0"
              step="0.01"
              value={qpSellPrice}
              onChange={(e) => setQpSellPrice(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <PixelButton type="button" variant="secondary" onClick={() => setQuickProdLineIdx(null)}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" loading={savingQp}>
              <Plus className="h-4 w-4" />
              Create &amp; Select
            </PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
