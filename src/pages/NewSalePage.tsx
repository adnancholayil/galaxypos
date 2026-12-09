import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  CheckCircle2,
  CloudOff,
  Eye,
  EyeOff,
  Minus,
  Plus,
  ScanBarcode,
  Search,
  ShoppingCart,
  Trash2,
  User,
} from 'lucide-react'
import { apiGet, apiGetWithCache, apiPost, OfflineError } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { useDebouncedValue } from '../lib/hooks'
import {
  clearSavedCart,
  enqueueOfflineBill,
  readSavedCart,
  writeSavedCart,
} from '../lib/offlineQueue'
import { calculateCartTotals } from '../lib/calculations'
import { formatINR, generateIdempotencyKey } from '../lib/format'
import type {
  Customer,
  PaymentMethod,
  Product,
  ProductImei,
  ProductVariant,
} from '../types/database'
const BarcodeScannerModal = lazy(() =>
  import('../components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
)
import {
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  SearchableSelect,
  SkeletonBox,
} from '../components/ui/PixelComponents'

interface CartItem {
  key: string
  product: Product
  variant?: ProductVariant | null
  quantity: number
  unitPrice: number
  discount: number
  taxRate: number
  imeiId?: string | null
  imeiNumber: string
}

interface PersistedCartState {
  cart: CartItem[]
  invoiceDiscount: string
  taxRate: string
  paymentMethod: PaymentMethod
  isPartialPayment: boolean
  paidAmount: string
  isSplitPayment?: boolean
  splitCash?: string
  splitUpi?: string
  splitCard?: string
  selectedCustomerId: string
  customerName: string
  customerPhone: string
  notes: string
}

export function NewSalePage() {
  const { userName } = useAuth()
  const { health, isFeatureEnabled, isOnline, queuedBills, syncTick, triggerSyncRefresh, refreshQueueState, getSettingValue } =
    useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const searchInputRef = useRef<HTMLInputElement>(null)

  const defaultTax = Number(getSettingValue('invoice', { default_tax_rate: 0 }).default_tax_rate ?? 0)
  const saved = useMemo(() => readSavedCart<PersistedCartState>(), [])

  const [products, setProducts] = useState<Product[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [availableImeis, setAvailableImeis] = useState<ProductImei[]>([])
  const [loadingProducts, setLoadingProducts] = useState(true)
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 120)

  const [cart, setCart] = useState<CartItem[]>(() =>
    (saved?.cart || []).map((c) => ({ ...c, key: c.key || c.product.id }))
  )
  const [invoiceDiscount, setInvoiceDiscount] = useState(() => saved?.invoiceDiscount ?? '0')
  const [taxRate, setTaxRate] = useState(() => saved?.taxRate ?? String(defaultTax))
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => saved?.paymentMethod ?? 'cash')
  const [isPartialPayment, setIsPartialPayment] = useState(() => saved?.isPartialPayment ?? false)
  const [paidAmount, setPaidAmount] = useState(() => saved?.paidAmount ?? '')
  const [isSplitPayment, setIsSplitPayment] = useState(() => saved?.isSplitPayment ?? false)
  const [splitCash, setSplitCash] = useState(() => saved?.splitCash ?? '0')
  const [splitUpi, setSplitUpi] = useState(() => saved?.splitUpi ?? '0')
  const [splitCard, setSplitCard] = useState(() => saved?.splitCard ?? '0')
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => saved?.selectedCustomerId ?? '')
  const [customerName, setCustomerName] = useState(() => saved?.customerName ?? '')
  const [customerPhone, setCustomerPhone] = useState(() => saved?.customerPhone ?? '')
  const [notes, setNotes] = useState(() => saved?.notes ?? '')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [showProductCards, setShowProductCards] = useState(false)
  const [productPage, setProductPage] = useState(1)
  const [isCartInView, setIsCartInView] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey())

  const [variantPickProduct, setVariantPickProduct] = useState<Product | null>(null)
  const [quickCustOpen, setQuickCustOpen] = useState(false)
  const [quickCustName, setQuickCustName] = useState('')
  const [quickCustPhone, setQuickCustPhone] = useState('')
  const [savingCust, setSavingCust] = useState(false)

  const hasUnsavedBill =
    cart.length > 0 ||
    Boolean(
      customerName.trim() ||
        customerPhone.trim() ||
        notes.trim() ||
        Number(invoiceDiscount || 0) > 0 ||
        (isPartialPayment && Number(paidAmount || 0) > 0) ||
        (isSplitPayment &&
          (Number(splitCash || 0) > 0 || Number(splitUpi || 0) > 0 || Number(splitCard || 0) > 0))
    )

  const { allowNavigation } = useUnsavedChangesWarning(hasUnsavedBill, {
    title: 'Leave Billing Screen?',
    message:
      'You have bill items or customer details entered on this screen. Going back or switching pages now may leave this bill incomplete.',
  })

  // Persist cart state across accidental refreshes
  useEffect(() => {
    writeSavedCart<PersistedCartState>({
      cart,
      invoiceDiscount,
      taxRate,
      paymentMethod,
      isPartialPayment,
      paidAmount,
      isSplitPayment,
      splitCash,
      splitUpi,
      splitCard,
      selectedCustomerId,
      customerName,
      customerPhone,
      notes,
    })
  }, [
    cart,
    invoiceDiscount,
    taxRate,
    paymentMethod,
    isPartialPayment,
    paidAmount,
    isSplitPayment,
    splitCash,
    splitUpi,
    splitCard,
    selectedCustomerId,
    customerName,
    customerPhone,
    notes,
  ])

  const loadData = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoadingProducts(false)
      return
    }
    try {
      const [pRes, cRes, imRes] = await Promise.all([
        apiGetWithCache<{ products: Product[] }>('products', '/api/products'),
        apiGetWithCache<{ customers: Customer[] }>('customers', '/api/customers'),
        apiGet<{ imeis: ProductImei[] }>('/api/imeis?status=available').catch(() => ({ imeis: [] })),
      ])
      const loadedProducts = pRes.data.products || []
      setProducts(loadedProducts)
      setCustomers(cRes.data.customers || [])
      setAvailableImeis(imRes.imeis || [])
      setCart((prev) =>
        prev.map((item) => {
          const fresh = loadedProducts.find((p) => p.id === item.product.id)
          if (!fresh) return item
          const freshVariant = item.variant
            ? (fresh.product_variants || []).find((v) => v.id === item.variant?.id) || item.variant
            : null
          const maxQty = freshVariant ? freshVariant.quantity : fresh.quantity
          return {
            ...item,
            product: fresh,
            variant: freshVariant,
            unitPrice: item.unitPrice > 0 ? item.unitPrice : freshVariant?.selling_price ?? fresh.selling_price,
            quantity: Math.min(item.quantity, Math.max(maxQty, 1)),
          }
        })
      )
    } catch {
      // ignore if offline with empty cache
    } finally {
      setLoadingProducts(false)
    }
  }, [health.ok, isOnline])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const addVariantOrBaseToCart = useCallback(
    (product: Product, variant?: ProductVariant | null, presetImei?: ProductImei | null) => {
      const availQty = variant ? variant.quantity : product.quantity
      if (availQty <= 0 && !isFeatureEnabled('allow_negative_stock')) {
        showToast(`"${product.name}"${variant ? ` (${variant.variant_name})` : ''} is out of stock.`, 'warning')
        return
      }
      const key = `${product.id}:${variant?.id || 'base'}:${presetImei?.id || 'none'}`
      const unitPrice = presetImei?.selling_price || variant?.selling_price || product.selling_price
      setCart((prev) => {
        const existing = prev.find((i) => i.key === key)
        if (existing) {
          if (existing.quantity >= availQty && !isFeatureEnabled('allow_negative_stock')) {
            showToast(`Only ${availQty} unit(s) available.`, 'warning')
            return prev
          }
          return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i))
        }
        return [
          ...prev,
          {
            key,
            product,
            variant: variant || null,
            quantity: 1,
            unitPrice,
            discount: 0,
            taxRate: product.tax_rate > 0 ? product.tax_rate : Number(taxRate || 0),
            imeiId: presetImei?.id || null,
            imeiNumber: presetImei?.imei_1 || product.imei_number || '',
          },
        ]
      })
    },
    [showToast, taxRate, isFeatureEnabled]
  )

  const addProductToCart = useCallback(
    (product: Product) => {
      const activeVariants = (product.product_variants || []).filter((v) => v.is_active)
      if (isFeatureEnabled('product_variants') && activeVariants.length > 0) {
        setVariantPickProduct(product)
        return
      }
      addVariantOrBaseToCart(product, null, null)
    },
    [addVariantOrBaseToCart, isFeatureEnabled]
  )

  useEffect(() => {
    const addId = searchParams.get('addProduct')
    if (addId && products.length > 0) {
      const target = products.find((p) => p.id === addId)
      if (target) {
        addProductToCart(target)
        allowNavigation()
        navigate('/pos', { replace: true })
      }
    }
  }, [searchParams, products, addProductToCart, navigate, allowNavigation])

  const filteredProducts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase()
    const baseList = q
      ? products.filter((p) => {
          const directMatch = [
            p.name,
            p.brand,
            p.model,
            p.sku,
            p.barcode,
            p.imei_number,
            p.serial_number,
          ]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
          if (directMatch) return true
          return (p.product_variants || []).some((v) =>
            [v.variant_name, v.sku, v.barcode]
              .filter(Boolean)
              .some((s) => String(s).toLowerCase().includes(q))
          )
        })
      : [...products].sort((a, b) => {
          const ta = new Date(a.last_purchased_at || a.updated_at || a.created_at).getTime()
          const tb = new Date(b.last_purchased_at || b.updated_at || b.created_at).getTime()
          return tb - ta
        })
    return baseList
  }, [products, debouncedQuery])

  const productPageSize = 3
  const productTotalPages = Math.max(1, Math.ceil(filteredProducts.length / productPageSize))
  const paginatedProducts = useMemo(
    () => filteredProducts.slice((productPage - 1) * productPageSize, productPage * productPageSize),
    [filteredProducts, productPage]
  )

  useEffect(() => {
    setProductPage(1)
  }, [debouncedQuery, showProductCards])

  const cartSectionRef = useRef<HTMLDivElement>(null)
  const allowNegativeStock = isFeatureEnabled('allow_negative_stock')

  useEffect(() => {
    const el = cartSectionRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsCartInView(false)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        setIsCartInView(Boolean(entry?.isIntersecting))
      },
      { threshold: 0.15 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const handleCloseScanner = useCallback(() => setScannerOpen(false), [])

  const handleBarcodeDetected = useCallback(
    (code: string) => {
      const normalized = code.trim().toLowerCase()
      if (!normalized) return

      const matchedImei = availableImeis.find(
        (im) =>
          im.imei_1.toLowerCase() === normalized ||
          (im.imei_2 || '').toLowerCase() === normalized ||
          (im.serial_number || '').toLowerCase() === normalized
      )
      if (matchedImei) {
        const prod = products.find((p) => p.id === matchedImei.product_id)
        if (prod) {
          addVariantOrBaseToCart(prod, null, matchedImei)
          showToast(`Added "${prod.name}" (IMEI ${matchedImei.imei_1}) to bill`, 'success')
          return
        }
      }

      // Check variant barcode / SKU first
      for (const prod of products) {
        const matchedVar = (prod.product_variants || []).find(
          (v) =>
            v.is_active &&
            ((v.barcode || '').toLowerCase() === normalized || v.sku.toLowerCase() === normalized)
        )
        if (matchedVar) {
          addVariantOrBaseToCart(prod, matchedVar, null)
          showToast(`Added "${prod.name}" (${matchedVar.variant_name}) to bill`, 'success')
          return
        }
      }

      const exactMatch = products.find(
        (p) =>
          (p.barcode || '').toLowerCase() === normalized ||
          p.sku.toLowerCase() === normalized ||
          (p.imei_number || '').toLowerCase() === normalized
      )
      if (exactMatch) {
        addProductToCart(exactMatch)
        showToast(`Added "${exactMatch.name}" to bill`, 'success')
      } else {
        setQuery(code)
        showToast(`No exact match for "${code}" — showing search results`, 'info')
      }
    },
    [availableImeis, products, addVariantOrBaseToCart, addProductToCart, showToast]
  )

  const updateCartUnitPrice = (cartKey: string, nextPrice: number) => {
    const safePrice = Number.isFinite(nextPrice) && nextPrice >= 0 ? nextPrice : 0
    setCart((prev) => prev.map((c) => (c.key === cartKey ? { ...c, unitPrice: safePrice } : c)))
  }

  const updateCartQty = (cartKey: string, nextQty: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.key !== cartKey) return item
          if (nextQty <= 0) return null
          const maxQty = item.variant ? item.variant.quantity : item.product.quantity
          if (nextQty > maxQty && !isFeatureEnabled('allow_negative_stock')) {
            showToast(`Max available stock is ${maxQty}`, 'warning')
            return { ...item, quantity: maxQty }
          }
          return { ...item, quantity: nextQty }
        })
        .filter(Boolean) as CartItem[]
    )
  }

  const handleSelectCustomer = (custId: string) => {
    setSelectedCustomerId(custId)
    const found = customers.find((c) => c.id === custId)
    if (found) {
      setCustomerName(found.name)
      setCustomerPhone(found.phone)
    } else {
      setCustomerName('')
      setCustomerPhone('')
    }
  }

  const totals = useMemo(() => {
    return calculateCartTotals(
      cart.map((c) => ({
        quantity: c.quantity,
        unitPrice: c.unitPrice,
        unitCost: c.variant?.purchase_price ?? c.product.purchase_price ?? 0,
        discount: c.discount,
        taxRate: c.taxRate,
      })),
      Number(invoiceDiscount || 0),
      Number(taxRate || 0)
    )
  }, [cart, invoiceDiscount, taxRate])

  const splitPaymentsList = useMemo(() => {
    if (!isSplitPayment) return []
    const list: Array<{ method: PaymentMethod; amount: number }> = []
    if (Number(splitCash || 0) > 0) list.push({ method: 'cash', amount: Number(splitCash) })
    if (Number(splitUpi || 0) > 0) list.push({ method: 'upi', amount: Number(splitUpi) })
    if (Number(splitCard || 0) > 0) list.push({ method: 'card', amount: Number(splitCard) })
    return list
  }, [isSplitPayment, splitCash, splitUpi, splitCard])

  const splitTotalPaid = splitPaymentsList.reduce((s, p) => s + p.amount, 0)
  const effectivePaid = isSplitPayment
    ? Math.min(splitTotalPaid, totals.totalAmount)
    : isPartialPayment
      ? Math.min(Math.max(Number(paidAmount || 0), 0), totals.totalAmount)
      : totals.totalAmount
  const balanceDue = Math.max(totals.totalAmount - effectivePaid, 0)

  const resetCartState = () => {
    setIdempotencyKey(generateIdempotencyKey())
    setCart([])
    setInvoiceDiscount('0')
    setIsPartialPayment(false)
    setPaidAmount('')
    setIsSplitPayment(false)
    setSplitCash('0')
    setSplitUpi('0')
    setSplitCard('0')
    setSelectedCustomerId('')
    setCustomerName('')
    setCustomerPhone('')
    setNotes('')
    clearSavedCart()
  }

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!quickCustName.trim()) return
    const ok = await confirm({
      title: 'Add New Customer?',
      message: `Add "${quickCustName.trim()}" to customers and select for this bill?`,
      confirmLabel: 'Add Customer',
      tone: 'primary',
    })
    if (!ok) return
    setSavingCust(true)
    try {
      const { customer } = await apiPost<{ customer: Customer }>('/api/customers', {
        name: quickCustName.trim(),
        phone: quickCustPhone.trim(),
      })
      setCustomers((prev) => [...prev, customer].sort((a, b) => a.name.localeCompare(b.name)))
      setSelectedCustomerId(customer.id)
      setCustomerName(customer.name)
      setCustomerPhone(customer.phone)
      setQuickCustOpen(false)
      setQuickCustName('')
      setQuickCustPhone('')
      showToast(`Customer "${customer.name}" added`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create customer', 'error')
    } finally {
      setSavingCust(false)
    }
  }

  const handleCompleteSale = async (e: React.FormEvent) => {
    e.preventDefault()
    if (cart.length === 0) return

    const itemCount = cart.reduce((s, c) => s + c.quantity, 0)
    const ok = await confirm({
      title: isOnline ? 'Complete Sale & Generate Bill?' : 'Queue Offline Sale?',
      message: `Confirm billing ${itemCount} item(s) for ${formatINR(totals.totalAmount)}${balanceDue > 0 ? ` (Balance Due: ${formatINR(balanceDue)})` : ''}? Stock will be deducted.`,
      confirmLabel: isOnline ? 'Complete Bill' : 'Queue Offline',
      tone: 'primary',
    })
    if (!ok) return

    const payload = {
      customer_id: selectedCustomerId || null,
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      items: cart.map((c) => ({
        product_id: c.product.id,
        variant_id: c.variant?.id || null,
        imei_id: c.imeiId || null,
        quantity: c.quantity,
        unit_price: c.unitPrice,
        discount: c.discount,
        tax_rate: c.taxRate,
        imei_number: c.imeiNumber,
      })),
      discount: Number(invoiceDiscount || 0),
      tax_rate: Number(taxRate || 0),
      payment_method: isSplitPayment && splitPaymentsList[0] ? splitPaymentsList[0].method : paymentMethod,
      paid_amount: effectivePaid,
      split_payments: splitPaymentsList,
      notes: notes.trim(),
      idempotency_key: idempotencyKey,
      created_by_name: userName || undefined,
    }

    if (!isOnline) {
      enqueueOfflineBill({
        idempotency_key: idempotencyKey,
        created_at: new Date().toISOString(),
        customer_name: customerName.trim() || 'Walk-in',
        customer_phone: customerPhone.trim(),
        total_amount: totals.totalAmount,
        item_count: cart.reduce((s, i) => s + i.quantity, 0),
        payload,
      })
      refreshQueueState()
      resetCartState()
      showToast(
        'Offline: Bill queued locally (not saved to Supabase yet). It will sync automatically once online.',
        'warning'
      )
      return
    }

    setSubmitting(true)
    try {
      const result = await apiPost<{ sale?: { id: string; invoice_number: string } }>('/api/sales', payload)
      showToast(`Bill ${result.sale?.invoice_number || ''} saved & stock updated!`, 'success')
      resetCartState()
      triggerSyncRefresh()
      allowNavigation()
      if (result.sale?.id) {
        navigate(`/sales/invoice/${result.sale.id}`)
      } else {
        navigate('/sales/history')
      }
    } catch (err) {
      if (err instanceof OfflineError) {
        enqueueOfflineBill({
          idempotency_key: idempotencyKey,
          created_at: new Date().toISOString(),
          customer_name: customerName.trim() || 'Walk-in',
          customer_phone: customerPhone.trim(),
          total_amount: totals.totalAmount,
          item_count: cart.reduce((s, i) => s + i.quantity, 0),
          payload,
        })
        refreshQueueState()
        resetCartState()
        showToast(
          'Connection lost: Bill safely queued offline and will sync automatically without duplicates when reconnected.',
          'warning'
        )
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to complete sale', 'error')
        await loadData()
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-3.5 sm:space-y-5">
      <PageHeader
        title="New Bill / POS"
        subtitle="Fast retail checkout • Cart auto-saved across refreshes"
        breadcrumbs={[{ label: 'New Bill / POS' }]}
        actions={
          <PixelButton size="sm" variant="tonal" onClick={() => setScannerOpen(true)}>
            <ScanBarcode className="h-4 w-4" />
            Scan Barcode / IMEI
          </PixelButton>
        }
      />

      {queuedBills.length > 0 && (
        <PixelCard className="border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <CloudOff className="h-4 w-4" />
            <span>{queuedBills.length} bill(s) waiting in offline sync queue</span>
          </div>
        </PixelCard>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <PixelCard className="p-3 sm:p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <PixelInput
                  ref={searchInputRef}
                  placeholder="Search phone, accessory, IMEI, SKU, or scan barcode…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && query.trim()) {
                      e.preventDefault()
                      handleBarcodeDetected(query.trim())
                      setQuery('')
                    }
                  }}
                  leftIcon={<Search className="h-4 w-4" />}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="rounded-full p-1.5 text-[#1a73e8] hover:bg-blue-50 cursor-pointer"
                      aria-label="Scan barcode"
                    >
                      <ScanBarcode className="h-4 w-4" />
                    </button>
                  }
                />
              </div>
              <PixelButton
                type="button"
                size="sm"
                variant={showProductCards ? 'tonal' : 'secondary'}
                onClick={() => setShowProductCards((v) => !v)}
                className="shrink-0"
              >
                {showProductCards ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showProductCards ? 'Hide Cards' : 'Show Cards'}
              </PixelButton>
            </div>
            {!showProductCards && !debouncedQuery.trim() && (
              <p className="text-[11px] text-[var(--pixel-text-muted)]">
                Type or scan a barcode above to add items, or tap <strong>Show Cards</strong> to browse recent purchased stock.
              </p>
            )}
          </PixelCard>

          {(showProductCards || Boolean(debouncedQuery.trim())) && (
            loadingProducts ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <SkeletonBox key={i} className="h-20" />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <PixelCard className="p-5 text-center text-xs text-[var(--pixel-text-muted)]">
                No matching products found for &ldquo;{debouncedQuery.trim()}&rdquo;.
              </PixelCard>
            ) : (
              <PixelCard className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--pixel-border)] px-3 py-2 text-[11px] font-semibold text-[var(--pixel-text-muted)]">
                  <span>
                    {debouncedQuery.trim()
                      ? `Search Results (${filteredProducts.length})`
                      : 'Last Purchased Products (3 per page)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 p-2.5 sm:grid-cols-3">
                  {paginatedProducts.map((p) => {
                    const inCart = cart.filter((c) => c.product.id === p.id).reduce((s, c) => s + c.quantity, 0)
                    const hasActiveVars = (p.product_variants || []).some((v) => v.is_active)
                    const disabled = !allowNegativeStock && !hasActiveVars && (p.quantity <= 0 || inCart >= p.quantity)
                    return (
                      <PixelCard
                        key={p.id}
                        onClick={() => !disabled && addProductToCart(p)}
                        className={`flex items-center justify-between gap-2 p-3 ${disabled ? 'opacity-60' : ''}`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{p.name}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {p.brand} {p.model ? `• ${p.model}` : ''} {p.storage ? `• ${p.storage}` : ''}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <PixelBadge tone={p.quantity === 0 ? 'red' : p.quantity <= p.min_stock_level ? 'amber' : 'green'}>
                              Stock: {p.quantity}
                            </PixelBadge>
                            {p.warranty_months > 0 && <PixelBadge tone="blue">{p.warranty_months}m Wty</PixelBadge>}
                            {inCart > 0 && <PixelBadge tone="blue">In Cart: {inCart}</PixelBadge>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">{formatINR(p.selling_price)}</p>
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[11px] font-medium text-[#174ea6] dark:bg-blue-950 dark:text-blue-300">
                            <Plus className="h-3 w-3" /> Add
                          </span>
                        </div>
                      </PixelCard>
                    )
                  })}
                </div>
                <PaginationBar
                  page={productPage}
                  totalPages={productTotalPages}
                  totalItems={filteredProducts.length}
                  pageSize={productPageSize}
                  onPageChange={setProductPage}
                />
              </PixelCard>
            )
          )}
        </div>

        <div ref={cartSectionRef} className="lg:col-span-5">
          <form onSubmit={handleCompleteSale}>
            <PixelCard className="sticky top-20 space-y-3 p-3.5 sm:p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="h-4.5 w-4.5 text-[#1a73e8]" />
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                    Bill Cart ({cart.reduce((s, i) => s + i.quantity, 0)})
                  </h2>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={resetCartState}
                    className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500 dark:border-slate-700">
                  Tap a product or scan a barcode/IMEI to add items.
                </div>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {cart.map((item) => {
                    const itemImeis = availableImeis.filter((im) => im.product_id === item.product.id)
                    return (
                      <div
                        key={item.key}
                        className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs sm:text-sm font-medium text-slate-900 dark:text-white">
                              {item.product.name}{' '}
                              {item.variant && (
                                <span className="text-[11px] text-[#0b57d0]">
                                  ({item.variant.variant_name} • {item.variant.quality_level})
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Selling Rate:
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                aria-label={`Unit price for ${item.product.name}`}
                                value={item.unitPrice}
                                onChange={(e) => updateCartUnitPrice(item.key, Number(e.target.value))}
                                className="ml-1.5 inline-block h-7 w-22 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              />
                              {item.taxRate > 0 ? ` + ${item.taxRate}% tax` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.key, 0)}
                            className="rounded-full p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-900">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.key, item.quantity - 1)}
                              className="rounded-full p-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-5 text-center text-xs font-medium">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.key, item.quantity + 1)}
                              className="rounded-full p-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          {itemImeis.length > 0 ? (
                            <div className="w-36">
                              <SearchableSelect
                                value={item.imeiId || ''}
                                placeholder="Pick IMEI…"
                                searchPlaceholder="Search IMEI / Serial…"
                                options={[
                                  { value: '', label: 'No IMEI / Manual' },
                                  ...itemImeis.map((im) => ({
                                    value: im.id,
                                    label: im.imei_1,
                                    sublabel: im.serial_number || undefined,
                                  })),
                                ]}
                                onChange={(val) => {
                                  const picked = itemImeis.find((x) => x.id === val)
                                  setCart((prev) =>
                                    prev.map((c) =>
                                      c.key === item.key
                                        ? { ...c, imeiId: picked?.id || null, imeiNumber: picked?.imei_1 || '' }
                                        : c
                                    )
                                  )
                                }}
                              />
                            </div>
                          ) : (
                            <input
                              type="text"
                              placeholder="IMEI / Serial"
                              value={item.imeiNumber}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.key === item.key ? { ...c, imeiNumber: e.target.value } : c
                                  )
                                )
                              }
                              className="h-7 w-28 rounded-lg border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                            />
                          )}
                          <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                            {formatINR(item.unitPrice * item.quantity)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <SearchableSelect
                  label="Customer"
                  value={selectedCustomerId}
                  onChange={handleSelectCustomer}
                  placeholder="Walk-in / Quick Cash Sale"
                  searchPlaceholder="Search customer name or phone…"
                  onAddNew={() => setQuickCustOpen(true)}
                  addNewLabel="+ Add"
                  options={[
                    { value: '', label: 'Walk-in / Quick Cash Sale' },
                    ...customers.map((c) => ({
                      value: c.id,
                      label: c.name,
                      sublabel: c.phone || undefined,
                    })),
                  ]}
                />
                <div className="grid grid-cols-2 gap-2">
                  <PixelInput
                    placeholder="Customer Name"
                    value={customerName}
                    onChange={(e) => {
                      setSelectedCustomerId('')
                      setCustomerName(e.target.value)
                    }}
                    leftIcon={<User className="h-3.5 w-3.5" />}
                  />
                  <PixelInput
                    placeholder="Phone Number"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <PixelInput
                  label="Discount (₹)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={invoiceDiscount}
                  onChange={(e) => setInvoiceDiscount(e.target.value)}
                />
                <PixelInput
                  label="Tax %"
                  type="number"
                  min="0"
                  step="0.1"
                  value={taxRate}
                  onChange={(e) => {
                    const nextRate = e.target.value
                    setTaxRate(nextRate)
                    setCart((prev) =>
                      prev.map((item) =>
                        item.product.tax_rate > 0
                          ? item
                          : { ...item, taxRate: Math.max(Number(nextRate || 0), 0) }
                      )
                    )
                  }}
                />
                <div className="col-span-2 sm:col-span-1">
                  <PixelSelect
                    label="Method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </PixelSelect>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-100 p-2.5 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {isFeatureEnabled('customer_due') && (
                    <label className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isPartialPayment}
                        onChange={(e) => {
                          setIsPartialPayment(e.target.checked)
                          if (e.target.checked) {
                            setIsSplitPayment(false)
                            setPaidAmount(String(totals.totalAmount))
                          }
                        }}
                        className="h-3.5 w-3.5 accent-[#0b57d0]"
                      />
                      <span>Partial / Due</span>
                    </label>
                  )}
                  <label className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSplitPayment}
                      onChange={(e) => {
                        setIsSplitPayment(e.target.checked)
                        if (e.target.checked) {
                          setIsPartialPayment(false)
                          setSplitCash(String(totals.totalAmount))
                          setSplitUpi('0')
                          setSplitCard('0')
                        }
                      }}
                      className="h-3.5 w-3.5 accent-[#0b57d0]"
                    />
                    <span>Split Payment</span>
                  </label>
                </div>
                {isSplitPayment && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <PixelInput label="Cash (₹)" type="number" min="0" step="0.01" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} />
                    <PixelInput label="UPI (₹)" type="number" min="0" step="0.01" value={splitUpi} onChange={(e) => setSplitUpi(e.target.value)} />
                    <PixelInput label="Card (₹)" type="number" min="0" step="0.01" value={splitCard} onChange={(e) => setSplitCard(e.target.value)} />
                  </div>
                )}
                {isPartialPayment && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <PixelInput
                      label="Paid Now (₹)"
                      type="number"
                      min="0"
                      max={totals.totalAmount}
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                    />
                    <div className="flex flex-col justify-end pb-1.5 text-right">
                      <span className="text-[11px] text-slate-500">Balance Due</span>
                      <span className="text-sm font-semibold text-rose-600">{formatINR(balanceDue)}</span>
                    </div>
                  </div>
                )}
              </div>

              <PixelInput placeholder="Bill note / warranty remark…" value={notes} onChange={(e) => setNotes(e.target.value)} />

              <div className="space-y-1.5 rounded-xl bg-[var(--pixel-surface-tonal)] p-3 text-xs sm:text-sm">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Subtotal</span>
                  <span>{formatINR(totals.subtotal)}</span>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Discount</span>
                    <span>- {formatINR(totals.discount)}</span>
                  </div>
                )}
                {totals.taxAmount > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Tax</span>
                    <span>+ {formatINR(totals.taxAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200/70 pt-2 text-sm sm:text-base font-semibold text-slate-900 dark:border-slate-700 dark:text-white">
                  <span>Grand Total</span>
                  <span>{formatINR(totals.totalAmount)}</span>
                </div>
              </div>

              <PixelButton
                type="submit"
                size="md"
                className="w-full"
                loading={submitting}
                disabled={cart.length === 0}
              >
                <CheckCircle2 className="h-4 w-4" />
                {isOnline ? 'Complete Bill & Generate Invoice' : 'Queue Bill Offline (Sync Later)'}
              </PixelButton>
            </PixelCard>
          </form>
        </div>
      </div>

      {cart.length > 0 && !isCartInView && (
        <div className="no-print fixed inset-x-3 bottom-18 z-30 flex items-center justify-between gap-3 rounded-2xl border border-[#0b57d0]/30 bg-[#0b57d0] px-4 py-2.5 text-white shadow-xl lg:hidden">
          <div className="min-w-0">
            <p className="text-[11px] opacity-90">
              {cart.reduce((s, i) => s + i.quantity, 0)} item(s) in bill
            </p>
            <p className="text-sm font-bold">{formatINR(totals.totalAmount)}</p>
          </div>
          <button
            type="button"
            onClick={() => cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="rounded-xl bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0b57d0] shadow-xs cursor-pointer"
          >
            View Cart &amp; Checkout
          </button>
        </div>
      )}

      {scannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={scannerOpen}
            onClose={handleCloseScanner}
            onDetected={handleBarcodeDetected}
            title="Scan Barcode or IMEI for Bill"
          />
        </Suspense>
      )}

      <PixelModal
        open={Boolean(variantPickProduct)}
        onClose={() => setVariantPickProduct(null)}
        title={`Select Variant: ${variantPickProduct?.name || ''}`}
        subtitle="Choose exact quality/variant being sold"
      >
        <div className="space-y-2.5">
          {(variantPickProduct?.product_variants || [])
            .filter((v) => v.is_active)
            .map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  if (variantPickProduct) addVariantOrBaseToCart(variantPickProduct, v, null)
                  setVariantPickProduct(null)
                }}
                className="flex w-full items-center justify-between rounded-2xl border border-[var(--pixel-border)] p-3.5 text-left hover:bg-[var(--pixel-surface-container)] cursor-pointer"
              >
                <div>
                  <p className="text-sm font-extrabold">{v.variant_name}</p>
                  <p className="text-xs text-[var(--pixel-text-muted)] capitalize">
                    Quality: {v.quality_level} • SKU: {v.sku}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-extrabold">{formatINR(v.selling_price)}</p>
                  <PixelBadge tone={v.quantity > 0 ? 'green' : 'red'}>{v.quantity} left</PixelBadge>
                </div>
              </button>
            ))}
        </div>
      </PixelModal>

      <PixelModal open={quickCustOpen} onClose={() => setQuickCustOpen(false)} title="Quick Add Customer">
        <form onSubmit={handleQuickAddCustomer} className="space-y-4">
          <PixelInput label="Customer Name *" value={quickCustName} onChange={(e) => setQuickCustName(e.target.value)} required />
          <PixelInput label="Phone Number" value={quickCustPhone} onChange={(e) => setQuickCustPhone(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setQuickCustOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={savingCust}>Save &amp; Select</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
