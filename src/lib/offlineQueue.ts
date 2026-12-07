/**
 * Safe client-side cache & offline POS bill queue.
 * NEVER stores passwords, tokens, or privileged keys.
 */

const CACHE_PREFIX = 'gm_cache_'
const CART_KEY = 'gm_pos_cart_v1'
const OFFLINE_BILLS_KEY = 'gm_offline_bills_v1'

export interface QueuedOfflineBill {
  idempotency_key: string
  created_at: string
  customer_name: string
  customer_phone: string
  total_amount: number
  item_count: number
  payload: Record<string, unknown>
}

export function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function writeCache<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(value))
  } catch {
    // ignore quota errors
  }
}

export function readSavedCart<T>(): T | null {
  try {
    const raw = localStorage.getItem(CART_KEY)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function writeSavedCart<T>(cartState: T): void {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cartState))
  } catch {
    // ignore
  }
}

export function clearSavedCart(): void {
  try {
    localStorage.removeItem(CART_KEY)
  } catch {
    // ignore
  }
}

export function getQueuedOfflineBills(): QueuedOfflineBill[] {
  try {
    const raw = localStorage.getItem(OFFLINE_BILLS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as QueuedOfflineBill[]) : []
  } catch {
    return []
  }
}

export function enqueueOfflineBill(bill: QueuedOfflineBill): QueuedOfflineBill[] {
  const current = getQueuedOfflineBills()
  // Deduplicate by idempotency_key
  if (current.some((b) => b.idempotency_key === bill.idempotency_key)) {
    return current
  }
  const next = [...current, bill]
  try {
    localStorage.setItem(OFFLINE_BILLS_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
  return next
}

export function removeQueuedOfflineBill(idempotencyKey: string): QueuedOfflineBill[] {
  const next = getQueuedOfflineBills().filter((b) => b.idempotency_key !== idempotencyKey)
  try {
    localStorage.setItem(OFFLINE_BILLS_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
  return next
}
