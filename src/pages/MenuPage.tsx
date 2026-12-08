import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clock, LayoutDashboard, Search, ShoppingCart, X } from 'lucide-react'
import { useShop } from '../context/ShopContext'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { formatINR } from '../lib/format'
import { useDebouncedValue } from '../lib/hooks'
import { getRecentOptions, POS_NAV_CATEGORIES } from '../lib/navigation'
import type { Product } from '../types/database'
import { HomeOrdersSection } from '../components/HomeOrdersSection'
import { PixelBadge, PixelButton } from '../components/ui/PixelComponents'

export function MenuPage() {
  const { shop, health, isFeatureEnabled, isOnline } = useShop()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedCategoryId = searchParams.get('cat')
  const setSelectedCategoryId = (catId: string | null) => {
    if (catId) setSearchParams({ cat: catId })
    else setSearchParams({})
  }
  const [productQuery, setProductQuery] = useState('')
  const debouncedProductQuery = useDebouncedValue(productQuery, 150)
  const [products, setProducts] = useState<Product[]>(
    () => readCache<{ products?: Product[] }>('products')?.products || []
  )

  useEffect(() => {
    if (!health.ok && isOnline) return
    apiGetWithCache<{ products: Product[] }>('products', '/api/products')
      .then(({ data }) => setProducts(data.products || []))
      .catch(() => {})
  }, [health.ok, isOnline])

  const recentOptions = useMemo(
    () => getRecentOptions(isFeatureEnabled, 2),
    // Re-read recent options when returning to Home
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isFeatureEnabled, location.key]
  )

  const quickProductMatches = useMemo(() => {
    const q = debouncedProductQuery.trim().toLowerCase()
    if (!q) return []
    return products
      .filter((p) =>
        [p.name, p.brand, p.model, p.sku, p.barcode, p.imei_number, p.serial_number]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
      .slice(0, 6)
  }, [products, debouncedProductQuery])

  const categories = POS_NAV_CATEGORIES.map((cat) => ({
    ...cat,
    items: cat.items.filter((item) => !item.feature || isFeatureEnabled(item.feature)),
  })).filter((cat) => cat.items.length > 0)

  const activeCategory = categories.find((c) => c.id === selectedCategoryId) || null

  const todayIST = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date())

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--pixel-border)] pb-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#0b57d0] dark:text-[#a8c7fa]">
            {todayIST} • {isOnline ? 'Online' : 'Offline Mode'}
          </p>
          <h1 className="mt-0.5 text-lg sm:text-xl font-semibold text-[var(--pixel-text)]">
            {activeCategory ? activeCategory.title : `${shop?.name || 'GALAXY MOBILES'} • App Menu`}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <PixelButton size="sm" variant="secondary" onClick={() => navigate('/dashboard')}>
            <LayoutDashboard className="h-4 w-4" />
            Dashboard
          </PixelButton>
          <PixelButton size="sm" onClick={() => navigate('/pos')}>
            <ShoppingCart className="h-4 w-4" />
            Quick POS
          </PixelButton>
        </div>
      </div>

      {!activeCategory ? (
        <div className="space-y-4">
          {/* Home Quick Product Search */}
          <section aria-label="Home Product Search" className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0b57d0] dark:text-[#a8c7fa]" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      navigate(
                        productQuery.trim()
                          ? `/products/search?q=${encodeURIComponent(productQuery.trim())}`
                          : '/products/search'
                      )
                    }
                  }}
                  placeholder="Search products, model, IMEI, SKU…"
                  className="h-10 w-full rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] pl-9 pr-8 text-base sm:text-sm font-normal text-[var(--pixel-text)] placeholder:text-[var(--pixel-text-muted)] focus:border-[#0b57d0] focus:outline-none dark:focus:border-[#a8c7fa]"
                />
                {productQuery && (
                  <button
                    type="button"
                    onClick={() => setProductQuery('')}
                    aria-label="Clear product search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <PixelButton
                size="sm"
                variant="tonal"
                onClick={() =>
                  navigate(
                    productQuery.trim()
                      ? `/products/search?q=${encodeURIComponent(productQuery.trim())}`
                      : '/products/search'
                  )
                }
              >
                <Search className="h-3.5 w-3.5" />
                Product Search
              </PixelButton>
            </div>

            {productQuery.trim() && (
              <div className="rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] divide-y divide-[var(--pixel-border)] overflow-hidden">
                {quickProductMatches.length === 0 ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs text-[var(--pixel-text-muted)]">
                    <span>No matching products for &ldquo;{productQuery.trim()}&rdquo;</span>
                    <button
                      type="button"
                      onClick={() => navigate(`/products/search?q=${encodeURIComponent(productQuery.trim())}`)}
                      className="font-medium text-[#0b57d0] dark:text-[#a8c7fa] cursor-pointer"
                    >
                      Open Search →
                    </button>
                  </div>
                ) : (
                  <>
                    {quickProductMatches.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => navigate(`/products/${p.id}`)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs sm:text-sm font-medium text-[var(--pixel-text)]">
                            {p.name}
                          </p>
                          <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                            {p.brand} {p.model ? `• ${p.model}` : ''} {p.sku ? `• ${p.sku}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <PixelBadge tone={p.quantity === 0 ? 'red' : p.quantity <= p.min_stock_level ? 'amber' : 'green'}>
                            Qty: {p.quantity}
                          </PixelBadge>
                          <span className="text-xs font-semibold text-[var(--pixel-text)]">
                            {formatINR(p.selling_price)}
                          </span>
                        </div>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => navigate(`/products/search?q=${encodeURIComponent(productQuery.trim())}`)}
                      className="flex w-full items-center justify-center gap-1 py-2 text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                    >
                      View all in Product Search
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Last 2 User Options */}
          {recentOptions.length > 0 && (
            <section aria-label="Last Used Options" className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--pixel-text-muted)]">
                <Clock className="h-3.5 w-3.5" />
                <span>Recent Options</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {recentOptions.map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => navigate(item.to)}
                      className="flex items-center gap-2.5 rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] px-3 py-2.5 text-left transition-all hover:border-[#0b57d0]/40 hover:bg-[var(--pixel-surface-container)] active:scale-[0.98] cursor-pointer"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#d3e3fd] text-[#041e49] dark:bg-[#004a77] dark:text-[#c2e7ff]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs sm:text-sm font-medium text-[var(--pixel-text)]">
                          {item.label}
                        </p>
                        <p className="truncate text-[10px] text-[var(--pixel-text-muted)]">
                          Recent option
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {/* 7 Main Category Mobile App Icons Grid */}
          <section
            aria-label="Galaxy POS Categories"
            className="grid grid-cols-3 gap-x-3 gap-y-4 pt-1 sm:grid-cols-4 md:grid-cols-7"
          >
            {categories.map((cat) => {
              const Icon = cat.icon
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className="group flex flex-col items-center gap-2 rounded-2xl p-2 text-center transition-all hover:bg-[var(--pixel-surface)] active:scale-95 cursor-pointer"
                >
                  <div className="relative flex h-13 w-13 sm:h-15 sm:w-15 items-center justify-center rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] text-[#0b57d0] shadow-xs transition-all group-hover:border-[#0b57d0]/50 group-hover:bg-[var(--pixel-surface-tonal)] dark:text-[#a8c7fa]">
                    <Icon className="h-5.5 w-5.5 sm:h-6 sm:w-6" />
                    <span className="absolute -right-1.5 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#0b57d0] px-1 text-[10px] font-medium text-white dark:bg-[#a8c7fa] dark:text-[#041e49]">
                      {cat.items.length}
                    </span>
                  </div>
                  <span className="line-clamp-2 text-xs font-medium leading-tight text-[var(--pixel-text)]">
                    {cat.title}
                  </span>
                </button>
              )
            })}
          </section>

          <HomeOrdersSection />
        </div>
      ) : (
        /* Clean Selected Category Features as Compact Mobile App Icons */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <PixelButton
              size="sm"
              variant="secondary"
              onClick={() => setSelectedCategoryId(null)}
            >
              <ArrowLeft className="h-4 w-4" />
              All Categories
            </PixelButton>

            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    cat.id === activeCategory.id
                      ? 'bg-[#d3e3fd] text-[#041e49] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                      : 'bg-[var(--pixel-surface-container)] text-[var(--pixel-text-muted)] hover:text-[var(--pixel-text)]'
                  }`}
                >
                  {cat.title}
                </button>
              ))}
            </div>
          </div>

          <section
            aria-label={`${activeCategory.title} Features`}
            className="grid grid-cols-3 gap-x-3 gap-y-5 pt-1 sm:grid-cols-4 md:grid-cols-6"
          >
            {activeCategory.items.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.to}
                  type="button"
                  onClick={() => navigate(item.to)}
                  title={item.description}
                  className="group flex flex-col items-center gap-2 rounded-2xl p-2 text-center transition-all hover:bg-[var(--pixel-surface)] active:scale-95 cursor-pointer"
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] text-[#0b57d0] shadow-xs transition-all group-hover:border-[#0b57d0]/50 group-hover:bg-[var(--pixel-surface-tonal)] dark:text-[#a8c7fa]">
                    <Icon className="h-6 w-6" />
                  </div>
                  <span className="line-clamp-2 text-xs font-medium leading-tight text-[var(--pixel-text)]">
                    {item.label}
                  </span>
                </button>
              )
            })}
          </section>

          <HomeOrdersSection />
        </div>
      )}
    </div>
  )
}
