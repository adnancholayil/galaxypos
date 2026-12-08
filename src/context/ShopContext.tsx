import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { apiGet, apiGetWithCache, apiPatch, apiPost, HttpError, setForbiddenHandler } from '../lib/api'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'
import { useOnlineStatus } from '../lib/hooks'
import {
  getQueuedOfflineBills,
  readCache,
  removeQueuedOfflineBill,
  writeCache,
  type QueuedOfflineBill,
} from '../lib/offlineQueue'
import type {
  AppNotification,
  AppSetting,
  DashboardWidgetSettings,
  FeatureSettings,
  ProductFieldSettings,
  Shop,
  WeeklyBackupSettings,
} from '../types/database'

export const DEFAULT_FEATURE_SETTINGS: FeatureSettings = {
  imei_tracking: true,
  barcode_scanner: true,
  product_variants: true,
  stock_locations: true,
  sales_returns: true,
  product_exchange: true,
  repair_management: true,
  customer_due: true,
  supplier_management: true,
  expense_management: true,
  daily_cash_closing: true,
  profit_reports: true,
  advanced_analytics: true,
  warranty_tracking: true,
  low_stock_alerts: true,
  notifications: true,
  excel_import_export: true,
  backup_restore: true,
  dark_mode: true,
  allow_negative_stock: false,
  show_creator_name: true,
}

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetSettings = {
  show_payment_breakdown: true,
  show_outstanding_dues: true,
  show_recent_purchases: true,
  show_daily_closing: true,
  show_quick_modules: true,
}

export const DEFAULT_PRODUCT_FIELDS: ProductFieldSettings = {
  subcategory: true,
  supplier_id: true,
  default_location_id: true,
  imei_number: true,
  serial_number: true,
  ram_gb: true,
  storage_gb: true,
  color: true,
  tax_rate: true,
  warranty_months: true,
  description: true,
  image_url: true,
  show_cost_in_search: true,
}

export const DEFAULT_WEEKLY_BACKUP: WeeklyBackupSettings = {
  reminder_enabled: true,
  auto_sync_google_sheet: true,
  sheet_layout: 'single_partitioned',
  datasets: ['sales', 'orders', 'products', 'purchases', 'expenses', 'payments'],
  category_ids: [],
  google_sheet_url:
    'https://docs.google.com/spreadsheets/d/1df1Bw8ZuNmJNY9wjHC01tcTqmbEaNPj5IWYbAREosvY/edit?gid=0#gid=0',
  apps_script_webhook_url:
    'https://script.google.com/macros/s/AKfycbx3ny59HtDUcSGxh8hiqcD4eORc_GQDcpU3dXROeflIPEbjKGS372L1h65AgOyQ/exec',
  last_backup_weekend_key: '',
  last_auto_sync_week_key: '',
  last_backup_at: '',
}

interface HealthStatus {
  ok: boolean
  configured: boolean
  message?: string
}

interface ShopContextValue {
  shop: Shop | null
  settings: AppSetting[]
  health: HealthStatus
  accessError: string | null
  notifications: AppNotification[]
  unreadCount: number
  loading: boolean
  isOnline: boolean
  queuedBills: QueuedOfflineBill[]
  syncingOffline: boolean
  syncTick: number
  features: FeatureSettings
  dashboardWidgets: DashboardWidgetSettings
  productFields: ProductFieldSettings
  weeklyBackup: WeeklyBackupSettings
  isFeatureEnabled: (key: keyof FeatureSettings) => boolean
  isFieldEnabled: (key: keyof ProductFieldSettings) => boolean
  refreshShop: () => Promise<void>
  refreshNotifications: () => Promise<void>
  markNotificationRead: (id: string) => Promise<void>
  markAllNotificationsRead: () => Promise<void>
  triggerSyncRefresh: () => void
  syncQueuedBills: () => Promise<void>
  refreshQueueState: () => void
  getSettingValue: <T extends Record<string, unknown>>(key: string, fallback: T) => T
}

const ShopContext = createContext<ShopContextValue | undefined>(undefined)

