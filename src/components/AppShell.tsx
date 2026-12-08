import { Suspense, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  CheckCheck,
  ChevronDown,
  CloudUpload,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Share,
  ShoppingCart,
  Smartphone,
  Sun,
  Warehouse,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useShop } from '../context/ShopContext'
import { useTheme } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { useDebouncedValue, usePwaInstallPrompt, useSwUpdate } from '../lib/hooks'
import { apiGet } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { formatINR, formatISTDateTime } from '../lib/format'
import {
  findCategoryIdForPath,
  isItemActive,
  POS_NAV_CATEGORIES,
  recordRecentOption,
  searchNavOptions,
} from '../lib/navigation'
import { PageSkeleton, PixelButton, PixelModal } from './ui/PixelComponents'
import {
  getSundayAutoSyncKey,
  isSundayNightAutoSyncDue,
  runWeeklyBackupDownload,
  runWeeklyBackupToGoogleSheets,
  shouldShowWeekendBackupModal,
  WEEKLY_BACKUP_DATASETS,
} from '../lib/weeklyBackup'
import type { Customer, Product, Sale, ServiceRecord } from '../types/database'

interface GlobalSearchResults {
  products: Product[]
  sales: Sale[]
  customers: Customer[]
  services: ServiceRecord[]
}

