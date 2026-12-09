import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Package,
  ScanBarcode,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useShop } from '../context/ShopContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR } from '../lib/format'
import type { Product } from '../types/database'
const BarcodeScannerModal = lazy(() =>
  import('../components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
)
import {
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  TableSkeleton,
} from '../components/ui/PixelComponents'

export function ProductSearchPage() {
  const { health, isOnline, isFieldEnabled, syncTick } = useShop()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const inputRef = useRef<HTMLInputElement>(null)

  const [query, setQuery] = useState(() => searchParams.get('q') || '')
  const debouncedQuery = useDebouncedValue(query, 120)
  const [showCost, setShowCost] = useState(() =>
    typeof isFieldEnabled === 'function' ? isFieldEnabled('show_cost_in_search') : true
  )
  const [page, setPage] = useState(1)
  const pageSize = 8

  useEffect(() => {
    const qParam = searchParams.get('q')
    if (qParam !== null) {
      setQuery(qParam)
    }
  }, [searchParams])
  const cachedProducts = readCache<{ products: Product[] }>('products')
  const [products, setProducts] = useState<Product[]>(cachedProducts?.products || [])
  const [loading, setLoading] = useState(!cachedProducts)
  const [scannerOpen, setScannerOpen] = useState(false)

  const loadProducts = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const { data } = await apiGetWithCache<{ products: Product[] }>('products', '/api/products')
      setProducts(data.products || [])
    } catch {
      // ignore if offline without cache
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline])

  useEffect(() => {
    loadProducts()
  }, [loadProducts, syncTick])

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 60)
    return () => clearTimeout(t)
  }, [])

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase()
    if (!q) return products
    return products.filter((p) => {
      const topMatch = [
        p.name,
        p.brand,
        p.model,
        p.sku,
        p.barcode,
        p.imei_number,
        p.serial_number,
        p.ram,
        p.storage,
        p.color,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
      if (topMatch) return true
      return (p.product_variants || []).some((v) =>
        [v.variant_name, v.sku, v.barcode].filter(Boolean).some((s) => String(s).toLowerCase().includes(q))
      )
    })
  }, [products, debouncedQuery])

  useEffect(() => {
    setPage(1)
  }, [debouncedQuery])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Product Search"
        subtitle="Instant lookup by name, brand, model, SKU, barcode, IMEI, or serial number"
        breadcrumbs={[{ label: 'Product Search' }]}
        actions={
          <PixelButton variant="tonal" onClick={() => setScannerOpen(true)}>
            <ScanBarcode className="h-4 w-4" />
            Scan Barcode
          </PixelButton>
        }
      />

      <PixelCard className="p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1a73e8]" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search iPhone 15, Samsung A55, IMEI, Serial, SKU or scan barcode…"
              className="h-10.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-9 text-sm font-normal text-slate-900 placeholder:text-slate-400 focus:border-[#1a73e8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1a73e8]/20 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white dark:focus:bg-slate-900"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus()
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#174ea6] hover:bg-[#d2e3fc] dark:bg-blue-950 dark:text-blue-300 cursor-pointer"
            title="Scan Barcode"
            aria-label="Scan barcode with camera"
          >
            <ScanBarcode className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
          <span>
            {loading
              ? 'Loading products…'
              : `Showing ${filtered.length} of ${products.length} active products`}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowCost((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--pixel-surface-container)] px-2.5 py-1 text-[11px] font-medium text-[var(--pixel-text)] cursor-pointer"
            >
              {showCost ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showCost ? 'Hide Cost' : 'Show Cost'}
            </button>
            <span className="hidden sm:inline">Tap any product or cost for management details</span>
          </div>
        </div>
      </PixelCard>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="h-7 w-7" />}
          title={query ? 'No matching products found' : 'No products in inventory yet'}
          description={
            query
              ? `No products matched "${query}". Try a different brand, model, IMEI, SKU, or barcode.`
              : 'Add your first smartphone, accessory, or spare part to start.'
          }
          action={<PixelButton onClick={() => navigate('/products/new')}>Add New Product</PixelButton>}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {paginated.map((p) => {
            const isOut = p.quantity === 0
            const isLow = p.quantity > 0 && p.quantity <= p.min_stock_level
            const specs = [p.ram, p.storage, p.color].filter(Boolean).join(' • ')
            return (
              <PixelCard
                key={p.id}
                onClick={() => navigate(`/products/${p.id}`)}
                className="flex flex-col justify-between p-4 sm:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#1a73e8] dark:text-[#8ab4f8]">
                        {p.brand || p.product_type}
                      </span>
                      {p.model && <span className="text-xs text-slate-400">• {p.model}</span>}
                    </div>
                    <h3 className="mt-1 truncate text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                      {p.name}
                    </h3>
                    {specs && <p className="text-xs text-slate-500">{specs}</p>}
                    <p className="mt-0.5 text-xs text-slate-500">
                      SKU: {p.sku}
                      {p.barcode ? ` • Barcode: ${p.barcode}` : ''}
                      {p.imei_number ? ` • IMEI: ${p.imei_number}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-semibold text-slate-900 dark:text-white">
                      {formatINR(p.selling_price)}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate(`/products/${p.id}/edit`)
                      }}
                      title="Open product pricing & management details"
                      className="mt-0.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-medium text-[#0b57d0] hover:bg-[#d3e3fd]/60 dark:text-[#a8c7fa] dark:hover:bg-[#0842a0]/40 cursor-pointer"
                    >
                      Cost: {showCost ? formatINR(p.purchase_price) : '₹ ••••'}
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <PixelBadge tone={isOut ? 'red' : isLow ? 'amber' : 'green'}>
                      {isOut ? (
                        <>
                          <AlertTriangle className="h-3 w-3" />
                          Out of Stock
                        </>
                      ) : isLow ? (
                        <>
                          <AlertTriangle className="h-3 w-3" />
                          Low Stock: {p.quantity}
                        </>
                      ) : (
                        `In Stock: ${p.quantity}`
                      )}
                    </PixelBadge>
                    {p.warranty_months > 0 && (
                      <PixelBadge tone="blue">{p.warranty_months}m Warranty</PixelBadge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {p.quantity > 0 && (
                      <PixelButton
                        type="button"
                        size="sm"
                        variant="tonal"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate(`/pos?addProduct=${p.id}`)
                        }}
                      >
                        <ShoppingCart className="h-3.5 w-3.5" />
                        Bill
                      </PixelButton>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1a73e8]">
                      Details
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </PixelCard>
            )
          })}
          </div>
          <PixelCard className="overflow-hidden">
            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </PixelCard>
        </div>
      )}

      {scannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onDetected={(code) => setQuery(code)}
            title="Scan Barcode / IMEI to Search"
          />
        </Suspense>
      )}
    </div>
  )
}
