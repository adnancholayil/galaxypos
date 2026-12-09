import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react'
import { apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR, formatISTDateTime } from '../lib/format'
import type {
  LocationStockRow,
  Product,
  ProductImei,
  StockLocation,
  StockMovement,
  StockTransfer,
} from '../types/database'
import {
  CreatorTag,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
  SearchableSelect,
} from '../components/ui/PixelComponents'

type StockTab = 'inventory' | 'locations' | 'imeis' | 'movements'

export function StockManagementPage({
  initialTab = 'inventory',
  mode = 'default',
}: {
  initialTab?: StockTab
  mode?: 'default' | 'adjustment'
}) {
  const { health, isFeatureEnabled, isOnline, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [searchParams, setSearchParams] = useSearchParams()

  const [tab, setTab] = useState<StockTab>(initialTab)
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all')
  const [search, setSearch] = useState('')
  const [moveSearch, setMoveSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 150)
  const [page, setPage] = useState(1)
  const [locPage, setLocPage] = useState(1)
  const [imeiPage, setImeiPage] = useState(1)
  const [movePage, setMovePage] = useState(1)
  const pageSize = 8

  const cachedProducts = readCache<{ products: Product[] }>('products')
  const [products, setProducts] = useState<Product[]>(cachedProducts?.products || [])
  const [movements, setMovements] = useState<StockMovement[]>(
    () => readCache<{ movements: StockMovement[] }>('stock_movements')?.movements || []
  )
  const [locations, setLocations] = useState<StockLocation[]>(
    () => readCache<{ locations: StockLocation[] }>('locations')?.locations || []
  )
  const [locationStock, setLocationStock] = useState<LocationStockRow[]>(
    () => readCache<{ locationStock: LocationStockRow[] }>('location_stock')?.locationStock || []
  )
  const [transfers, setTransfers] = useState<StockTransfer[]>(
    () => readCache<{ transfers: StockTransfer[] }>('stock_transfers')?.transfers || []
  )
  const [imeis, setImeis] = useState<ProductImei[]>(
    () => readCache<{ imeis: ProductImei[] }>('imeis')?.imeis || []
  )
  const [loading, setLoading] = useState(!cachedProducts)

  // Stock adjustment modal & inline page
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null)
  const [quickProdId, setQuickProdId] = useState('')
  const [adjustType, setAdjustType] = useState<'adjustment_in' | 'adjustment_out' | 'set_exact'>('adjustment_in')
  const [adjustQty, setAdjustQty] = useState('1')
  const [adjustReason, setAdjustReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Location creation & transfer state
  const [newLocName, setNewLocName] = useState('')
  const [newLocCode, setNewLocCode] = useState('')
  const [locFilterId, setLocFilterId] = useState('all')
  const [assignModalOpen, setAssignModalOpen] = useState(false)
  const [assignProdId, setAssignProdId] = useState('')
  const [assignLocId, setAssignLocId] = useState('')
  const [assignQty, setAssignQty] = useState('1')

  const [transferModalOpen, setTransferModalOpen] = useState(false)
  const [trProdId, setTrProdId] = useState('')
  const [trFromId, setTrFromId] = useState('')
  const [trToId, setTrToId] = useState('')
  const [trQty, setTrQty] = useState('1')
  const [trReason, setTrReason] = useState('')
  const [transferring, setTransferring] = useState(false)

  // IMEI registry state
  const [imeiStatusFilter, setImeiStatusFilter] = useState('all')
  const [imeiSearch, setImeiSearch] = useState('')
  const [imeiModalOpen, setImeiModalOpen] = useState(false)
  const [imeiProdId, setImeiProdId] = useState('')
  const [imei1, setImei1] = useState('')
  const [imei2, setImei2] = useState('')
  const [imeiSerial, setImeiSerial] = useState('')
  const [imeiLocId, setImeiLocId] = useState('')
  const [savingImei, setSavingImei] = useState(false)

  const hasUnsavedStockChanges =
    Boolean(adjustTarget) ||
    (mode === 'adjustment' && (Boolean(quickProdId) || Boolean(adjustReason.trim()))) ||
    Boolean(newLocName.trim() || newLocCode.trim()) ||
    (transferModalOpen && Boolean(trProdId || trReason.trim())) ||
    (assignModalOpen && Boolean(assignProdId)) ||
    (imeiModalOpen && Boolean(imeiProdId || imei1.trim() || imei2.trim() || imeiSerial.trim()))

  useUnsavedChangesWarning(hasUnsavedStockChanges, {
    title: 'Discard Stock Entry?',
    message: 'You have unsaved stock adjustment or IMEI details entered. Going back or leaving now will discard them.',
  })

  const loadData = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const [pRes, mRes, lRes, lsRes, trRes, imRes] = await Promise.all([
        apiGetWithCache<{ products: Product[] }>('products', '/api/products'),
        apiGetWithCache<{ movements: StockMovement[] }>('stock_movements', '/api/stock/movements').catch(() => ({
          data: { movements: [] },
        })),
        apiGetWithCache<{ locations: StockLocation[] }>('locations', '/api/locations').catch(() => ({
          data: { locations: [] },
        })),
        apiGetWithCache<{ locationStock: LocationStockRow[] }>('location_stock', '/api/stock/locations').catch(() => ({
          data: { locationStock: [] },
        })),
        apiGetWithCache<{ transfers: StockTransfer[] }>('stock_transfers', '/api/stock/transfers').catch(() => ({
          data: { transfers: [] },
        })),
        apiGetWithCache<{ imeis: ProductImei[] }>('imeis', '/api/imeis').catch(() => ({
          data: { imeis: [] },
        })),
      ])
      const list = pRes.data.products || []
      setProducts(list)
      setMovements(mRes.data.movements || [])
      setLocations(lRes.data.locations || [])
      setLocationStock(lsRes.data.locationStock || [])
      setTransfers(trRes.data.transfers || [])
      setImeis(imRes.data.imeis || [])

      const targetId = searchParams.get('product')
      if (targetId) {
        const found = list.find((p) => p.id === targetId)
        if (found) {
          setQuickProdId(found.id)
          if (mode !== 'adjustment') {
            setAdjustTarget(found)
          }
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load stock data', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline, searchParams, mode, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const filteredProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return products.filter((p) => {
      if (stockFilter === 'low' && !(p.quantity > 0 && p.quantity <= p.min_stock_level)) return false
      if (stockFilter === 'out' && p.quantity !== 0) return false
      if (!q) return true
      return [p.name, p.sku, p.barcode, p.brand, p.imei_number]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    })
  }, [products, stockFilter, debouncedSearch])

  useEffect(() => {
    setPage(1)
  }, [stockFilter, debouncedSearch])

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize))
  const paginatedProducts = useMemo(
    () => filteredProducts.slice((page - 1) * pageSize, page * pageSize),
    [filteredProducts, page]
  )

  const lowCount = products.filter((p) => p.quantity > 0 && p.quantity <= p.min_stock_level).length
  const outCount = products.filter((p) => p.quantity === 0).length

  const filteredLocationStock = useMemo(() => {
    return locationStock.filter((ls) => locFilterId === 'all' || ls.location_id === locFilterId)
  }, [locationStock, locFilterId])

  const filteredImeis = useMemo(() => {
    const q = imeiSearch.trim().toLowerCase()
    return imeis.filter((im) => {
      if (imeiStatusFilter !== 'all' && im.status !== imeiStatusFilter) return false
      if (!q) return true
      return [im.imei_1, im.imei_2, im.serial_number, im.products?.name, im.customers?.name, im.customers?.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    })
  }, [imeis, imeiStatusFilter, imeiSearch])

  const paginatedLocationStock = useMemo(
    () => filteredLocationStock.slice((locPage - 1) * pageSize, locPage * pageSize),
    [filteredLocationStock, locPage]
  )
  const paginatedImeis = useMemo(
    () => filteredImeis.slice((imeiPage - 1) * pageSize, imeiPage * pageSize),
    [filteredImeis, imeiPage]
  )
  const filteredMovements = useMemo(() => {
    const q = moveSearch.trim().toLowerCase()
    if (!q) return movements
    return movements.filter((m) =>
      [m.products?.name, m.movement_type, m.reason, m.created_by_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    )
  }, [movements, moveSearch])

  useEffect(() => {
    setMovePage(1)
  }, [moveSearch])

  const paginatedMovements = useMemo(
    () => filteredMovements.slice((movePage - 1) * pageSize, movePage * pageSize),
    [filteredMovements, movePage]
  )

  const activeAdjustProduct = useMemo(
    () => adjustTarget || products.find((p) => p.id === quickProdId) || null,
    [adjustTarget, products, quickProdId]
  )

  const closeAdjustModal = () => {
    setAdjustTarget(null)
    if (searchParams.get('product')) {
      setSearchParams({}, { replace: true })
    }
  }

  const handleAdjustSubmit = async (e: React.FormEvent, inlineMode = false) => {
    e.preventDefault()
    const target = inlineMode ? products.find((p) => p.id === quickProdId) : adjustTarget
    if (!target) {
      showToast('Select a product to adjust stock', 'error')
      return
    }
    const rawNum = Math.floor(Number(adjustQty || 0))
    let rpcType: 'adjustment_in' | 'adjustment_out' = 'adjustment_in'
    let rpcQty = rawNum
    if (adjustType === 'set_exact') {
      if (rawNum < 0) {
        showToast('Exact stock count cannot be negative', 'error')
        return
      }
      const delta = rawNum - Number(target.quantity || 0)
      if (delta === 0) {
        showToast('Stock is already at that exact count', 'info')
        return
      }
      rpcType = delta > 0 ? 'adjustment_in' : 'adjustment_out'
      rpcQty = Math.abs(delta)
    } else {
      if (rawNum <= 0) {
        showToast('Quantity must be greater than zero', 'error')
        return
      }
      rpcType = adjustType
      rpcQty = rawNum
    }
    if (!adjustReason.trim()) {
      showToast('Please enter a reason for this stock adjustment', 'error')
      return
    }
    const ok = await confirm({
      title: 'Confirm Stock Adjustment?',
      message: `Update stock for "${target.name}" (${rpcType === 'adjustment_in' ? `+${rpcQty}` : `-${rpcQty}`} units) with reason: "${adjustReason.trim()}"?`,
      confirmLabel: 'Apply Adjustment',
      tone: 'warning',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      await apiPost('/api/stock/adjust', {
        product_id: target.id,
        adjustment_type: rpcType,
        quantity: rpcQty,
        reason: adjustReason.trim(),
      })
      showToast(`Stock updated for "${target.name}".`, 'success')
      setAdjustTarget(null)
      setAdjustQty('1')
      setAdjustReason('')
      if (searchParams.get('product')) {
        setSearchParams({}, { replace: true })
      }
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Stock adjustment failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newLocName.trim()) return
    const ok = await confirm({
      title: 'Add Storage Location?',
      message: `Add storage location "${newLocName.trim()}"?`,
      confirmLabel: 'Add Location',
      tone: 'primary',
    })
    if (!ok) return
    try {
      await apiPost('/api/locations', { name: newLocName.trim(), code: newLocCode.trim() })
      showToast(`Location "${newLocName.trim()}" added`, 'success')
      setNewLocName('')
      setNewLocCode('')
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create location', 'error')
    }
  }

  const handleToggleLocation = async (loc: StockLocation) => {
    const ok = await confirm({
      title: loc.is_active ? 'Deactivate Location?' : 'Activate Location?',
      message: `${loc.is_active ? 'Deactivate' : 'Activate'} storage location "${loc.name}"?`,
      confirmLabel: loc.is_active ? 'Deactivate' : 'Activate',
      tone: 'warning',
    })
    if (!ok) return
    try {
      await apiPatch(`/api/locations/${loc.id}`, { is_active: !loc.is_active })
      showToast(`Location "${loc.name}" ${loc.is_active ? 'deactivated' : 'activated'}.`, 'success')
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error')
    }
  }

  const handleAssignLocationStock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!assignProdId || !assignLocId) return
    const ok = await confirm({
      title: 'Assign Location Stock?',
      message: `Set quantity to ${Math.max(Math.floor(Number(assignQty || 0)), 0)} at this location?`,
      confirmLabel: 'Save Qty',
      tone: 'warning',
    })
    if (!ok) return
    try {
      await apiPost('/api/stock/locations', {
        product_id: assignProdId,
        location_id: assignLocId,
        quantity: Math.max(Math.floor(Number(assignQty || 0)), 0),
      })
      showToast('Location stock assigned!', 'success')
      setAssignModalOpen(false)
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Assignment failed', 'error')
    }
  }

  const handleTransferStock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!trProdId || !trFromId || !trToId || !trReason.trim()) return
    if (trFromId === trToId) {
      showToast('Source and destination locations must differ', 'error')
      return
    }
    const ok = await confirm({
      title: 'Confirm Stock Transfer?',
      message: `Transfer ${Math.max(Math.floor(Number(trQty || 1)), 1)} unit(s) between storage locations?`,
      confirmLabel: 'Confirm Transfer',
      tone: 'warning',
    })
    if (!ok) return
    setTransferring(true)
    try {
      await apiPost('/api/stock/transfer', {
        product_id: trProdId,
        from_location_id: trFromId,
        to_location_id: trToId,
        quantity: Math.max(Math.floor(Number(trQty || 1)), 1),
        reason: trReason.trim(),
      })
      showToast('Stock transferred cleanly (total shop stock unchanged).', 'success')
      setTransferModalOpen(false)
      setTrReason('')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Transfer failed', 'error')
    } finally {
      setTransferring(false)
    }
  }

  const handleRegisterImei = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!imeiProdId || !imei1.trim()) return
    const ok = await confirm({
      title: 'Register IMEI Unit?',
      message: `Register IMEI "${imei1.trim()}" in inventory?`,
      confirmLabel: 'Register IMEI',
      tone: 'primary',
    })
    if (!ok) return
    setSavingImei(true)
    try {
      const prod = products.find((p) => p.id === imeiProdId)
      await apiPost('/api/imeis', {
        product_id: imeiProdId,
        imei_1: imei1.trim(),
        imei_2: imei2.trim(),
        serial_number: imeiSerial.trim(),
        location_id: imeiLocId || null,
        purchase_price: prod?.purchase_price ?? 0,
        selling_price: prod?.selling_price ?? 0,
        warranty_months: prod?.warranty_months ?? 12,
      })
      showToast(`IMEI ${imei1.trim()} registered!`, 'success')
      setImeiModalOpen(false)
      setImei1('')
      setImei2('')
      setImeiSerial('')
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'IMEI registration failed', 'error')
    } finally {
      setSavingImei(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={mode === 'adjustment' ? 'Stock Adjustment' : 'Stock, Locations & IMEI Management'}
        subtitle={
          mode === 'adjustment'
            ? 'Adjust stock counts with a live Before → After preview and audit reason'
            : 'Manage inventory, inter-location transfers, serialized IMEI units, and audit movements'
        }
        backTo={mode === 'adjustment' ? '/stock' : '/'}
        breadcrumbs={
          mode === 'adjustment'
            ? [{ label: 'Stock Management', to: '/stock' }, { label: 'Stock Adjustment' }]
            : [{ label: 'Stock Management' }]
        }
      />

      {mode === 'adjustment' && (
        <PixelCard className="p-4 sm:p-5 space-y-4 border-[#0b57d0]/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--pixel-text)]">Quick Stock Adjustment</h2>
              <p className="text-xs text-[var(--pixel-text-muted)]">
                Add stock, reduce damaged units, or set the exact physical shelf count.
              </p>
            </div>
            {activeAdjustProduct && (
              <PixelBadge tone="blue">
                Current: {activeAdjustProduct.quantity} → New:{' '}
                {adjustType === 'set_exact'
                  ? Math.max(Math.floor(Number(adjustQty || 0)), 0)
                  : adjustType === 'adjustment_in'
                    ? activeAdjustProduct.quantity + Math.max(Math.floor(Number(adjustQty || 0)), 0)
                    : Math.max(activeAdjustProduct.quantity - Math.max(Math.floor(Number(adjustQty || 0)), 0), 0)}
              </PixelBadge>
            )}
          </div>
          <form onSubmit={(e) => handleAdjustSubmit(e, true)} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <SearchableSelect
              label="Select Product *"
              value={quickProdId}
              onChange={(val) => setQuickProdId(val)}
              placeholder="Choose product…"
              searchPlaceholder="Search product or SKU…"
              options={products.map((p) => ({
                value: p.id,
                label: p.name,
                sublabel: `${p.sku} • Stock: ${p.quantity}`,
              }))}
            />
            <PixelSelect
              label="Adjustment Mode"
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value as 'adjustment_in' | 'adjustment_out' | 'set_exact')}
            >
              <option value="adjustment_in">Add Stock (+)</option>
              <option value="adjustment_out">Reduce Stock (-)</option>
              <option value="set_exact">Set Exact Count (=)</option>
            </PixelSelect>
            <PixelInput
              label={adjustType === 'set_exact' ? 'New Physical Count *' : 'Quantity *'}
              type="number"
              min={adjustType === 'set_exact' ? '0' : '1'}
              step="1"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
            <PixelInput
              label="Audit Reason *"
              placeholder="Physical count / Damaged / Opening fix"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              required
            />
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <PixelButton type="submit" loading={submitting}>
                <ArrowDownUp className="h-4 w-4" />
                Save Stock Adjustment
              </PixelButton>
            </div>
          </form>
        </PixelCard>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full overflow-x-auto no-scrollbar sm:w-auto">
          <div className="inline-flex whitespace-nowrap rounded-full border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-1 gap-1">
            <button
              type="button"
              onClick={() => setTab('inventory')}
              className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                tab === 'inventory' ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'text-[var(--pixel-text-muted)]'
              }`}
            >
              Current Stock ({products.length})
            </button>
            {isFeatureEnabled('stock_locations') && (
              <button
                type="button"
                onClick={() => setTab('locations')}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                  tab === 'locations' ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'text-[var(--pixel-text-muted)]'
                }`}
              >
                Locations &amp; Transfers ({locations.length})
              </button>
            )}
            {isFeatureEnabled('imei_tracking') && (
              <button
                type="button"
                onClick={() => setTab('imeis')}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                  tab === 'imeis' ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'text-[var(--pixel-text-muted)]'
                }`}
              >
                IMEI &amp; Serials ({imeis.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('movements')}
              className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                tab === 'movements' ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'text-[var(--pixel-text-muted)]'
              }`}
            >
              Movements ({movements.length})
            </button>
          </div>
        </div>

        {tab === 'inventory' && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setStockFilter('all')}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                stockFilter === 'all' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-[var(--pixel-surface-container)] text-[var(--pixel-text-muted)]'
              }`}
            >
              All ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('low')}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                stockFilter === 'low' ? 'bg-amber-600 text-white' : 'bg-[#fef7e0] text-[#b06000] dark:bg-amber-950/70 dark:text-amber-300'
              }`}
            >
              <AlertTriangle className="h-3 w-3" />
              Low ({lowCount})
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('out')}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                stockFilter === 'out' ? 'bg-rose-600 text-white' : 'bg-[#fce8e6] text-[#c5221f] dark:bg-rose-950/70 dark:text-rose-300'
              }`}
            >
              Out ({outCount})
            </button>
          </div>
        )}
      </div>

      {tab === 'inventory' && (
        <>
          <PixelCard className="p-3">
            <PixelInput
              placeholder="Filter stock by name, brand, SKU, IMEI, barcode…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
          </PixelCard>

          <PixelCard className="overflow-hidden">
            {/* Compact Mobile Cards */}
            <div className="divide-y divide-[var(--pixel-border)] sm:hidden">
              {loading ? (
                <div className="px-4 py-8 text-center text-xs text-[var(--pixel-text-muted)]">
                  Loading inventory…
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[var(--pixel-text-muted)]">
                  No products match this filter.
                </div>
              ) : (
                paginatedProducts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2.5 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--pixel-text)]">{p.name}</p>
                      <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                        {p.brand} {p.sku ? `• ${p.sku}` : ''}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <PixelBadge tone={p.quantity === 0 ? 'red' : p.quantity <= p.min_stock_level ? 'amber' : 'green'}>
                          Qty: {p.quantity}
                        </PixelBadge>
                        <span className="font-medium text-[var(--pixel-text)]">{formatINR(p.selling_price)}</span>
                        <span className="text-[var(--pixel-text-muted)]">Val: {formatINR(p.purchase_price * p.quantity)}</span>
                      </div>
                    </div>
                    <PixelButton
                      size="sm"
                      variant="tonal"
                      onClick={() => {
                        setAdjustTarget(p)
                        setAdjustType('adjustment_in')
                        setAdjustQty('1')
                        setAdjustReason('')
                      }}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Adjust
                    </PixelButton>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] text-xs uppercase text-[var(--pixel-text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">SKU / Barcode</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-4 py-3 text-right">Min</th>
                    <th className="px-4 py-3 text-right">Cost</th>
                    <th className="px-4 py-3 text-right">Selling</th>
                    <th className="px-4 py-3 text-right">Stock Value</th>
                    <th className="px-4 py-3 text-right">Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pixel-border)]">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-[var(--pixel-text-muted)]">
                        Loading inventory…
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-[var(--pixel-text-muted)]">
                        No products match this filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-[var(--pixel-surface-container)]/50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-[var(--pixel-text)]">{p.name}</p>
                          <p className="text-xs text-[var(--pixel-text-muted)]">
                            {p.brand} {p.has_variants ? '• Multi-Variant' : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-[var(--pixel-text-muted)]">
                          <div>{p.sku}</div>
                          {p.barcode && <div>{p.barcode}</div>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <PixelBadge tone={p.quantity === 0 ? 'red' : p.quantity <= p.min_stock_level ? 'amber' : 'green'}>
                            {p.quantity}
                          </PixelBadge>
                        </td>
                        <td className="px-4 py-3 text-right text-[var(--pixel-text-muted)]">{p.min_stock_level}</td>
                        <td className="px-4 py-3 text-right">{formatINR(p.purchase_price)}</td>
                        <td className="px-4 py-3 text-right font-semibold">{formatINR(p.selling_price)}</td>
                        <td className="px-4 py-3 text-right font-semibold">{formatINR(p.purchase_price * p.quantity)}</td>
                        <td className="px-4 py-3 text-right">
                          <PixelButton
                            size="sm"
                            variant="tonal"
                            onClick={() => {
                              setAdjustTarget(p)
                              setAdjustType('adjustment_in')
                              setAdjustQty('1')
                              setAdjustReason('')
                            }}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Adjust
                          </PixelButton>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filteredProducts.length}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </PixelCard>
        </>
      )}

      {tab === 'locations' && (
        <div className="space-y-5">
          <div className="flex flex-wrap justify-end gap-2">
            <PixelButton variant="secondary" onClick={() => setAssignModalOpen(true)}>
              <MapPin className="h-4 w-4" />
              Assign Location Stock
            </PixelButton>
            <PixelButton onClick={() => setTransferModalOpen(true)}>
              <ArrowLeftRight className="h-4 w-4" />
              Transfer Between Locations
            </PixelButton>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <PixelCard className="p-5 space-y-4">
              <h2 className="text-base font-extrabold">Shop Storage Locations</h2>
              <form onSubmit={handleAddLocation} className="space-y-2.5">
                <PixelInput placeholder="New location (e.g. Showcase 3)" value={newLocName} onChange={(e) => setNewLocName(e.target.value)} required />
                <div className="flex gap-2">
                  <PixelInput placeholder="Code (e.g. SHW-3)" value={newLocCode} onChange={(e) => setNewLocCode(e.target.value)} />
                  <PixelButton type="submit" size="sm">
                    <Plus className="h-4 w-4" />
                    Add
                  </PixelButton>
                </div>
              </form>
              <div className="divide-y divide-[var(--pixel-border)] text-xs">
                {locations.map((loc) => (
                  <div key={loc.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-bold text-sm">{loc.name}</p>
                      <p className="text-[var(--pixel-text-muted)]">{loc.code || '—'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleLocation(loc)}
                      className="cursor-pointer"
                    >
                      <PixelBadge tone={loc.is_active ? 'green' : 'neutral'}>
                        {loc.is_active ? 'Active' : 'Inactive'}
                      </PixelBadge>
                    </button>
                  </div>
                ))}
              </div>
            </PixelCard>

            <PixelCard className="p-5 space-y-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold">Location-Wise Inventory</h2>
                <PixelSelect value={locFilterId} onChange={(e) => setLocFilterId(e.target.value)} className="w-48">
                  <option value="all">All Locations</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </PixelSelect>
              </div>
              {filteredLocationStock.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--pixel-text-muted)]">
                  No location stock assigned yet. Use "Assign Location Stock" to map shelves &amp; counters.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--pixel-border)] uppercase text-[var(--pixel-text-muted)]">
                      <tr>
                        <th className="py-2.5">Location</th>
                        <th className="py-2.5">Product / Variant</th>
                        <th className="py-2.5 text-right">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pixel-border)]">
                      {paginatedLocationStock.map((ls) => (
                        <tr key={ls.id}>
                          <td className="py-2.5 font-bold">{ls.stock_locations?.name || 'Location'}</td>
                          <td className="py-2.5">
                            {ls.products?.name} {ls.product_variants ? `(${ls.product_variants.variant_name})` : ''}
                          </td>
                          <td className="py-2.5 text-right font-extrabold">{ls.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <PaginationBar
                    page={locPage}
                    totalPages={Math.max(1, Math.ceil(filteredLocationStock.length / pageSize))}
                    totalItems={filteredLocationStock.length}
                    pageSize={pageSize}
                    onPageChange={setLocPage}
                  />
                </div>
              )}

              {transfers.length > 0 && (
                <div className="pt-3 border-t border-[var(--pixel-border)] space-y-2">
                  <h3 className="text-sm font-extrabold">Recent Inter-Location Transfers</h3>
                  <div className="space-y-1.5 text-xs max-h-48 overflow-y-auto">
                    {transfers.map((tr) => (
                      <div key={tr.id} className="flex items-center justify-between rounded-xl bg-[var(--pixel-surface-container)] px-3 py-2">
                        <div>
                          <span className="font-bold">{tr.products?.name}</span> • {tr.from_location?.name} → {tr.to_location?.name} ({tr.reason})
                        </div>
                        <PixelBadge tone="blue">{tr.quantity} qty</PixelBadge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </PixelCard>
          </div>
        </div>
      )}

      {tab === 'imeis' && (
        <div className="space-y-4">
          <PixelCard className="p-4 flex flex-wrap gap-3 items-center justify-between">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
              <PixelInput
                placeholder="Search IMEI 1, IMEI 2, Serial #, Model, Customer…"
                value={imeiSearch}
                onChange={(e) => setImeiSearch(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
              />
              <PixelSelect value={imeiStatusFilter} onChange={(e) => setImeiStatusFilter(e.target.value)}>
                <option value="all">All IMEI Status</option>
                <option value="available">Available in Shop</option>
                <option value="sold">Sold</option>
                <option value="returned">Returned</option>
                <option value="damaged">Damaged</option>
              </PixelSelect>
            </div>
            <PixelButton onClick={() => setImeiModalOpen(true)}>
              <Smartphone className="h-4 w-4" />
              Register IMEI Unit
            </PixelButton>
          </PixelCard>

          <PixelCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] uppercase text-[var(--pixel-text-muted)]">
                  <tr>
                    <th className="px-4 py-3">IMEI 1 / IMEI 2 / S/N</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pixel-border)]">
                  {filteredImeis.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-[var(--pixel-text-muted)]">
                        No IMEI records found.
                      </td>
                    </tr>
                  ) : (
                    paginatedImeis.map((im) => (
                      <tr key={im.id}>
                        <td className="px-4 py-3">
                          <p className="font-bold text-sm">{im.imei_1}</p>
                          {(im.imei_2 || im.serial_number) && (
                            <p className="text-[var(--pixel-text-muted)]">
                              {im.imei_2 ? `IMEI 2: ${im.imei_2} ` : ''}
                              {im.serial_number ? `S/N: ${im.serial_number}` : ''}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold">{im.products?.name || 'Phone'}</td>
                        <td className="px-4 py-3">{im.stock_locations?.name || '—'}</td>
                        <td className="px-4 py-3">{im.customers?.name || 'In Stock'}</td>
                        <td className="px-4 py-3 text-right">
                          <PixelBadge tone={im.status === 'available' ? 'green' : im.status === 'sold' ? 'blue' : 'amber'}>
                            {im.status}
                          </PixelBadge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={imeiPage}
              totalPages={Math.max(1, Math.ceil(filteredImeis.length / pageSize))}
              totalItems={filteredImeis.length}
              pageSize={pageSize}
              onPageChange={setImeiPage}
            />
          </PixelCard>
        </div>
      )}

      {tab === 'movements' && (
        <div className="space-y-4">
          <PixelCard className="p-4">
            <PixelInput
              placeholder="Search stock movements by product name, type, or reason..."
              value={moveSearch}
              onChange={(e) => setMoveSearch(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
          </PixelCard>
          <PixelCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] text-xs uppercase text-[var(--pixel-text-muted)]">
                  <tr>
                    <th className="px-4 py-3.5">Date &amp; Time (IST)</th>
                    <th className="px-4 py-3.5">Product</th>
                    <th className="px-4 py-3.5">Type</th>
                    <th className="px-4 py-3.5 text-right">Change</th>
                    <th className="px-4 py-3.5 text-right">Before → After</th>
                    <th className="px-4 py-3.5">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pixel-border)]">
                  {paginatedMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 text-xs text-[var(--pixel-text-muted)]">{formatISTDateTime(m.created_at)}</td>
                      <td className="px-4 py-3 font-bold text-[var(--pixel-text)]">
                        {m.products?.name || 'Product'}
                      </td>
                      <td className="px-4 py-3">
                        <PixelBadge tone={m.quantity_change >= 0 ? 'green' : 'amber'}>
                          {m.movement_type.replace('_', ' ')}
                        </PixelBadge>
                      </td>
                      <td className={`px-4 py-3 text-right font-bold ${m.quantity_change >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-[var(--pixel-text-muted)]">
                        {m.quantity_before} → {m.quantity_after}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--pixel-text-muted)]">
                        <div>{m.reason}</div>
                        <CreatorTag name={m.created_by_name} show={isFeatureEnabled('show_creator_name')} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={movePage}
              totalPages={Math.max(1, Math.ceil(filteredMovements.length / pageSize))}
              totalItems={filteredMovements.length}
              pageSize={pageSize}
              onPageChange={setMovePage}
            />
          </PixelCard>
        </div>
      )}

      {/* Adjust Stock Modal */}
      <PixelModal
        open={Boolean(adjustTarget)}
        onClose={closeAdjustModal}
        title={`Adjust Stock: ${adjustTarget?.name || ''}`}
        subtitle={`Current available stock: ${adjustTarget?.quantity ?? 0} units.`}
      >
        <form onSubmit={(e) => handleAdjustSubmit(e, false)} className="space-y-4">
          <PixelSelect
            label="Adjustment Mode"
            value={adjustType}
            onChange={(e) => setAdjustType(e.target.value as 'adjustment_in' | 'adjustment_out' | 'set_exact')}
          >
            <option value="adjustment_in">Add Stock (+)</option>
            <option value="adjustment_out">Reduce Stock (-)</option>
            <option value="set_exact">Set Exact Count (=)</option>
          </PixelSelect>
          <PixelInput
            label={adjustType === 'set_exact' ? 'New Physical Count *' : 'Quantity *'}
            type="number"
            min={adjustType === 'set_exact' ? '0' : '1'}
            step="1"
            value={adjustQty}
            onChange={(e) => setAdjustQty(e.target.value)}
            required
          />
          {adjustTarget && (
            <p className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa]">
              Preview: {adjustTarget.quantity} →{' '}
              {adjustType === 'set_exact'
                ? Math.max(Math.floor(Number(adjustQty || 0)), 0)
                : adjustType === 'adjustment_in'
                  ? adjustTarget.quantity + Math.max(Math.floor(Number(adjustQty || 0)), 0)
                  : Math.max(adjustTarget.quantity - Math.max(Math.floor(Number(adjustQty || 0)), 0), 0)}{' '}
              units
            </p>
          )}
          <PixelTextarea
            label="Mandatory Audit Reason *"
            rows={3}
            placeholder="e.g. Physical count correction / Damaged / Supplier bonus"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={closeAdjustModal}>Cancel</PixelButton>
            <PixelButton type="submit" loading={submitting}>
              <ArrowDownUp className="h-4 w-4" />
              Apply Adjustment
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* Assign Location Stock Modal */}
      <PixelModal open={assignModalOpen} onClose={() => setAssignModalOpen(false)} title="Assign Stock to Location">
        <form onSubmit={handleAssignLocationStock} className="space-y-4">
          <PixelSelect label="Product *" value={assignProdId} onChange={(e) => setAssignProdId(e.target.value)} required>
            <option value="">Choose product…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name} (Total: {p.quantity})</option>
            ))}
          </PixelSelect>
          <PixelSelect label="Location *" value={assignLocId} onChange={(e) => setAssignLocId(e.target.value)} required>
            <option value="">Choose location…</option>
            {locations.filter((l) => l.is_active).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </PixelSelect>
          <PixelInput label="Quantity at Location *" type="number" min="0" value={assignQty} onChange={(e) => setAssignQty(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setAssignModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit">Save Location Qty</PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* Inter-Location Stock Transfer Modal */}
      <PixelModal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        title="Transfer Stock Between Locations"
        subtitle="Moves stock internally without changing total shop inventory."
      >
        <form onSubmit={handleTransferStock} className="space-y-4">
          <PixelSelect label="Product *" value={trProdId} onChange={(e) => setTrProdId(e.target.value)} required>
            <option value="">Select product…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </PixelSelect>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <PixelSelect label="From Location *" value={trFromId} onChange={(e) => setTrFromId(e.target.value)} required>
              <option value="">Source…</option>
              {locations.filter((l) => l.is_active).map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </PixelSelect>
            <PixelSelect label="To Location *" value={trToId} onChange={(e) => setTrToId(e.target.value)} required>
              <option value="">Destination…</option>
              {locations.filter((l) => l.is_active).map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </PixelSelect>
          </div>
          <PixelInput label="Quantity *" type="number" min="1" value={trQty} onChange={(e) => setTrQty(e.target.value)} required />
          <PixelInput label="Transfer Reason *" placeholder="e.g. Move from Back Storage to Counter 1 display" value={trReason} onChange={(e) => setTrReason(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setTransferModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={transferring}>Transfer Stock</PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* Register IMEI Modal */}
      <PixelModal open={imeiModalOpen} onClose={() => setImeiModalOpen(false)} title="Register IMEI / Serial Number">
        <form onSubmit={handleRegisterImei} className="space-y-4">
          <PixelSelect label="Phone / Device *" value={imeiProdId} onChange={(e) => setImeiProdId(e.target.value)} required>
            <option value="">Select smartphone / device…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
            ))}
          </PixelSelect>
          <PixelInput label="Primary IMEI 1 *" placeholder="15-digit IMEI 1" value={imei1} onChange={(e) => setImei1(e.target.value)} required />
          <PixelInput label="Secondary IMEI 2 (Optional)" placeholder="Dual SIM IMEI 2" value={imei2} onChange={(e) => setImei2(e.target.value)} />
          <PixelInput label="Serial Number (Optional)" placeholder="Manufacturer S/N" value={imeiSerial} onChange={(e) => setImeiSerial(e.target.value)} />
          <PixelSelect label="Storage Location" value={imeiLocId} onChange={(e) => setImeiLocId(e.target.value)}>
            <option value="">Unassigned</option>
            {locations.filter((l) => l.is_active).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </PixelSelect>
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setImeiModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={savingImei}>Register IMEI</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