export function AppShell() {
  const { user, userName, signOut } = useAuth()
  const {
    shop,
    health,
    accessError,
    loading: shopLoading,
    weeklyBackup,
    refreshShop,
    isFeatureEnabled,
    isOnline,
    queuedBills,
    syncingOffline,
    syncQueuedBills,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useShop()
  const { resolvedTheme, toggleTheme } = useTheme()
  const { showToast } = useToast()
  const { canInstall, isInstalled, isIos, promptInstall } = usePwaInstallPrompt()
  const { updateAvailable, applyUpdate } = useSwUpdate()
  const [iosInstallOpen, setIosInstallOpen] = useState(false)
  const [weekendDismissed, setWeekendDismissed] = useState(false)
  const [runningWeekendBackup, setRunningWeekendBackup] = useState<'xlsx' | 'sheets' | null>(null)
  const [autoSyncingWeekend, setAutoSyncingWeekend] = useState(false)
  const autoSyncAttemptedRef = useRef('')
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    if (shopLoading || accessError || !isOnline) return
    if (!isSundayNightAutoSyncDue(weeklyBackup)) return
    const weekKey = getSundayAutoSyncKey()
    if (autoSyncAttemptedRef.current === weekKey) return
    autoSyncAttemptedRef.current = weekKey
    setAutoSyncingWeekend(true)
    runWeeklyBackupToGoogleSheets(weeklyBackup, new Date(), { autoSyncWeekKey: weekKey })
      .then(async (res) => {
        await refreshShop()
        showToast(
          `Sunday night weekly backup automatically synced to Google Sheets (${res.periodStart} to ${res.periodEnd})!`,
          'success'
        )
      })
      .catch(() => {
        // Ignore silent background sync failure
      })
      .finally(() => {
        setAutoSyncingWeekend(false)
      })
  }, [shopLoading, accessError, isOnline, weeklyBackup, refreshShop, showToast])

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gm_sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })
  const [notifOpen, setNotifOpen] = useState(false)
  const [expandedCatId, setExpandedCatId] = useState<string | null>(() =>
    findCategoryIdForPath(location.pathname)
  )
  const mainContentRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const scrollToTop = () => {
      if (mainContentRef.current) {
        mainContentRef.current.scrollTop = 0
      }
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      }
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
    }
    scrollToTop()
    const raf = window.requestAnimationFrame(scrollToTop)
    const t = window.setTimeout(scrollToTop, 60)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(t)
    }
  }, [location.pathname, location.search, location.key])

  const toggleSidebarCollapsed = (next?: boolean) => {
    setSidebarCollapsed((prev) => {
      const value = typeof next === 'boolean' ? next : !prev
      try {
        localStorage.setItem('gm_sidebar_collapsed', String(value))
      } catch {
        // ignore storage errors
      }
      return value
    })
  }

  useEffect(() => {
    const activeCat = findCategoryIdForPath(location.pathname)
    setExpandedCatId(activeCat)
    recordRecentOption(location.pathname)
  }, [location.pathname])

  const [globalQuery, setGlobalQuery] = useState('')
  const debouncedGlobalQuery = useDebouncedValue(globalQuery, 200)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchResults, setSearchResults] = useState<GlobalSearchResults>({
    products: [],
    sales: [],
    customers: [],
    services: [],
  })
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const q = debouncedGlobalQuery.trim()
    if (!q) {
      setSearchResults({ products: [], sales: [], customers: [], services: [] })
      return
    }
    const lower = q.toLowerCase()
    const cachedProducts = (readCache<{ products?: Product[] }>('products')?.products || [])
      .filter((p) =>
        [p.name, p.brand, p.model, p.sku, p.barcode, p.imei_number, p.serial_number]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(lower))
      )
      .slice(0, 10)

    if (!health.ok || !isOnline) {
      setSearchResults({ products: cachedProducts, sales: [], customers: [], services: [] })
      return
    }

    apiGet<GlobalSearchResults>(`/api/search?q=${encodeURIComponent(q)}`)
      .then((res) =>
        setSearchResults({
          products: res.products?.length ? res.products : cachedProducts,
          sales: res.sales || [],
          customers: res.customers || [],
          services: res.services || [],
        })
      )
      .catch(() => {
        setSearchResults({ products: cachedProducts, sales: [], customers: [], services: [] })
      })
  }, [debouncedGlobalQuery, health.ok, isOnline])

  const renderNavContent = (onNavigate?: () => void, collapsed = false) => (
    <div className={`flex-1 space-y-1.5 overflow-y-auto py-3.5 ${collapsed ? 'px-2' : 'px-3'}`}>
      {/* Primary Top Links: App Menu & Dashboard */}
      <div className="mb-3 space-y-1 border-b border-[var(--pixel-border)] pb-3">
        <NavLink
          to="/"
          end
          onClick={onNavigate}
          title={collapsed ? 'App Menu' : undefined}
          aria-label="App Menu"
          className={({ isActive }) =>
            `flex items-center rounded-xl py-2 text-sm font-medium transition-colors ${
              collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
            } ${
              isActive
                ? 'bg-[#d3e3fd] text-[#041e49] font-semibold dark:bg-[#004a77] dark:text-[#c2e7ff]'
                : 'text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] hover:text-[var(--pixel-text)]'
            }`
          }
        >
          <LayoutGrid className={collapsed ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0'} />
          {!collapsed && <span>App Menu</span>}
        </NavLink>

        <NavLink
          to="/dashboard"
          onClick={onNavigate}
          title={collapsed ? 'Dashboard' : undefined}
          aria-label="Dashboard"
          className={({ isActive }) =>
            `flex items-center rounded-xl py-2 text-sm font-medium transition-colors ${
              collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
            } ${
              isActive
                ? 'bg-[#d3e3fd] text-[#041e49] font-semibold dark:bg-[#004a77] dark:text-[#c2e7ff]'
                : 'text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] hover:text-[var(--pixel-text)]'
            }`
          }
        >
          <LayoutDashboard className={collapsed ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0'} />
          {!collapsed && <span>Dashboard</span>}
        </NavLink>
      </div>

      {/* 7 Expandable/Collapsible Accordion Categories */}
      {POS_NAV_CATEGORIES.map((cat) => {
        const visibleItems = cat.items.filter((i) => !i.feature || isFeatureEnabled(i.feature))
        if (visibleItems.length === 0) return null
        const CatIcon = cat.icon
        const isExpanded = !collapsed && expandedCatId === cat.id
        const hasActiveChild = visibleItems.some((item) => isItemActive(location.pathname, item))

        return (
          <div key={cat.id} className="space-y-0.5">
            <button
              type="button"
              aria-expanded={isExpanded}
              title={collapsed ? cat.title : undefined}
              aria-label={cat.title}
              onClick={() => {
                if (collapsed) {
                  toggleSidebarCollapsed(false)
                  setExpandedCatId(cat.id)
                } else {
                  setExpandedCatId((prev) => (prev === cat.id ? null : cat.id))
                }
              }}
              className={`flex w-full items-center rounded-xl py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
                collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
              } ${
                hasActiveChild || isExpanded
                  ? 'bg-[var(--pixel-surface-container)] text-[var(--pixel-text)] font-semibold'
                  : 'text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)]/70 hover:text-[var(--pixel-text)]'
              }`}
            >
              <span className={`flex items-center min-w-0 ${collapsed ? '' : 'gap-3'}`}>
                <CatIcon
                  className={`${collapsed ? 'h-5 w-5' : 'h-4 w-4'} shrink-0 ${
                    hasActiveChild ? 'text-[#0b57d0] dark:text-[#a8c7fa]' : ''
                  }`}
                />
                {!collapsed && <span className="truncate">{cat.title}</span>}
              </span>
              {!collapsed && (
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                    isExpanded ? 'rotate-180' : ''
                  }`}
                />
              )}
            </button>

            {isExpanded && (
              <div className="ml-4 space-y-0.5 border-l border-[var(--pixel-border)] pl-2.5 py-1">
                {visibleItems.map((item) => {
                  const Icon = item.icon
                  const active = isItemActive(location.pathname, item)
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={onNavigate}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs sm:text-[13px] font-medium transition-colors ${
                        active
                          ? 'bg-[#d3e3fd] text-[#041e49] font-semibold dark:bg-[#004a77] dark:text-[#c2e7ff]'
                          : 'text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] hover:text-[var(--pixel-text)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )

  const navSearchHits = searchNavOptions(globalQuery, isFeatureEnabled)

  const hasSearchHits =
    navSearchHits.length > 0 ||
    searchResults.products.length > 0 ||
    searchResults.sales.length > 0 ||
    searchResults.customers.length > 0 ||
    searchResults.services.length > 0

  return (
    <div className="print-root-reset flex min-h-[100dvh] w-full max-w-[100vw] overflow-x-clip bg-[var(--pixel-bg)] text-[var(--pixel-text)] lg:h-[100dvh] lg:overflow-hidden">
      {/* Desktop Pixel Material You Sidebar */}
      <aside
        className={`no-print hidden shrink-0 flex-col border-r border-[var(--pixel-border)] bg-[var(--pixel-surface)] transition-all duration-200 lg:flex lg:h-full ${
          sidebarCollapsed ? 'w-18' : 'w-72'
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-[var(--pixel-border)] ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2.5 px-4'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              title={shop?.name || 'GALAXY MOBILES'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0b57d0] text-white shadow-sm dark:bg-[#a8c7fa] dark:text-[#041e49]"
            >
              <Smartphone className="h-5 w-5" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-[var(--pixel-text)]">
                  {shop?.name || 'GALAXY MOBILES'}
                </p>
                <p className="truncate text-[11px] font-medium text-[var(--pixel-text-muted)]">
                  {userName ? `${userName} • ${user?.email || 'Owner POS'}` : user?.email || 'Owner POS'}
                </p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => toggleSidebarCollapsed(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] hover:text-[var(--pixel-text)] cursor-pointer"
              title="Hide sidebar labels"
              aria-label="Hide sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {renderNavContent(undefined, sidebarCollapsed)}

        <div className={`border-t border-[var(--pixel-border)] space-y-2 ${sidebarCollapsed ? 'p-2.5' : 'p-3.5'}`}>
          {sidebarCollapsed ? (
            <div
              title={!isOnline ? 'Offline Mode' : accessError ? 'Access Denied (403)' : health.ok ? 'Cloud Connected' : 'Setup Needed'}
              className="flex h-9 w-full items-center justify-center rounded-xl bg-[var(--pixel-surface-container)]"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  !isOnline || accessError ? 'bg-[#b3261e]' : health.ok ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              />
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-xl bg-[var(--pixel-surface-container)] px-3 py-2 text-xs font-medium">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    !isOnline || accessError ? 'bg-[#b3261e]' : health.ok ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                />
                <span>
                  {!isOnline
                    ? 'Offline Mode'
                    : accessError
                      ? 'Access Denied (403)'
                      : health.ok
                        ? 'Cloud Connected'
                        : 'Setup Needed'}
                </span>
              </div>
              <span className="text-[11px] text-[var(--pixel-text-muted)]">IST • INR</span>
            </div>
          )}
          <button
            type="button"
            onClick={signOut}
            title={sidebarCollapsed ? 'Sign Out' : undefined}
            aria-label="Sign Out"
            className={`flex w-full items-center justify-center gap-2 rounded-xl bg-[#f9dedc] text-xs font-semibold text-[#410e0b] hover:opacity-90 dark:bg-[#8c1d18] dark:text-[#f9dedc] cursor-pointer ${
              sidebarCollapsed ? 'h-10 px-0' : 'px-4 py-2.5'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Column (100vw - sidebar on desktop, 100dvh scrollable) */}
      <div className="flex min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden">
        {/* Compact Native App Header Bar */}
        <header className="no-print sticky top-0 z-20 flex h-14 sm:h-16 shrink-0 items-center justify-between gap-2 border-b border-[var(--pixel-border)] bg-[var(--pixel-surface)]/95 px-3 backdrop-blur-md sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2 max-w-2xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--pixel-surface-container)] text-[var(--pixel-text)] lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <button
              type="button"
              onClick={() => toggleSidebarCollapsed()}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--pixel-surface-container)] text-[var(--pixel-text)] hover:opacity-85 lg:flex cursor-pointer"
              title={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
              aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4.5 w-4.5" /> : <PanelLeftClose className="h-4.5 w-4.5" />}
            </button>

            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0b57d0] dark:text-[#a8c7fa]" />
              <input
                ref={searchRef}
                type="text"
                value={globalQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setGlobalQuery(e.target.value)
                  setSearchOpen(true)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && globalQuery.trim()) {
                    e.preventDefault()
                    setSearchOpen(false)
                    if (searchResults.products[0]) {
                      navigate(`/products/${searchResults.products[0].id}`)
                    } else if (navSearchHits[0]) {
                      navigate(navSearchHits[0].to)
                    } else {
                      navigate(`/products/search?q=${encodeURIComponent(globalQuery.trim())}`)
                    }
                  }
                }}
                placeholder="Search options, products, IMEI…"
                className="h-9 sm:h-10 w-full min-w-0 rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] pl-9 pr-8 text-base sm:text-sm font-normal text-[var(--pixel-text)] placeholder:text-[var(--pixel-text-muted)] focus:border-[#0b57d0] focus:bg-[var(--pixel-surface)] focus:outline-none dark:focus:border-[#a8c7fa]"
              />
              {globalQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setGlobalQuery('')
                    setSearchOpen(false)
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}

              {searchOpen && globalQuery.trim() && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setSearchOpen(false)} />
                  <div className="fixed inset-x-3 top-14 z-40 mt-1 max-h-[70dvh] overflow-y-auto rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-3 shadow-2xl sm:absolute sm:inset-x-auto sm:left-0 sm:right-0 sm:top-full sm:mt-2 sm:max-h-96 sm:rounded-3xl">
                    {!hasSearchHits ? (
                      <div className="py-3 text-center space-y-2">
                        <p className="text-xs sm:text-sm text-[var(--pixel-text-muted)]">
                          No matches for "{globalQuery.trim()}"
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false)
                            navigate(`/products/search?q=${encodeURIComponent(globalQuery.trim())}`)
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#d3e3fd] px-3 py-1.5 text-xs font-medium text-[#041e49] dark:bg-[#004a77] dark:text-[#c2e7ff] cursor-pointer"
                        >
                          <Search className="h-3.5 w-3.5" />
                          Open Product Search
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3 text-xs sm:text-sm">
                        {navSearchHits.length > 0 && (
                          <div>
                            <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-[var(--pixel-text-muted)]">
                              App Options
                            </p>
                            {navSearchHits.map((item) => {
                              const NavIcon = item.icon
                              return (
                                <button
                                  key={item.to}
                                  type="button"
                                  onClick={() => {
                                    setSearchOpen(false)
                                    setGlobalQuery('')
                                    navigate(item.to)
                                  }}
                                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--pixel-surface-container)] text-left cursor-pointer"
                                >
                                  <span className="flex items-center gap-2.5 min-w-0">
                                    <NavIcon className="h-4 w-4 shrink-0 text-[#0b57d0] dark:text-[#a8c7fa]" />
                                    <span className="truncate font-medium text-[var(--pixel-text)]">
                                      {item.label}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[11px] text-[var(--pixel-text-muted)]">
                                    {item.categoryTitle}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                        {searchResults.products.length > 0 && (
                          <div>
                            <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-[var(--pixel-text-muted)]">
                              Products
                            </p>
                            {searchResults.products.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false)
                                  setGlobalQuery('')
                                  navigate(`/products/${p.id}`)
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--pixel-surface-container)] text-left cursor-pointer"
                              >
                                <span className="truncate font-medium">
                                  {p.name} {p.imei_number ? `• IMEI ${p.imei_number}` : ''}
                                </span>
                                <span className="shrink-0 font-semibold text-[#0b57d0] dark:text-[#a8c7fa]">
                                  {formatINR(p.selling_price)} (Qty: {p.quantity})
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.sales.length > 0 && (
                          <div>
                            <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-[var(--pixel-text-muted)]">
                              Invoices
                            </p>
                            {searchResults.sales.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false)
                                  setGlobalQuery('')
                                  navigate(`/sales/invoice/${s.id}`)
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--pixel-surface-container)] text-left cursor-pointer"
                              >
                                <span className="truncate font-medium">
                                  {s.invoice_number} — {s.customer_name || 'Walk-in'}
                                </span>
                                <span className="shrink-0 font-semibold">{formatINR(s.total_amount)}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.services.length > 0 && (
                          <div>
                            <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-[var(--pixel-text-muted)]">
                              Repair Jobs
                            </p>
                            {searchResults.services.map((r) => (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false)
                                  setGlobalQuery('')
                                  navigate('/services/jobs')
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--pixel-surface-container)] text-left cursor-pointer"
                              >
                                <span className="truncate font-medium">
                                  {r.job_number || r.service_name} — {r.mobile_model}
                                </span>
                                <span className="shrink-0 capitalize text-[var(--pixel-text-muted)]">{r.status}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.customers.length > 0 && (
                          <div>
                            <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-[var(--pixel-text-muted)]">
                              Customers
                            </p>
                            {searchResults.customers.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false)
                                  setGlobalQuery('')
                                  navigate('/customers')
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--pixel-surface-container)] text-left cursor-pointer"
                              >
                                <span className="truncate font-medium">{c.name}</span>
                                <span className="shrink-0 text-[var(--pixel-text-muted)]">{c.phone}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="border-t border-[var(--pixel-border)] pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSearchOpen(false)
                              navigate(`/products/search?q=${encodeURIComponent(globalQuery.trim())}`)
                            }}
                            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--pixel-surface-container)] px-3 py-2 text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] cursor-pointer"
                          >
                            <Search className="h-3.5 w-3.5" />
                            Search all products for &ldquo;{globalQuery.trim()}&rdquo;
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {updateAvailable && (
              <button
                type="button"
                onClick={applyUpdate}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#d3e3fd] px-2.5 sm:px-3 text-xs font-medium text-[#041e49] hover:opacity-90 cursor-pointer"
                title="A new version of GALAXY POS is ready"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Update App</span>
              </button>
            )}

            {!isInstalled && (canInstall || isIos) && (
              <button
                type="button"
                onClick={async () => {
                  if (canInstall) {
                    const accepted = await promptInstall()
                    if (accepted) {
                      showToast('GALAXY POS installed!', 'success')
                    }
                  } else if (isIos) {
                    setIosInstallOpen(true)
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#c4eed0] px-2.5 sm:px-3.5 text-xs font-medium text-[#072711] hover:opacity-90 cursor-pointer"
                title="Install GALAXY POS App"
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            {queuedBills.length > 0 && (
              <button
                type="button"
                onClick={syncQueuedBills}
                disabled={!isOnline || syncingOffline}
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#ffdf99] px-2.5 text-xs font-medium text-[#281800] cursor-pointer"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>{syncingOffline ? 'Sync…' : `${queuedBills.length}`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/pos')}
              className="hidden sm:inline-flex h-9.5 items-center gap-1.5 rounded-xl bg-[#0b57d0] px-4 text-xs font-semibold text-white shadow-xs hover:bg-[#0842a0] dark:bg-[#a8c7fa] dark:text-[#041e49] cursor-pointer"
            >
              <ShoppingCart className="h-4 w-4" />
              New Bill
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-[var(--pixel-surface-container)] text-[var(--pixel-text)] cursor-pointer"
              aria-label="Toggle theme"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-[var(--pixel-surface-container)] text-[var(--pixel-text)] cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4.5 w-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#b3261e] px-1 text-[9px] font-semibold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 z-40 mt-2 w-80 sm:w-96 rounded-3xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-4 shadow-2xl">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-base font-extrabold">Notifications</h3>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0b57d0] dark:text-[#a8c7fa] hover:underline cursor-pointer"
                        >
                          <CheckCheck className="h-4 w-4" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-sm text-[var(--pixel-text-muted)]">No notifications yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => markNotificationRead(n.id)}
                            className={`w-full rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                              n.is_read
                                ? 'border-transparent bg-[var(--pixel-surface-container)]/60'
                                : 'border-[#0b57d0]/30 bg-[#d3e3fd]/60 dark:bg-[#004a77]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold">{n.title}</span>
                              {!n.is_read && <span className="h-2 w-2 rounded-full bg-[#0b57d0]" />}
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--pixel-text-muted)]">{n.message}</p>
                            <p className="mt-1 text-[10px] text-[var(--pixel-text-muted)]">{formatISTDateTime(n.created_at)}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {!isOnline && (
          <div className="no-print flex shrink-0 items-center justify-center gap-2 bg-[#b3261e] px-3 py-1.5 text-[11px] font-medium text-white">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              Offline Mode — Viewing cached data. New POS bills queue safely.
            </span>
          </div>
        )}

        {accessError && (
          <div className="no-print flex flex-wrap shrink-0 items-center justify-between gap-2 bg-[#b3261e] px-4 py-2 text-xs font-medium text-white">
            <span className="min-w-0 flex-1">{accessError}</span>
            <button
              type="button"
              onClick={signOut}
              className="shrink-0 rounded-full bg-white/20 px-3 py-1 text-[11px] font-semibold hover:bg-white/30 cursor-pointer"
            >
              Sign Out &amp; Switch Account
            </button>
          </div>
        )}

        {/* Full-Width Scrollable Viewport Content */}
        <main
          ref={mainContentRef}
          className="print-root-reset w-full flex-1 overflow-y-auto px-3 pb-24 pt-3 sm:px-5 lg:px-7 lg:pb-6"
        >
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* Mobile Pixel Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <div className="fixed inset-y-0 left-0 flex w-80 max-w-[85vw] flex-col bg-[var(--pixel-surface)] shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-[var(--pixel-border)] px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0b57d0] text-white">
                  <Smartphone className="h-4.5 w-4.5" />
                </div>
                <div>
                  <span className="block text-sm font-semibold">{shop?.name || 'GALAXY MOBILES'}</span>
                  {userName && (
                    <span className="block text-[11px] font-medium text-[var(--pixel-text-muted)]">
                      Signed in: {userName}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-full p-2 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)]"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavContent(() => setMobileMenuOpen(false))}
            <div className="border-t border-[var(--pixel-border)] p-3.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false)
                  signOut()
                }}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#f9dedc] px-4 py-2.5 text-xs font-medium text-[#410e0b]"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Pixel Material 3 Bottom Navigation Bar: Home, Stock, Sales, Services, More */}
      <nav className="no-print safe-bottom fixed inset-x-0 bottom-0 z-20 flex min-h-15 items-center justify-around border-t border-[var(--pixel-border)] bg-[var(--pixel-surface)]/95 px-1 pt-1 backdrop-blur-md lg:hidden">
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-1 min-w-0 flex-col items-center gap-0.5 px-1 py-1 text-[10px] font-medium ${
              isActive ? 'text-[#0b57d0] dark:text-[#a8c7fa]' : 'text-[var(--pixel-text-muted)]'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className={`rounded-full px-3.5 py-0.5 ${isActive ? 'bg-[#d3e3fd] dark:bg-[#004a77]' : ''}`}>
                <LayoutGrid className="h-4.5 w-4.5" />
              </span>
              <span className="truncate">Home</span>
            </>
          )}
        </NavLink>

        <NavLink
          to="/stock"
          className={({ isActive }) =>
            `flex flex-1 min-w-0 flex-col items-center gap-0.5 px-1 py-1 text-[10px] font-medium ${
              isActive ? 'text-[#0b57d0] dark:text-[#a8c7fa]' : 'text-[var(--pixel-text-muted)]'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className={`rounded-full px-3.5 py-0.5 ${isActive ? 'bg-[#d3e3fd] dark:bg-[#004a77]' : ''}`}>
                <Warehouse className="h-4.5 w-4.5" />
              </span>
              <span className="truncate">Stock</span>
            </>
          )}
        </NavLink>

        <NavLink
          to="/pos"
          className={({ isActive }) =>
            `flex flex-1 min-w-0 flex-col items-center gap-0.5 px-1 py-1 text-[10px] font-medium ${
              isActive ? 'text-[#0b57d0] dark:text-[#a8c7fa]' : 'text-[var(--pixel-text-muted)]'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className={`rounded-full px-3.5 py-0.5 ${isActive ? 'bg-[#d3e3fd] dark:bg-[#004a77]' : ''}`}>
                <ShoppingCart className="h-4.5 w-4.5" />
              </span>
              <span className="truncate">Sales</span>
            </>
          )}
        </NavLink>

        {isFeatureEnabled('repair_management') ? (
          <NavLink
            to="/services"
            className={({ isActive }) =>
              `flex flex-1 min-w-0 flex-col items-center gap-0.5 px-1 py-1 text-[10px] font-medium ${
                isActive ? 'text-[#0b57d0] dark:text-[#a8c7fa]' : 'text-[var(--pixel-text-muted)]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={`rounded-full px-3.5 py-0.5 ${isActive ? 'bg-[#d3e3fd] dark:bg-[#004a77]' : ''}`}>
                  <Wrench className="h-4.5 w-4.5" />
                </span>
                <span className="truncate">Services</span>
              </>
            )}
          </NavLink>
        ) : (
          <NavLink
            to="/dashboard"
            className={({ isActive }) =>
              `flex flex-1 min-w-0 flex-col items-center gap-0.5 px-1 py-1 text-[10px] font-medium ${
                isActive ? 'text-[#0b57d0] dark:text-[#a8c7fa]' : 'text-[var(--pixel-text-muted)]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={`rounded-full px-3.5 py-0.5 ${isActive ? 'bg-[#d3e3fd] dark:bg-[#004a77]' : ''}`}>
                  <LayoutDashboard className="h-4.5 w-4.5" />
                </span>
                <span className="truncate">Dashboard</span>
              </>
            )}
          </NavLink>
        )}

        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-1 min-w-0 flex-col items-center gap-0.5 px-1 py-1 text-[10px] font-medium text-[var(--pixel-text-muted)]"
        >
          <span className="rounded-full px-3.5 py-0.5">
            <Menu className="h-4.5 w-4.5" />
          </span>
          <span className="truncate">More</span>
        </button>
      </nav>

      <PixelModal
        open={iosInstallOpen}
        onClose={() => setIosInstallOpen(false)}
        title="Install GALAXY POS on iPhone / iPad"
        subtitle="Add as a standalone full-screen app from Safari"
      >
        <div className="space-y-3 text-xs sm:text-sm text-[var(--pixel-text)]">
          <div className="flex items-start gap-2.5 rounded-xl bg-[var(--pixel-surface-container)] p-3">
            <Share className="mt-0.5 h-4 w-4 shrink-0 text-[#0b57d0] dark:text-[#a8c7fa]" />
            <p>1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</p>
          </div>
          <div className="rounded-xl bg-[var(--pixel-surface-container)] p-3">
            <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
          </div>
          <div className="rounded-xl bg-[var(--pixel-surface-container)] p-3">
            <p>3. Confirm the name <strong>GALAXY POS</strong> and tap <strong>Add</strong>.</p>
          </div>
          <div className="flex justify-end pt-1">
            <PixelButton size="sm" onClick={() => setIosInstallOpen(false)}>
              Got it
            </PixelButton>
          </div>
        </div>
      </PixelModal>

      {/* Weekend Weekly Backup Recommendation Modal (Saturday 10:00 PM – Sunday 11:00 AM IST) */}
      <PixelModal
        open={
          !shopLoading &&
          !accessError &&
          isOnline &&
          !weekendDismissed &&
          !autoSyncingWeekend &&
          shouldShowWeekendBackupModal(weeklyBackup)
        }
        onClose={() => setWeekendDismissed(true)}
        title="Weekly Shop Backup Recommended"
        subtitle="Saturday 10:00 PM – Sunday 11:00 AM backup reminder"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs sm:text-sm">
          <div className="flex items-start gap-3 rounded-2xl bg-[#d3e3fd]/40 p-3.5 text-[#041e49] dark:bg-[#004a77]/40 dark:text-[#c2e7ff]">
            <DatabaseBackup className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Back up this week&apos;s data before Monday!</p>
              <p className="text-xs opacity-90">
                Includes:{' '}
                {weeklyBackup.datasets
                  .map((k) => WEEKLY_BACKUP_DATASETS.find((d) => d.key === k)?.label || k)
                  .join(', ') || 'Sales, Orders & Products'}
                . Once taken, this reminder won&apos;t show again this weekend.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <PixelButton
              className="w-full"
              loading={runningWeekendBackup === 'xlsx'}
              disabled={runningWeekendBackup !== null}
              onClick={async () => {
                setRunningWeekendBackup('xlsx')
                try {
                  const res = await runWeeklyBackupDownload(weeklyBackup)
                  await refreshShop()
                  showToast(`Downloaded ${res.filename}! Weekend reminder completed.`, 'success')
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Weekly backup failed', 'error')
                } finally {
                  setRunningWeekendBackup(null)
                }
              }}
            >
              <Download className="h-4 w-4" />
              Download Weekly Workbook (.xlsx)
            </PixelButton>

            <PixelButton
              variant="tonal"
              className="w-full"
              loading={runningWeekendBackup === 'sheets'}
              disabled={runningWeekendBackup !== null}
              onClick={async () => {
                setRunningWeekendBackup('sheets')
                try {
                  const res = await runWeeklyBackupToGoogleSheets(weeklyBackup)
                  await refreshShop()
                  showToast(
                    res.mode === 'webhook'
                      ? `Pushed ${res.periodStart} to ${res.periodEnd} backup to Google Sheets!`
                      : `Weekly .xlsx downloaded & copied for Google Sheets (${res.periodStart} to ${res.periodEnd}). Paste or File → Import in your Sheet!`,
                    'success'
                  )
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Google Sheets backup failed', 'error')
                } finally {
                  setRunningWeekendBackup(null)
                }
              }}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Backup Selected Items to Google Sheets
            </PixelButton>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--pixel-border)] pt-3">
            <button
              type="button"
              onClick={() => {
                setWeekendDismissed(true)
                navigate('/settings')
              }}
              className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa] hover:underline cursor-pointer"
            >
              Choose Backup Items in Settings
            </button>
            <PixelButton size="sm" variant="secondary" onClick={() => setWeekendDismissed(true)}>
              Remind Later
            </PixelButton>
          </div>
        </div>
      </PixelModal>
    </div>
  )
}