export function ShopProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth()
  const { showToast } = useToast()
  const isOnline = useOnlineStatus()

  const cachedBootstrap = readCache<{ shop?: Shop; settings?: AppSetting[]; notifications?: AppNotification[] }>('shop')
  const [shop, setShop] = useState<Shop | null>(() => cachedBootstrap?.shop || null)
  const [settings, setSettings] = useState<AppSetting[]>(() => cachedBootstrap?.settings || [])
  const [health, setHealth] = useState<HealthStatus>({ ok: true, configured: true })
  const [accessError, setAccessError] = useState<string | null>(null)
  const [notifications, setNotifications] = useState<AppNotification[]>(
    () => readCache<{ notifications?: AppNotification[] }>('notifications')?.notifications || cachedBootstrap?.notifications || []
  )
  const [queuedBills, setQueuedBills] = useState<QueuedOfflineBill[]>(() => getQueuedOfflineBills())
  const [syncingOffline, setSyncingOffline] = useState(false)
  const [loading, setLoading] = useState(() => !cachedBootstrap?.shop)
  const [syncTick, setSyncTick] = useState(0)

  const refreshQueueState = useCallback(() => {
    setQueuedBills(getQueuedOfflineBills())
  }, [])

  const refreshNotifications = useCallback(async () => {
    if (!session) return
    try {
      const { data } = await apiGetWithCache<{ notifications: AppNotification[] }>(
        'notifications',
        '/api/notifications'
      )
      setNotifications(data.notifications || [])
    } catch {
      // ignore if offline with no cache
    }
  }, [session])

  const refreshShop = useCallback(async () => {
    if (!session) {
      setAccessError(null)
      setLoading(false)
      return
    }
    try {
      const { data } = await apiGetWithCache<{
        shop: Shop
        settings: AppSetting[]
        notifications?: AppNotification[]
      }>('shop', '/api/shop')
      setAccessError(null)
      setHealth({ ok: true, configured: true })
      setShop(data.shop)
      setSettings(data.settings || [])
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications)
        writeCache('notifications', { notifications: data.notifications })
      } else {
        await refreshNotifications()
      }
    } catch (err) {
      if (err instanceof HttpError && err.status === 403) {
        setAccessError(err.message)
        setHealth({ ok: false, configured: true, message: err.message })
      } else if (isOnline) {
        try {
          const h = await apiGet<HealthStatus>('/api/health')
          setHealth(h)
        } catch {
          setHealth({
            ok: false,
            configured: false,
            message: err instanceof Error ? err.message : 'Unable to reach POS API server',
          })
        }
      }
    } finally {
      setLoading(false)
    }
  }, [session, isOnline, refreshNotifications])

  useEffect(() => {
    setForbiddenHandler((msg) => {
      setAccessError(msg)
      setHealth({ ok: false, configured: true, message: msg })
    })
  }, [])

  useEffect(() => {
    refreshShop()
  }, [refreshShop])

  const triggerSyncRefresh = useCallback(() => {
    setSyncTick((prev) => prev + 1)
    refreshNotifications()
  }, [refreshNotifications])

  const syncQueuedBills = useCallback(async () => {
    if (!session || !isOnline || syncingOffline) return
    const queue = getQueuedOfflineBills()
    if (queue.length === 0) return

    setSyncingOffline(true)
    let syncedCount = 0
    let failedCount = 0
    try {
      for (const bill of queue) {
        try {
          await apiPost('/api/sales', bill.payload)
          removeQueuedOfflineBill(bill.idempotency_key)
          syncedCount++
        } catch {
          failedCount++
        }
      }
      refreshQueueState()
      if (syncedCount > 0) {
        showToast(`Synced ${syncedCount} offline bill(s) to Supabase!`, 'success')
        triggerSyncRefresh()
      }
      if (failedCount > 0) {
        showToast(`${failedCount} queued bill(s) could not sync yet. Check stock or retry.`, 'warning')
      }
    } finally {
      setSyncingOffline(false)
    }
  }, [session, isOnline, syncingOffline, refreshQueueState, showToast, triggerSyncRefresh])

  // Auto-sync queued bills whenever connectivity returns
  useEffect(() => {
    if (isOnline && session && getQueuedOfflineBills().length > 0) {
      syncQueuedBills()
    }
  }, [isOnline, session, syncQueuedBills])

  const markNotificationRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
    if (!isOnline) return
    await apiPatch(`/api/notifications/${id}/read`, {}).catch(() => {})
  }

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    if (!isOnline) return
    await apiPost('/api/notifications/read-all', {}).catch(() => {})
  }

  const getSettingValue = useCallback(
    <T extends Record<string, unknown>>(key: string, fallback: T): T => {
      const found = settings.find((s) => s.key === key)
      if (!found || !found.value) return fallback
      return { ...fallback, ...(found.value as T) }
    },
    [settings]
  )

  const features = useMemo(
    () =>
      getSettingValue<FeatureSettings & Record<string, unknown>>(
        'features',
        DEFAULT_FEATURE_SETTINGS as unknown as FeatureSettings & Record<string, unknown>
      ),
    [getSettingValue]
  )
  const dashboardWidgets = useMemo(
    () =>
      getSettingValue<DashboardWidgetSettings & Record<string, unknown>>(
        'dashboard_widgets',
        DEFAULT_DASHBOARD_WIDGETS as unknown as DashboardWidgetSettings & Record<string, unknown>
      ),
    [getSettingValue]
  )
  const productFields = useMemo(
    () =>
      getSettingValue<ProductFieldSettings & Record<string, unknown>>(
        'product_fields',
        DEFAULT_PRODUCT_FIELDS as unknown as ProductFieldSettings & Record<string, unknown>
      ),
    [getSettingValue]
  )
  const weeklyBackup = useMemo<WeeklyBackupSettings>(() => {
    const raw = getSettingValue<WeeklyBackupSettings & Record<string, unknown>>(
      'weekly_backup',
      DEFAULT_WEEKLY_BACKUP as unknown as WeeklyBackupSettings & Record<string, unknown>
    )
    return {
      ...raw,
      google_sheet_url:
        String(raw.google_sheet_url || '').trim() || DEFAULT_WEEKLY_BACKUP.google_sheet_url,
      apps_script_webhook_url:
        String(raw.apps_script_webhook_url || '').trim() ||
        DEFAULT_WEEKLY_BACKUP.apps_script_webhook_url,
    }
  }, [getSettingValue])
  const isFeatureEnabled = useCallback(
    (key: keyof FeatureSettings) => Boolean(features[key]),
    [features]
  )
  const isFieldEnabled = useCallback(
    (key: keyof ProductFieldSettings) => Boolean(productFields[key]),
    [productFields]
  )

  const unreadCount = notifications.filter((n) => !n.is_read).length

  return (
    <ShopContext.Provider
      value={{
        shop,
        settings,
        health,
        accessError,
        notifications,
        unreadCount,
        loading,
        isOnline,
        queuedBills,
        syncingOffline,
        syncTick,
        features,
        dashboardWidgets,
        productFields,
        weeklyBackup,
        isFeatureEnabled,
        isFieldEnabled,
        refreshShop,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        triggerSyncRefresh,
        syncQueuedBills,
        refreshQueueState,
        getSettingValue,
      }}
    >
      {children}
    </ShopContext.Provider>
  )
}

export function useShop() {
  const ctx = useContext(ShopContext)
  if (!ctx) throw new Error('useShop must be used inside ShopProvider')
  return ctx
}
