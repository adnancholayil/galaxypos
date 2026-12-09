import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, Edit3, Eye, FileSpreadsheet, Package, PackagePlus, Search, Trash2 } from 'lucide-react'
import { apiDelete, apiGetWithCache, apiPatch } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR } from '../lib/format'
import type { Product, ProductCategory } from '../types/database'
import {
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  TableSkeleton,
} from '../components/ui/PixelComponents'

type SortKey = 'name_asc' | 'price_asc' | 'price_desc' | 'stock_asc' | 'newest'

export function ProductsListPage() {
  const { health, isFeatureEnabled, isOnline, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [includeArchived, setIncludeArchived] = useState(false)
  const cachedProducts = readCache<{ products: Product[] }>('products')
  const cachedCategories = readCache<{ categories: ProductCategory[] }>('categories')
  const [products, setProducts] = useState<Product[]>(cachedProducts?.products || [])
  const [categories, setCategories] = useState<ProductCategory[]>(cachedCategories?.categories || [])
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 160)
  const [typeFilter, setTypeFilter] = useState('all')
  const [brandFilter, setBrandFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [sortBy, setSortBy] = useState<SortKey>('name_asc')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedProducts)
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null)
  const [deleting, setDeleting] = useState(false)

  const loadData = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const [pRes, cRes] = await Promise.all([
        apiGetWithCache<{ products: Product[] }>(
          includeArchived ? 'products_all' : 'products',
          `/api/products${includeArchived ? '?includeInactive=true' : ''}`
        ),
        apiGetWithCache<{ categories: ProductCategory[] }>('categories', '/api/categories'),
      ])
      setProducts(pRes.data.products || [])
      setCategories(cRes.data.categories || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load products', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline, includeArchived, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const brands = useMemo(() => {
    const set = new Set(products.map((p) => p.brand).filter(Boolean))
    return Array.from(set).sort()
  }, [products])

  const categoryMap = useMemo(() => {
    return Object.fromEntries(categories.map((c) => [c.id, c.name]))
  }, [categories])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    const list = products.filter((p) => {
      if (typeFilter !== 'all' && p.product_type !== typeFilter) return false
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false
      if (categoryFilter !== 'all' && p.category_id !== categoryFilter) return false
      if (!q) return true
      return [p.name, p.brand, p.model, p.sku, p.barcode, p.imei_number, p.serial_number]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.selling_price - b.selling_price
      if (sortBy === 'price_desc') return b.selling_price - a.selling_price
      if (sortBy === 'stock_asc') return a.quantity - b.quantity
      if (sortBy === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      return a.name.localeCompare(b.name)
    })
  }, [products, debouncedSearch, typeFilter, brandFilter, categoryFilter, sortBy])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, typeFilter, brandFilter, categoryFilter, sortBy])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await apiDelete<{ archived?: boolean; deleted?: boolean }>(
        `/api/products/${deleteTarget.id}`
      )
      if (res.archived) {
        showToast(`"${deleteTarget.name}" has linked transactions and was archived.`, 'info')
      } else {
        showToast(`"${deleteTarget.name}" deleted.`, 'success')
      }
      setDeleteTarget(null)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove product', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const handleArchiveToggle = async (p: Product) => {
    const ok = await confirm({
      title: p.is_active ? 'Archive Product?' : 'Restore Product?',
      message: p.is_active
        ? `Archive "${p.name}"? It will be hidden from active POS billing until restored.`
        : `Restore "${p.name}" back to the active POS catalog?`,
      confirmLabel: p.is_active ? 'Archive' : 'Restore',
      tone: 'warning',
    })
    if (!ok) return
    try {
      await apiPatch(`/api/products/${p.id}`, { is_active: !p.is_active })
      showToast(p.is_active ? `"${p.name}" archived.` : `"${p.name}" restored.`, 'success')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update status', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Product Management"
        subtitle="Manage smartphones, IMEI numbers, variants, accessories, and spare parts"
        breadcrumbs={[{ label: 'Products' }]}
        actions={
          <div className="flex flex-wrap gap-1.5">
            {isFeatureEnabled('excel_import_export') && (
              <PixelButton size="sm" variant="tonal" onClick={() => navigate('/products/import')}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel Import / Export
              </PixelButton>
            )}
            <PixelButton size="sm" onClick={() => navigate('/products/new')}>
              <PackagePlus className="h-3.5 w-3.5" />
              Add Product
            </PixelButton>
          </div>
        }
      />

      <PixelCard className="p-3 sm:p-4 space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          <div className="col-span-2 lg:col-span-1">
            <PixelInput
              placeholder="Search name, model, IMEI, SKU…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
          </div>
          <PixelSelect value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All Types</option>
            <option value="smartphone">Smartphones</option>
            <option value="feature_phone">Feature Phones</option>
            <option value="accessory">Accessories</option>
            <option value="spare_part">Spare Parts</option>
            <option value="other">Other</option>
          </PixelSelect>
          <PixelSelect value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
            <option value="all">All Brands</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </PixelSelect>
          <PixelSelect value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </PixelSelect>
          <PixelSelect value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)}>
            <option value="name_asc">Sort: Name (A–Z)</option>
            <option value="newest">Sort: Newest First</option>
            <option value="price_asc">Sort: Price Low → High</option>
            <option value="price_desc">Sort: Price High → Low</option>
            <option value="stock_asc">Sort: Lowest Stock First</option>
          </PixelSelect>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 font-semibold text-[var(--pixel-text-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="rounded"
            />
            Show Archived / Inactive Products
          </label>
          <span className="text-[var(--pixel-text-muted)]">{filtered.length} products matched</span>
        </div>
      </PixelCard>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="h-7 w-7" />}
          title="No products found"
          description="Try clearing your filters or add a new mobile phone, accessory, or spare part."
          action={
            <PixelButton onClick={() => navigate('/products/new')}>
              <PackagePlus className="h-4 w-4" />
              Add Product
            </PixelButton>
          }
        />
      ) : (
        <PixelCard className="overflow-hidden">
          {/* Mobile Cards */}
          <div className="divide-y divide-[var(--pixel-border)] sm:hidden">
            {paginated.map((p) => {
              const low = p.quantity <= p.min_stock_level
              const specs = [p.ram, p.storage, p.color].filter(Boolean).join(' / ')
              return (
                <div
                  key={p.id}
                  onClick={() => navigate(`/products/${p.id}`)}
                  className="space-y-2 p-3.5 cursor-pointer hover:bg-[var(--pixel-surface-container)]/50 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-left text-sm font-semibold text-[var(--pixel-text)]">
                        {p.name}
                      </p>
                      <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                        {p.brand} {p.model ? `• ${p.model}` : ''} {specs ? `(${specs})` : ''}
                      </p>
                    </div>
                    <PixelBadge tone={p.quantity === 0 ? 'red' : low ? 'amber' : 'green'}>
                      Qty: {p.quantity}
                    </PixelBadge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="font-semibold text-[var(--pixel-text)]">{formatINR(p.selling_price)}</span>
                      <span className="ml-2 text-[11px] text-[var(--pixel-text-muted)]">Cost: {formatINR(p.purchase_price)}</span>
                      <span className="ml-2 text-[11px] text-[var(--pixel-text-muted)]">• {p.sku}</span>
                    </div>
                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => navigate(`/products/${p.id}`)}
                        className="rounded-full p-2 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                        title="View details"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/products/${p.id}/edit`)}
                        className="rounded-full p-2 text-[#0b57d0] dark:text-[#a8c7fa] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                        title="Edit product"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchiveToggle(p)}
                        className="rounded-full p-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                        title={p.is_active ? 'Archive product' : 'Restore product'}
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        className="rounded-full p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete product"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Product & Specs</th>
                  <th className="px-4 py-3.5">Category / Type</th>
                  <th className="px-4 py-3.5">SKU / IMEI / Barcode</th>
                  <th className="px-4 py-3.5 text-right">Purchase</th>
                  <th className="px-4 py-3.5 text-right">Selling</th>
                  <th className="px-4 py-3.5 text-right">Stock</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginated.map((p) => {
                  const low = p.quantity <= p.min_stock_level
                  const specs = [p.ram, p.storage, p.color].filter(Boolean).join(' / ')
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => navigate(`/products/${p.id}`)}
                          className="text-left font-semibold text-slate-900 hover:text-[#1a73e8] dark:text-white cursor-pointer"
                        >
                          {p.name}
                        </button>
                        <p className="text-xs text-slate-500">
                          {p.brand} {p.model ? `• ${p.model}` : ''} {specs ? `(${specs})` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        <div>{p.category_id ? categoryMap[p.category_id] || '—' : '—'}</div>
                        <span className="capitalize text-[11px] text-slate-400">
                          {p.product_type?.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500">
                        <div>SKU: {p.sku}</div>
                        {p.imei_number && <div className="text-[11px]">IMEI: {p.imei_number}</div>}
                        {p.barcode && <div className="text-[11px]">BC: {p.barcode}</div>}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-slate-600 dark:text-slate-300">
                        {formatINR(p.purchase_price)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-slate-900 dark:text-white">
                        {formatINR(p.selling_price)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <PixelBadge tone={p.quantity === 0 ? 'red' : low ? 'amber' : 'green'}>
                          {p.quantity}
                        </PixelBadge>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => navigate(`/products/${p.id}`)}
                            className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="View details"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/products/${p.id}/edit`)}
                            className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                            title="Edit product"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveToggle(p)}
                            className="rounded-full p-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                            title={p.is_active ? 'Archive product' : 'Restore product'}
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="rounded-full p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Delete product"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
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

      <PixelModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Product"
        subtitle="Please confirm this destructive action."
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Are you sure you want to delete <strong>{deleteTarget?.name}</strong> (SKU: {deleteTarget?.sku})?
          If it is linked to historical sales or purchases, it will be archived safely instead of breaking financial records.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PixelButton variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </PixelButton>
          <PixelButton variant="danger" loading={deleting} onClick={handleConfirmDelete}>
            Confirm Delete
          </PixelButton>
        </div>
      </PixelModal>
    </div>
  )
}
