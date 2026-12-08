import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArchiveRestore, Edit3, MapPin, Package, Plus, RefreshCw, ShoppingCart, Smartphone, Trash2, Warehouse } from 'lucide-react'
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatINR, formatISTDateTime } from '../lib/format'
import type {
  LocationStockRow,
  Product,
  ProductCategory,
  ProductImei,
  ProductVariant,
} from '../types/database'
import { PageHeader, PixelBadge, PixelButton, PixelCard, PixelInput, PixelModal } from '../components/ui/PixelComponents'

interface SaleHistRow {
  id: string
  sale_id: string
  quantity: number
  unit_price: number
  line_total: number
  created_at: string
  sales?: { invoice_number: string; customer_name: string; sale_date: string; status: string }
}

interface PurchaseHistRow {
  id: string
  quantity: number
  unit_cost: number
  line_total: number
  created_at: string
  purchases?: { invoice_number: string; supplier_name: string; purchase_date: string }
}

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { health, loading: shopLoading, isOnline, isFeatureEnabled, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [product, setProduct] = useState<Product | null>(null)
  const [variants, setVariants] = useState<ProductVariant[]>([])
  const [imeis, setImeis] = useState<ProductImei[]>([])
  const [locationStock, setLocationStock] = useState<LocationStockRow[]>([])
  const [categoryName, setCategoryName] = useState('Uncategorized')
  const [salesHistory, setSalesHistory] = useState<SaleHistRow[]>([])
  const [purchaseHistory, setPurchaseHistory] = useState<PurchaseHistRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const [imeiModalOpen, setImeiModalOpen] = useState(false)
  const [newImei1, setNewImei1] = useState('')
  const [newImei2, setNewImei2] = useState('')
  const [newSerial, setNewSerial] = useState('')
  const [savingImei, setSavingImei] = useState(false)

  const loadDetail = useCallback(async () => {
    if (!id || (shopLoading && isOnline)) return
    setLoadError(null)

    const findCachedProduct = () => {
      const activeList = readCache<{ products?: Product[] }>('products')?.products || []
      const allList = readCache<{ products?: Product[] }>('products_all')?.products || []
      return [...activeList, ...allList].find((item) => item.id === id) || null
    }

    const resolveCachedCat = (catId: string | null) => {
      if (!catId) return 'Uncategorized'
      const cats = readCache<{ categories?: ProductCategory[] }>('categories')?.categories || []
      return cats.find((c) => c.id === catId)?.name || 'Uncategorized'
    }

    if (!health.ok || !isOnline) {
      const cached = findCachedProduct()
      setProduct(cached)
      setVariants(cached?.product_variants || [])
      setCategoryName(resolveCachedCat(cached?.category_id || null))
      if (!cached && isOnline && !health.ok) {
        setLoadError(health.message || 'Server connection is unavailable.')
      }
      setLoading(false)
      return
    }

    try {
      const [detailRes, catRes] = await Promise.all([
        apiGet<{
          product: Product
          variants?: ProductVariant[]
          imeis?: ProductImei[]
          locationStock?: LocationStockRow[]
          salesHistory: SaleHistRow[]
          purchaseHistory: PurchaseHistRow[]
        }>(`/api/products/${id}`),
        apiGet<{ categories: ProductCategory[] }>('/api/categories').catch(() => ({
          categories: readCache<{ categories?: ProductCategory[] }>('categories')?.categories || [],
        })),
      ])
      setProduct(detailRes.product)
      setVariants(detailRes.variants || [])
      setImeis(detailRes.imeis || [])
      setLocationStock(detailRes.locationStock || [])
      setSalesHistory(detailRes.salesHistory || [])
      setPurchaseHistory(detailRes.purchaseHistory || [])
      const cat = (catRes.categories || []).find((c) => c.id === detailRes.product.category_id)
      setCategoryName(cat ? cat.name : 'Uncategorized')
    } catch (err) {
      const cached = findCachedProduct()
      if (cached) {
        setProduct(cached)
        setVariants(cached.product_variants || [])
        setCategoryName(resolveCachedCat(cached.category_id))
      } else {
        setProduct(null)
        const msg = err instanceof Error ? err.message : 'Unable to load product details'
        if (!msg.toLowerCase().includes('not found')) {
          setLoadError(msg)
        }
      }
    } finally {
      setLoading(false)
    }
  }, [health.ok, health.message, id, isOnline, shopLoading])

  const handleConfirmDelete = async () => {
    if (!product) return
    setDeleting(true)
    try {
      const res = await apiDelete<{ archived?: boolean; deleted?: boolean }>(`/api/products/${product.id}`)
      if (res.archived) {
        showToast(`"${product.name}" has linked transactions and was archived.`, 'info')
        setDeleteOpen(false)
        await loadDetail()
      } else {
        showToast(`"${product.name}" permanently deleted.`, 'success')
        triggerSyncRefresh()
        navigate('/products')
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const handleToggleArchive = async () => {
    if (!product) return
    const ok = await confirm({
      title: product.is_active ? 'Archive Product?' : 'Restore Product?',
      message: product.is_active
        ? `Archive "${product.name}"? It will be hidden from active POS sales.`
        : `Restore "${product.name}" to the active catalog?`,
      confirmLabel: product.is_active ? 'Archive' : 'Restore',
      tone: 'warning',
    })
    if (!ok) return
    try {
      await apiPatch(`/api/products/${product.id}`, { is_active: !product.is_active })
      showToast(product.is_active ? 'Product archived cleanly.' : 'Product restored to active catalog.', 'success')
      triggerSyncRefresh()
      await loadDetail()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Status update failed', 'error')
    }
  }

  const handleAddImei = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!product || !newImei1.trim()) return
    const ok = await confirm({
      title: 'Register IMEI / Serial?',
      message: `Register IMEI "${newImei1.trim()}" under "${product.name}"?`,
      confirmLabel: 'Register IMEI',
      tone: 'primary',
    })
    if (!ok) return
    setSavingImei(true)
    try {
      await apiPost('/api/imeis', {
        product_id: product.id,
        imei_1: newImei1.trim(),
        imei_2: newImei2.trim(),
        serial_number: newSerial.trim(),
        purchase_price: product.purchase_price,
        selling_price: product.selling_price,
        warranty_months: product.warranty_months,
        location_id: product.default_location_id || null,
      })
      showToast('IMEI / Serial registered!', 'success')
      setNewImei1('')
      setNewImei2('')
      setNewSerial('')
      setImeiModalOpen(false)
      await loadDetail()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'IMEI registration failed', 'error')
    } finally {
      setSavingImei(false)
    }
  }

  useEffect(() => {
    loadDetail()
  }, [loadDetail, syncTick])

  if (loading) {
    return <PixelCard className="p-8 text-center text-sm text-slate-500">Loading product…</PixelCard>
  }

  if (!product) {
    return (
      <div className="space-y-4">
        <PageHeader title={loadError ? 'Unable to Load Product' : 'Product Not Found'} backTo="/products" />
        <PixelCard className="p-8 text-center text-sm text-slate-500 space-y-3">
          <p>
            {loadError || 'This product does not exist or has been removed.'}
          </p>
          <div className="flex justify-center gap-2">
            {loadError && (
              <PixelButton variant="tonal" onClick={loadDetail}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </PixelButton>
            )}
            <PixelButton variant="secondary" onClick={() => navigate('/products')}>
              Back to Products
            </PixelButton>
          </div>
        </PixelCard>
      </div>
    )
  }

  const unitProfit = product.selling_price - product.purchase_price

  return (
    <div className="space-y-5">
      <PageHeader
        title={product.name}
        subtitle={`${product.brand || product.product_type} ${product.model ? `• ${product.model}` : ''} • ${categoryName}`}
        backTo="/products"
        breadcrumbs={[{ label: 'Products', to: '/products' }, { label: product.name }]}
        actions={
          <div className="flex flex-wrap gap-2">
            {product.quantity > 0 && (
              <PixelButton onClick={() => navigate(`/pos?addProduct=${product.id}`)}>
                <ShoppingCart className="h-4 w-4" />
                Bill in POS
              </PixelButton>
            )}
            <PixelButton variant="tonal" onClick={() => navigate(`/stock/adjustment?product=${product.id}`)}>
              <Warehouse className="h-4 w-4" />
              Adjust Stock
            </PixelButton>
            <PixelButton variant="secondary" onClick={() => navigate(`/products/${product.id}/edit`)}>
              <Edit3 className="h-4 w-4" />
              Edit
            </PixelButton>
            <PixelButton variant="secondary" onClick={handleToggleArchive}>
              <ArchiveRestore className="h-4 w-4" />
              {product.is_active ? 'Archive' : 'Restore'}
            </PixelButton>
            <PixelButton variant="danger" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4" />
              Delete
            </PixelButton>
          </div>
        }
      />

      <PixelModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={`Delete ${product.name}?`}
        subtitle="If this product appears in past invoices or purchases, it will be safely archived instead."
      >
        <div className="flex justify-end gap-2 pt-2">
          <PixelButton variant="secondary" onClick={() => setDeleteOpen(false)}>
            Cancel
          </PixelButton>
          <PixelButton variant="danger" loading={deleting} onClick={handleConfirmDelete}>
            Confirm Delete
          </PixelButton>
        </div>
      </PixelModal>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <PixelCard className="space-y-4 p-5 lg:col-span-2">
          <div className="flex items-start gap-4">
            {product.image_url ? (
              <img
                src={product.image_url}
                alt={product.name}
                className="h-24 w-24 rounded-2xl border border-slate-200 object-cover"
              />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[#e8f0fe] text-[#1a73e8] dark:bg-blue-950 dark:text-blue-300">
                <Package className="h-8 w-8" />
              </div>
            )}
            <div className="space-y-1.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <PixelBadge tone={product.quantity === 0 ? 'red' : product.quantity <= product.min_stock_level ? 'amber' : 'green'}>
                  {product.quantity === 0 ? 'Out of Stock' : `${product.quantity} in stock`}
                </PixelBadge>
                <PixelBadge tone="blue" className="capitalize">
                  {product.product_type.replace('_', ' ')}
                </PixelBadge>
                {product.warranty_months > 0 && (
                  <PixelBadge tone="green">{product.warranty_months} Months Warranty</PixelBadge>
                )}
              </div>
              <p className="text-slate-600 dark:text-slate-300">
                SKU: <strong>{product.sku}</strong>
                {product.barcode && <> • Barcode: <strong>{product.barcode}</strong></>}
              </p>
              {(product.imei_number || product.serial_number) && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {product.imei_number && <>IMEI: <strong>{product.imei_number}</strong> </>}
                  {product.serial_number && <>• S/N: <strong>{product.serial_number}</strong></>}
                </p>
              )}
              {(product.ram || product.storage || product.color) && (
                <p className="text-xs text-slate-500">
                  Specs: {[product.ram && `RAM ${product.ram}`, product.storage && `Storage ${product.storage}`, product.color && `Colour ${product.color}`].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
          </div>

          {(product.description || product.warranty_notes) && (
            <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700 dark:bg-slate-800/50 dark:text-slate-200 space-y-1">
              {product.warranty_notes && <p><strong>Warranty:</strong> {product.warranty_notes}</p>}
              {product.description && <p>{product.description}</p>}
            </div>
          )}
        </PixelCard>

        <PixelCard className="space-y-3 p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Pricing, Tax & Margin
          </h3>
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-600 dark:text-slate-300">Selling Price</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">
              {formatINR(product.selling_price)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <span className="text-sm text-slate-600 dark:text-slate-300">Purchase Price</span>
            <span className="text-sm font-semibold">{formatINR(product.purchase_price)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <span className="text-sm text-slate-600 dark:text-slate-300">Profit Per Unit</span>
            <span className={`text-sm font-bold ${unitProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {formatINR(unitProfit)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <span className="text-sm text-slate-600 dark:text-slate-300">Default Tax Rate</span>
            <span className="text-sm font-semibold">{product.tax_rate}%</span>
          </div>
        </PixelCard>
      </div>

      {(variants.length > 0 || isFeatureEnabled('imei_tracking') || locationStock.length > 0) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {variants.length > 0 && (
            <PixelCard className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[var(--pixel-text)]">
                  Variants &amp; Quality Tiers ({variants.length})
                </h3>
                <PixelBadge tone="blue">
                  Combined Stock: {variants.reduce((s, v) => s + Number(v.quantity || 0), 0)}
                </PixelBadge>
              </div>
              <div className="divide-y divide-[var(--pixel-border)] text-xs">
                {variants.map((v) => (
                  <div key={v.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-bold text-sm">{v.variant_name}</p>
                      <p className="text-[var(--pixel-text-muted)] capitalize">
                        Quality: {v.quality_level} • SKU: {v.sku}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">{formatINR(v.selling_price)}</p>
                      <PixelBadge tone={v.quantity === 0 ? 'red' : v.quantity <= v.min_stock_level ? 'amber' : 'green'}>
                        {v.quantity} left
                      </PixelBadge>
                    </div>
                  </div>
                ))}
              </div>
            </PixelCard>
          )}

          {isFeatureEnabled('imei_tracking') && (
            <PixelCard className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-base font-extrabold text-[var(--pixel-text)]">
                  <Smartphone className="h-4 w-4 text-[#0b57d0]" />
                  IMEI / Serial Units ({imeis.length})
                </h3>
                <PixelButton size="sm" variant="tonal" onClick={() => setImeiModalOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Add IMEI
                </PixelButton>
              </div>
              {imeis.length === 0 ? (
                <p className="py-4 text-xs text-[var(--pixel-text-muted)]">No individual IMEI records added yet.</p>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-[var(--pixel-border)] text-xs">
                  {imeis.map((im) => (
                    <div key={im.id} className="flex items-center justify-between py-2">
                      <div>
                        <p className="font-bold">IMEI 1: {im.imei_1}</p>
                        {(im.imei_2 || im.serial_number) && (
                          <p className="text-[var(--pixel-text-muted)]">
                            {im.imei_2 ? `IMEI 2: ${im.imei_2}` : ''} {im.serial_number ? `S/N: ${im.serial_number}` : ''}
                          </p>
                        )}
                      </div>
                      <PixelBadge tone={im.status === 'available' ? 'green' : im.status === 'sold' ? 'blue' : 'red'}>
                        {im.status}
                      </PixelBadge>
                    </div>
                  ))}
                </div>
              )}
            </PixelCard>
          )}

          {locationStock.length > 0 && (
            <PixelCard className="p-5 space-y-3">
              <h3 className="flex items-center gap-2 text-base font-extrabold text-[var(--pixel-text)]">
                <MapPin className="h-4 w-4 text-[#0b57d0]" />
                Stock by Shop Location
              </h3>
              <div className="divide-y divide-[var(--pixel-border)] text-xs">
                {locationStock.map((ls) => (
                  <div key={ls.id} className="flex items-center justify-between py-2">
                    <span className="font-bold">{ls.stock_locations?.name || 'Location'}</span>
                    <PixelBadge tone={ls.quantity > 0 ? 'green' : 'neutral'}>{ls.quantity} units</PixelBadge>
                  </div>
                ))}
              </div>
            </PixelCard>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PixelCard className="p-5">
          <h3 className="mb-3 text-base font-bold text-slate-900 dark:text-white">
            Product Sales History
          </h3>
          {salesHistory.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No sales recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {salesHistory.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => navigate(`/sales/invoice/${row.sale_id}`)}
                  className="flex w-full items-center justify-between py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-2 cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {row.sales?.invoice_number || 'Sale'} • Qty {row.quantity}
                    </p>
                    <p className="text-xs text-slate-500">
                      {row.sales?.customer_name || 'Walk-in'} • {formatISTDateTime(row.sales?.sale_date || row.created_at)}
                    </p>
                  </div>
                  <span className="font-bold">{formatINR(row.line_total)}</span>
                </button>
              ))}
            </div>
          )}
        </PixelCard>

        <PixelCard className="p-5">
          <h3 className="mb-3 text-base font-bold text-slate-900 dark:text-white">
            Product Purchase History
          </h3>
          {purchaseHistory.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No purchase entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {purchaseHistory.map((row) => (
                <div key={row.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {row.purchases?.invoice_number || 'Purchase'} • +{row.quantity} units
                    </p>
                    <p className="text-xs text-slate-500">
                      {row.purchases?.supplier_name || 'Supplier'} •{' '}
                      {formatISTDateTime(row.purchases?.purchase_date || row.created_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{formatINR(row.unit_cost)}/unit</p>
                    <p className="text-xs text-slate-500">Total {formatINR(row.line_total)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PixelCard>
      </div>

      <PixelModal open={imeiModalOpen} onClose={() => setImeiModalOpen(false)} title="Register IMEI / Serial Unit">
        <form onSubmit={handleAddImei} className="space-y-4">
          <PixelInput label="IMEI 1 *" placeholder="15-digit IMEI 1" value={newImei1} onChange={(e) => setNewImei1(e.target.value)} required />
          <PixelInput label="IMEI 2 (Optional)" placeholder="Dual-SIM IMEI 2" value={newImei2} onChange={(e) => setNewImei2(e.target.value)} />
          <PixelInput label="Serial Number (Optional)" placeholder="Manufacturer S/N" value={newSerial} onChange={(e) => setNewSerial(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setImeiModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={savingImei}>Register IMEI</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
