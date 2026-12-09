import React, { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, ClipboardList, Copy, History, Plus, RotateCcw, Search, Trash2 } from 'lucide-react'
import { apiDelete, apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useAuth } from '../context/AuthContext'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatISTDateTime } from '../lib/format'
import type { ShopOrder } from '../types/database'
import { CreatorTag, PaginationBar, PixelBadge, PixelButton, PixelInput, PixelModal, PixelTextarea } from './ui/PixelComponents'

function SwipeOrderCard({
  order,
  showCreator,
  onMarkOrdered,
  onOpenDetail,
}: {
  order: ShopOrder
  showCreator: boolean
  onMarkOrdered: (order: ShopOrder) => void
  onOpenDetail: (order: ShopOrder) => void
}) {
  const [startX, setStartX] = useState<number | null>(null)
  const [offsetX, setOffsetX] = useState(0)

  const handleTouchStart = (e: React.TouchEvent) => {
    setStartX(e.touches[0]?.clientX ?? null)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startX === null) return
    const dx = (e.touches[0]?.clientX ?? startX) - startX
    if (dx > 0) {
      setOffsetX(Math.min(dx, 120))
    }
  }

  const handleTouchEnd = () => {
    if (offsetX >= 75) {
      onMarkOrdered(order)
    }
    setStartX(null)
    setOffsetX(0)
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-[var(--pixel-border)] bg-emerald-600/15">
      <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
        <Check className="h-4 w-4" />
        <span>Swipe to Mark Ordered</span>
      </div>
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={() => onOpenDetail(order)}
        style={{ transform: `translateX(${offsetX}px)` }}
        className="relative flex items-center justify-between gap-2.5 bg-[var(--pixel-surface)] p-3 transition-transform duration-150 cursor-pointer hover:bg-[var(--pixel-surface-container)]/50"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-[var(--pixel-text)]">
              {order.item_name}
            </p>
            <PixelBadge tone="amber">Qty: {order.quantity}</PixelBadge>
            <CreatorTag name={order.created_by_name} show={showCreator} />
          </div>
          <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
            {order.customer_name || 'Customer request'}
            {order.customer_phone ? ` • ${order.customer_phone}` : ''}
            {order.notes ? ` — ${order.notes}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onMarkOrdered(order)
          }}
          className="inline-flex h-8.5 shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer"
        >
          <Check className="h-3.5 w-3.5" />
          Ordered
        </button>
      </div>
    </div>
  )
}

export function HomeOrdersSection() {
  const { userName } = useAuth()
  const { health, isOnline, syncTick, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()

  const [pendingOrders, setPendingOrders] = useState<ShopOrder[]>(
    () => readCache<{ orders?: ShopOrder[] }>('shop_orders')?.orders || []
  )
  const [historyOrders, setHistoryOrders] = useState<ShopOrder[]>(() => {
    const cached = readCache<{ history?: ShopOrder[] }>('shop_orders')?.history || []
    const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000
    return cached.filter((h) => !h.ordered_at || new Date(h.ordered_at).getTime() >= cutoffMs)
  })
  const [migrationRequired, setMigrationRequired] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [detailOrder, setDetailOrder] = useState<ShopOrder | null>(null)
  const [copiedPendingList, setCopiedPendingList] = useState(false)
  const [orderSearch, setOrderSearch] = useState('')
  const [orderPage, setOrderPage] = useState(1)
  const orderPageSize = 5

  const [itemName, setItemName] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const loadOrders = useCallback(async () => {
    if (!health.ok && isOnline) return
    try {
      const { data } = await apiGetWithCache<{
        orders: ShopOrder[]
        history: ShopOrder[]
        migrationRequired?: boolean
      }>('shop_orders', '/api/orders')
      const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000
      setPendingOrders(data.orders || [])
      setHistoryOrders(
        (data.history || []).filter(
          (h) => !h.ordered_at || new Date(h.ordered_at).getTime() >= cutoffMs
        )
      )
      setMigrationRequired(Boolean(data.migrationRequired))
    } catch {
      // ignore when offline without cache
    }
  }, [health.ok, isOnline])

  useEffect(() => {
    loadOrders()
  }, [loadOrders, syncTick])

  const handleAddOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!itemName.trim() || saving) return
    const ok = await confirm({
      title: 'Add New Order?',
      message: `Add "${itemName.trim()}" (Qty: ${Math.max(Math.floor(Number(quantity || 1)), 1)}) to active Orders & To-Do list?`,
      confirmLabel: 'Add Order',
      tone: 'primary',
    })
    if (!ok) return
    setSaving(true)
    try {
      const { order } = await apiPost<{ order: ShopOrder }>('/api/orders', {
        item_name: itemName.trim(),
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        quantity: Math.max(Math.floor(Number(quantity || 1)), 1),
        notes: notes.trim(),
        created_by_name: userName || undefined,
      })
      setPendingOrders((prev) => [order, ...prev])
      setItemName('')
      setCustomerName('')
      setCustomerPhone('')
      setQuantity('1')
      setNotes('')
      setAddOpen(false)
      showToast(`Order "${order.item_name}" added`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save order', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (order: ShopOrder, nextStatus: 'ordered' | 'pending') => {
    const ok = await confirm({
      title: nextStatus === 'ordered' ? 'Mark Order as Ordered?' : 'Move Back to Pending?',
      message:
        nextStatus === 'ordered'
          ? `Mark "${order.item_name}" as Ordered? It will move into 7-day Order History.`
          : `Move "${order.item_name}" back to Active Pending Orders?`,
      confirmLabel: nextStatus === 'ordered' ? 'Mark Ordered' : 'Move to Pending',
      tone: 'warning',
    })
    if (!ok) return
    try {
      const { order: updated } = await apiPatch<{ order: ShopOrder }>(`/api/orders/${order.id}`, {
        status: nextStatus,
      })
      if (nextStatus === 'ordered') {
        setPendingOrders((prev) => prev.filter((o) => o.id !== order.id))
        setHistoryOrders((prev) => [updated, ...prev])
        showToast(`"${order.item_name}" marked as Ordered`, 'success')
      } else {
        setHistoryOrders((prev) => prev.filter((o) => o.id !== order.id))
        setPendingOrders((prev) => [updated, ...prev])
        showToast(`"${order.item_name}" moved back to Pending`, 'info')
      }
      if (detailOrder?.id === order.id) setDetailOrder(updated)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update order status', 'error')
    }
  }

  const handleDeleteOrder = async (order: ShopOrder) => {
    const ok = await confirm({
      title: 'Delete Order?',
      message: `Warning: Permanently delete order "${order.item_name}"?`,
      confirmLabel: 'Delete Order',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiDelete(`/api/orders/${order.id}`)
      setPendingOrders((prev) => prev.filter((o) => o.id !== order.id))
      setHistoryOrders((prev) => prev.filter((o) => o.id !== order.id))
      setDetailOrder(null)
      showToast(`Order "${order.item_name}" removed`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete order', 'error')
    }
  }

  const uncompletedOrders = pendingOrders.filter((o) => o.status !== 'ordered')
  const orderQuery = orderSearch.trim().toLowerCase()
  const filteredPendingOrders = !orderQuery
    ? pendingOrders
    : pendingOrders.filter(
        (o) =>
          o.item_name.toLowerCase().includes(orderQuery) ||
          (o.customer_name || '').toLowerCase().includes(orderQuery) ||
          (o.customer_phone || '').toLowerCase().includes(orderQuery) ||
          (o.notes || '').toLowerCase().includes(orderQuery)
      )
  const totalOrderPages = Math.max(1, Math.ceil(filteredPendingOrders.length / orderPageSize))
  const safeOrderPage = Math.min(orderPage, totalOrderPages)
  const paginatedPendingOrders = filteredPendingOrders.slice(
    (safeOrderPage - 1) * orderPageSize,
    safeOrderPage * orderPageSize
  )

  const handleCopyPendingNames = async () => {
    const names = uncompletedOrders
      .map((o) => String(o.item_name || '').trim())
      .filter((name) => name.length > 0)
    if (names.length === 0) {
      showToast('No uncompleted orders to copy', 'info')
      return
    }
    const numberedList = names.map((name, idx) => `${idx + 1}. ${name}`).join('\n')
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(numberedList)
      } else {
        const textarea = document.createElement('textarea')
        textarea.value = numberedList
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        document.body.removeChild(textarea)
      }
      setCopiedPendingList(true)
      window.setTimeout(() => setCopiedPendingList(false), 2000)
      showToast(`Copied ${names.length} uncompleted product name${names.length === 1 ? '' : 's'}!`, 'success')
    } catch {
      showToast('Could not copy to clipboard', 'error')
    }
  }

  return (
    <section aria-label="Customer Orders & Stock Requests" className="space-y-3 rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#d3e3fd] text-[#041e49] dark:bg-[#004a77] dark:text-[#c2e7ff]">
            <ClipboardList className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--pixel-text)]">
              Orders &amp; To-Do ({pendingOrders.length})
            </h2>
            <p className="text-[11px] text-[var(--pixel-text-muted)]">
              Track customer requests &amp; restock needs • Swipe right to mark ordered
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PixelButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={uncompletedOrders.length === 0}
            onClick={handleCopyPendingNames}
            title="Copy uncompleted product names as a numbered list"
          >
            {copiedPendingList ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedPendingList ? 'Copied' : 'Copy List'}
          </PixelButton>
          <PixelButton size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Order
          </PixelButton>
        </div>
      </div>

      {migrationRequired && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          Database setup needed: run <code className="font-mono">supabase/migrations/0007_audit_fixes_and_orders.sql</code> in Supabase SQL Editor to persist Orders.
        </p>
      )}

      {pendingOrders.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--pixel-border)] py-3 text-center text-xs text-[var(--pixel-text-muted)]">
          No pending orders right now. Tap &ldquo;Add Order&rdquo; for customer requests or spare part needs.
        </p>
      ) : (
        <div className="space-y-2.5">
          {pendingOrders.length > 3 && (
            <PixelInput
              placeholder="Search pending orders by item or customer..."
              value={orderSearch}
              onChange={(e) => {
                setOrderSearch(e.target.value)
                setOrderPage(1)
              }}
              leftIcon={<Search className="h-3.5 w-3.5" />}
            />
          )}
          {filteredPendingOrders.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--pixel-border)] py-3 text-center text-xs text-[var(--pixel-text-muted)]">
              No matching orders found.
            </p>
          ) : (
            <div className="space-y-2">
              {paginatedPendingOrders.map((order) => (
                <SwipeOrderCard
                  key={order.id}
                  order={order}
                  showCreator={showCreator}
                  onMarkOrdered={(o) => handleStatusChange(o, 'ordered')}
                  onOpenDetail={(o) => setDetailOrder(o)}
                />
              ))}
            </div>
          )}
          {filteredPendingOrders.length > orderPageSize && (
            <PaginationBar
              page={safeOrderPage}
              totalPages={totalOrderPages}
              totalItems={filteredPendingOrders.length}
              pageSize={orderPageSize}
              onPageChange={setOrderPage}
            />
          )}
        </div>
      )}

      {/* 7-Day Order History */}
      {historyOrders.length > 0 && (
        <div className="border-t border-[var(--pixel-border)] pt-2.5">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="flex w-full items-center justify-between text-xs font-medium text-[var(--pixel-text-muted)] hover:text-[var(--pixel-text)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" />
              Order History — Last 7 Days ({historyOrders.length})
            </span>
            <ChevronDown className={`h-4 w-4 transition-transform ${showHistory ? 'rotate-180' : ''}`} />
          </button>

          {showHistory && (
            <div className="mt-2 space-y-1.5">
              {historyOrders.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setDetailOrder(h)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--pixel-surface-container)]/70 px-3 py-2 text-left text-xs hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-medium text-[var(--pixel-text)]">
                        {h.item_name} (×{h.quantity})
                      </p>
                      <CreatorTag name={h.created_by_name} show={showCreator} />
                    </div>
                    <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                      {h.customer_name || 'Shop Order'} • Ordered {formatISTDateTime(h.ordered_at || h.updated_at)}
                    </p>
                  </div>
                  <PixelBadge tone="green">Ordered</PixelBadge>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add Order Modal */}
      <PixelModal open={addOpen} onClose={() => setAddOpen(false)} title="Add Order / To-Do Request" maxWidth="max-w-md">
        <form onSubmit={handleAddOrder} className="space-y-3">
          <PixelInput
            label="Product / Item Name *"
            placeholder="e.g. iPhone 15 MagSafe Case or Redmi 13C Display"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelInput
              label="Customer Name"
              placeholder="Optional"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            <PixelInput
              label="Customer Phone"
              placeholder="Optional"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
          </div>
          <PixelInput
            label="Quantity *"
            type="number"
            min="1"
            step="1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
          <PixelTextarea
            label="Notes / Model / Color"
            rows={2}
            placeholder="Color, variant, advance amount, or supplier note…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-1">
            <PixelButton type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" loading={saving}>
              Save Order
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* Order Detail Modal */}
      <PixelModal
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={detailOrder?.item_name || 'Order Details'}
        subtitle={detailOrder ? `Created ${formatISTDateTime(detailOrder.created_at)}` : ''}
      >
        {detailOrder && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[var(--pixel-surface-container)] p-3.5 text-xs">
              <div>
                <p className="text-[var(--pixel-text-muted)]">Status</p>
                <div className="mt-1">
                  <PixelBadge tone={detailOrder.status === 'ordered' ? 'green' : 'amber'}>
                    {detailOrder.status === 'ordered' ? 'Ordered' : 'Pending'}
                  </PixelBadge>
                </div>
              </div>
              <div>
                <p className="text-[var(--pixel-text-muted)]">Quantity</p>
                <p className="mt-1 font-bold text-sm">{detailOrder.quantity}</p>
              </div>
              <div>
                <p className="text-[var(--pixel-text-muted)]">Customer</p>
                <p className="mt-0.5 font-medium">{detailOrder.customer_name || '—'}</p>
              </div>
              <div>
                <p className="text-[var(--pixel-text-muted)]">Phone</p>
                <p className="mt-0.5 font-medium">{detailOrder.customer_phone || '—'}</p>
              </div>
              {showCreator && detailOrder.created_by_name && (
                <div className="col-span-2 pt-0.5">
                  <CreatorTag name={detailOrder.created_by_name} show={showCreator} prefix="Created by" />
                </div>
              )}
            </div>
            {detailOrder.notes && (
              <div className="rounded-xl border border-[var(--pixel-border)] p-3 text-xs">
                <span className="font-semibold">Notes:</span> {detailOrder.notes}
              </div>
            )}
            {detailOrder.ordered_at && (
              <p className="text-[11px] text-[var(--pixel-text-muted)]">
                Marked Ordered on {formatISTDateTime(detailOrder.ordered_at)} (automatically expires from 7-day history after 7 days).
              </p>
            )}
            <div className="flex flex-wrap justify-between gap-2 pt-1">
              <PixelButton size="sm" variant="danger" onClick={() => handleDeleteOrder(detailOrder)}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </PixelButton>
              <div className="flex gap-2">
                {detailOrder.status === 'pending' ? (
                  <PixelButton size="sm" onClick={() => handleStatusChange(detailOrder, 'ordered')}>
                    <Check className="h-3.5 w-3.5" />
                    Mark Ordered
                  </PixelButton>
                ) : (
                  <PixelButton size="sm" variant="tonal" onClick={() => handleStatusChange(detailOrder, 'pending')}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore to Pending
                  </PixelButton>
                )}
              </div>
            </div>
          </div>
        )}
      </PixelModal>
    </section>
  )
}
