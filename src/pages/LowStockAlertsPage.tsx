import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Search, ShoppingBag, SlidersHorizontal } from 'lucide-react'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatINR } from '../lib/format'
import type { Product } from '../types/database'
import { EmptyState, PageHeader, PaginationBar, PixelBadge, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function LowStockAlertsPage() {
  const { health, syncTick } = useShop()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const cachedProducts = readCache<{ products: Product[] }>('products')
  const [products, setProducts] = useState<Product[]>(
    (cachedProducts?.products || [])
      .filter((p) => p.quantity <= p.min_stock_level)
      .sort((a, b) => a.quantity - b.quantity)
  )
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedProducts)

  const loadLowStock = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const { data: res } = await apiGetWithCache<{ products: Product[] }>('products', '/api/products')
      const low = (res.products || [])
        .filter((p) => p.quantity <= p.min_stock_level)
        .sort((a, b) => a.quantity - b.quantity)
      setProducts(low)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load low stock alerts', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  useEffect(() => {
    loadLowStock()
  }, [loadLowStock, syncTick])

  useEffect(() => {
    setPage(1)
  }, [search])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return products
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q)
    )
  }, [products, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedProducts = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Low Stock Alerts"
        subtitle="Products at or below their minimum stock threshold"
        breadcrumbs={[{ label: 'Low Stock Alerts' }]}
        actions={
          <PixelButton onClick={() => navigate('/purchases')}>
            <ShoppingBag className="h-4 w-4" />
            Record Purchase Restock
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <PixelInput
          placeholder="Search low stock items by name, SKU, brand, or model..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
        />
      </PixelCard>

      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={<AlertTriangle className="h-7 w-7" />}
          title={search ? 'No matching low-stock items' : 'No low-stock products'}
          description={search ? 'Try clearing your search filter.' : 'All active smartphones, accessories, and spare parts are above minimum stock levels.'}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {paginatedProducts.map((p) => (
              <PixelCard key={p.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <PixelBadge tone={p.quantity === 0 ? 'red' : 'amber'}>
                      {p.quantity === 0 ? 'OUT OF STOCK' : `${p.quantity} LEFT`}
                    </PixelBadge>
                    <span className="text-xs text-slate-500">Min: {p.min_stock_level}</span>
                  </div>
                  <h3 className="mt-1 truncate text-base font-bold text-slate-900 dark:text-white">{p.name}</h3>
                  <p className="text-xs text-slate-500">
                    SKU: {p.sku} • Selling: {formatINR(p.selling_price)}
                  </p>
                </div>
                <PixelButton
                  size="sm"
                  variant="tonal"
                  onClick={() => navigate(`/stock/adjustment?product=${p.id}`)}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Restock / Adjust
                </PixelButton>
              </PixelCard>
            ))}
          </div>
          <PaginationBar page={safePage} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}
    </div>
  )
}
