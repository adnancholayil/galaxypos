import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderKanban,
  KeyRound,
  LayoutGrid,
  ListChecks,
  Plus,
  Save,
  Sliders,
  Smartphone,
  Store,
  Trash2,
} from 'lucide-react'
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api'
import { clearSavedCart } from '../lib/offlineQueue'
import { useAuth } from '../context/AuthContext'
import { useConfirm } from '../context/ConfirmContext'
import { formatISTDateTime } from '../lib/format'
import {
  DEFAULT_DASHBOARD_WIDGETS,
  DEFAULT_FEATURE_SETTINGS,
  DEFAULT_PRODUCT_FIELDS,
  DEFAULT_WEEKLY_BACKUP,
  useShop,
} from '../context/ShopContext'
import {
  runWeeklyBackupDownload,
  runWeeklyBackupToGoogleSheets,
  WEEKLY_BACKUP_DATASETS,
} from '../lib/weeklyBackup'
import { useTheme, type ThemeMode } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { usePwaInstallPrompt } from '../lib/hooks'
import type {
  CatalogOption,
  DashboardWidgetSettings,
  FeatureSettings,
  ProductCategory,
  ProductFieldSettings,
  WeeklyBackupDatasetKey,
  WeeklyBackupSettings,
} from '../types/database'
import {
  PageHeader,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
} from '../components/ui/PixelComponents'

const FEATURE_TOGGLE_LIST: Array<{ key: keyof FeatureSettings; label: string; desc: string }> = [
  { key: 'imei_tracking', label: '1. IMEI Tracking', desc: 'Track IMEI 1, IMEI 2 and Serial Numbers per handset' },
  { key: 'barcode_scanner', label: '2. Barcode Scanner', desc: 'Camera / USB barcode & IMEI scanning in billing and catalog' },
  { key: 'product_variants', label: '3. Product Variants', desc: 'Quality tiers (Basic, Standard, Premium) under parent items' },
  { key: 'stock_locations', label: '4. Stock Locations', desc: 'Shelf, Counter, Rack & Back Storage stock transfers' },
  { key: 'sales_returns', label: '5. Sales Returns', desc: 'Return items and issue cash/UPI refunds or damaged holds' },
  { key: 'product_exchange', label: '6. Product Exchange', desc: 'Swap customer items with net balance settlement' },
  { key: 'repair_management', label: '7. Repair Management', desc: 'Mobile service rate card, repair tickets & spare parts' },
  { key: 'customer_due', label: '8. Customer Due', desc: 'Partial billing payments and customer ledger dues collection' },
  { key: 'supplier_management', label: '9. Supplier Management', desc: 'Distributors, GSTIN, purchase payables & dues settlement' },
  { key: 'expense_management', label: '10. Expense Management', desc: 'Shop rent, electricity, tea, courier & repair expenses' },
  { key: 'daily_cash_closing', label: '11. Daily Cash Closing', desc: 'EOD cash drawer counting & digital payment reconciliation' },
  { key: 'profit_reports', label: '12. Profit Reports', desc: 'Profit & Loss, gross margin and net profit calculator' },
  { key: 'advanced_analytics', label: '13. Advanced Analytics', desc: 'Product-wise, category-wise, location value & dead stock' },
  { key: 'warranty_tracking', label: '14. Warranty Tracking', desc: 'Manufacturer & shop repair warranty expiry log' },
  { key: 'low_stock_alerts', label: '15. Low Stock Alerts', desc: 'Minimum threshold alerts & reorder reminders' },
  { key: 'notifications', label: '16. Notifications', desc: 'Real-time sale, purchase & out-of-stock notifications' },
  { key: 'excel_import_export', label: '17. Excel Import / Export', desc: 'Bulk XLSX & CSV product imports and dataset downloads' },
  { key: 'backup_restore', label: '18. Backup & Restore', desc: 'Full backup & safe restore tools' },
  { key: 'dark_mode', label: '19. Dark Mode Support', desc: 'Allow switching to Material You Dark theme' },
  { key: 'allow_negative_stock', label: 'Allow Negative Stock Billing', desc: 'Optional override to permit billing when stock hits 0' },
  { key: 'show_creator_name', label: '20. Show Creator / User Name', desc: 'Display small creator/user name tags on Orders, Bills, Invoices, Purchases & Expenses' },
]

const PRODUCT_FIELD_TOGGLES: Array<{ key: keyof ProductFieldSettings; label: string }> = [
  { key: 'subcategory', label: 'Subcategory Field' },
  { key: 'supplier_id', label: 'Primary Supplier Picker' },
  { key: 'default_location_id', label: 'Default Storage Location' },
  { key: 'imei_number', label: 'IMEI Number (Phones)' },
  { key: 'serial_number', label: 'Serial Number' },
  { key: 'ram_gb', label: 'RAM (Phones)' },
  { key: 'storage_gb', label: 'Storage (Phones)' },
  { key: 'color', label: 'Colour / Finish' },
  { key: 'tax_rate', label: 'Product Tax Rate (%)' },
  { key: 'warranty_months', label: 'Warranty Months & Terms' },
  { key: 'description', label: 'Product Description' },
  { key: 'image_url', label: 'Product Image URL' },
  { key: 'show_cost_in_search', label: 'Show Purchase Cost by Default in Search' },
]

const WIDGET_TOGGLE_LIST: Array<{ key: keyof DashboardWidgetSettings; label: string }> = [
  { key: 'show_payment_breakdown', label: 'Show Cash / UPI / Card Received Breakdown' },
  { key: 'show_outstanding_dues', label: 'Show Customer Outstanding Due Summary' },
  { key: 'show_daily_closing', label: 'Show Daily Cash Closing Status Badge' },
  { key: 'show_recent_purchases', label: 'Show Recent Purchases Panel' },
  { key: 'show_quick_modules', label: 'Show Shop Operations Module Grid' },
]

export function SettingsPage() {
  const { user, userName, updateAccount, updateUserName } = useAuth()
  const {
    shop,
    health,
    features,
    dashboardWidgets,
    productFields,
    weeklyBackup,
    refreshShop,
    getSettingValue,
    triggerSyncRefresh,
  } = useShop()
  const { theme, setTheme } = useTheme()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { canInstall, isInstalled, isIos, promptInstall } = usePwaInstallPrompt()

  const invoiceSettings = getSettingValue('invoice', {
    default_tax_rate: 0,
    default_print_format: 'a4',
  })

  const [shopName, setShopName] = useState(shop?.name || 'GALAXY MOBILES')
  const [shopPhone, setShopPhone] = useState(shop?.phone || '')
  const [shopEmail, setShopEmail] = useState(shop?.email || '')
  const [shopAddress, setShopAddress] = useState(shop?.address || '')
  const [gstin, setGstin] = useState(shop?.gstin || '')
  const [logoUrl, setLogoUrl] = useState(shop?.logo_url || '')
  const [dateFormat, setDateFormat] = useState(shop?.date_format || 'dd/MM/yyyy')
  const [invoicePrefix, setInvoicePrefix] = useState(shop?.invoice_prefix || 'GM')
  const [invoiceFooter, setInvoiceFooter] = useState(shop?.invoice_footer || '')
  const [defaultTaxRate, setDefaultTaxRate] = useState(String(invoiceSettings.default_tax_rate ?? 0))

  const [localFeatures, setLocalFeatures] = useState<FeatureSettings>({
    ...DEFAULT_FEATURE_SETTINGS,
    ...features,
  })
  const [localWidgets, setLocalWidgets] = useState<DashboardWidgetSettings>({
    ...DEFAULT_DASHBOARD_WIDGETS,
    ...dashboardWidgets,
  })
  const [localProductFields, setLocalProductFields] = useState<ProductFieldSettings>({
    ...DEFAULT_PRODUCT_FIELDS,
    ...productFields,
  })
  const [localWeeklyBackup, setLocalWeeklyBackup] = useState<WeeklyBackupSettings>({
    ...DEFAULT_WEEKLY_BACKUP,
    ...weeklyBackup,
  })
  const [savingWeekly, setSavingWeekly] = useState(false)
  const [runningWeeklyAction, setRunningWeeklyAction] = useState<'xlsx' | 'sheets' | null>(null)
  const [savingShop, setSavingShop] = useState(false)

  // Dynamic Categories CRUD
  const [categories, setCategories] = useState<ProductCategory[]>([])
  const [newCatName, setNewCatName] = useState('')
  const [editCat, setEditCat] = useState<ProductCategory | null>(null)
  const [savingCat, setSavingCat] = useState(false)

  // Dynamic Brands / Models / Accessory Types CRUD
  const [catalogOptions, setCatalogOptions] = useState<CatalogOption[]>([])
  const [optionsMigrationNeeded, setOptionsMigrationNeeded] = useState(false)
  const [optType, setOptType] = useState<'brand' | 'model' | 'accessory_type'>('brand')
  const [optName, setOptName] = useState('')
  const [optParentBrand, setOptParentBrand] = useState('')
  const [editOpt, setEditOpt] = useState<CatalogOption | null>(null)
  const [savingOpt, setSavingOpt] = useState(false)

  // Account Email / Password & Active User Name
  const [activeOperatorName, setActiveOperatorName] = useState(userName || '')
  const [savingOperatorName, setSavingOperatorName] = useState(false)
  const [togglingCreatorTag, setTogglingCreatorTag] = useState(false)
  const [loginEmail, setLoginEmail] = useState(user?.email || '')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [updatingAccount, setUpdatingAccount] = useState(false)

  // Clear Shop Data / Database Reset (with 3-second countdown safety lock)
  const [clearScope, setClearScope] = useState<'transactions' | 'all' | null>(null)
  const [clearCountdown, setClearCountdown] = useState(3)
  const [clearingDb, setClearingDb] = useState(false)

  useEffect(() => {
    if (!clearScope) {
      setClearCountdown(3)
      return
    }
    setClearCountdown(3)
    const timer = window.setInterval(() => {
      setClearCountdown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [clearScope])

  const handleConfirmClearDb = async () => {
    if (!clearScope || clearCountdown > 0 || clearingDb) return
    setClearingDb(true)
    try {
      const res = await apiPost<{ cleared: boolean; scope: string; deletedTables: string[] }>(
        '/api/shop/clear-data',
        { scope: clearScope }
      )
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('gm_cache_')) localStorage.removeItem(k)
        })
        clearSavedCart()
      } catch {
        // ignore storage restrictions
      }
      setClearScope(null)
      await refreshShop()
      await loadCatalogLists()
      triggerSyncRefresh()
      showToast(
        clearScope === 'all'
          ? `Full shop data cleared cleanly (${res.deletedTables?.length || 0} tables reset).`
          : `Transaction history & logs cleared cleanly (${res.deletedTables?.length || 0} tables reset).`,
        'success'
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear database', 'error')
    } finally {
      setClearingDb(false)
    }
  }

  const loadCatalogLists = useCallback(async () => {
    if (!health.ok) return
    try {
      const [catRes, optRes] = await Promise.all([
        apiGet<{ categories: ProductCategory[] }>('/api/categories'),
        apiGet<{ options: CatalogOption[]; migrationRequired?: boolean }>('/api/catalog-options'),
      ])
      setCategories(catRes.categories || [])
      setCatalogOptions(optRes.options || [])
      setOptionsMigrationNeeded(Boolean(optRes.migrationRequired))
    } catch {
      // ignore if offline
    }
  }, [health.ok])

  useEffect(() => {
    loadCatalogLists()
  }, [loadCatalogLists])

  useEffect(() => {
    if (user?.email) setLoginEmail(user.email)
  }, [user?.email])

  useEffect(() => {
    setActiveOperatorName(userName || '')
  }, [userName])

  useEffect(() => {
    if (!shop) return
    setShopName(shop.name)
    setShopPhone(shop.phone)
    setShopEmail(shop.email)
    setShopAddress(shop.address)
    setGstin(shop.gstin || '')
    setLogoUrl(shop.logo_url || '')
    setDateFormat(shop.date_format || 'dd/MM/yyyy')
    setInvoicePrefix(shop.invoice_prefix || 'GM')
    setInvoiceFooter(shop.invoice_footer || '')
  }, [shop])

  useEffect(() => {
    setLocalFeatures({ ...DEFAULT_FEATURE_SETTINGS, ...features })
  }, [features])

  useEffect(() => {
    setLocalWidgets({ ...DEFAULT_DASHBOARD_WIDGETS, ...dashboardWidgets })
  }, [dashboardWidgets])

  useEffect(() => {
    setLocalProductFields({ ...DEFAULT_PRODUCT_FIELDS, ...productFields })
  }, [productFields])

  useEffect(() => {
    setLocalWeeklyBackup({ ...DEFAULT_WEEKLY_BACKUP, ...weeklyBackup })
  }, [weeklyBackup])

  const handleSaveShop = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (savingShop) return
    const ok = await confirm({
      title: 'Save Shop Settings?',
      message: 'Apply updated shop profile, field visibility, widget preferences, and module switches?',
      confirmLabel: 'Save Settings',
      tone: 'warning',
    })
    if (!ok) return
    setSavingShop(true)
    try {
      await apiPatch('/api/shop', {
        name: shopName.trim() || 'GALAXY MOBILES',
        phone: shopPhone.trim(),
        email: shopEmail.trim(),
        address: shopAddress.trim(),
        gstin: gstin.trim(),
        logo_url: logoUrl.trim(),
        date_format: dateFormat,
        invoice_prefix: invoicePrefix.trim() || 'GM',
        invoice_footer: invoiceFooter.trim(),
        settingsUpdates: {
          invoice: {
            ...invoiceSettings,
            default_tax_rate: Math.max(Number(defaultTaxRate || 0), 0),
          },
          features: localFeatures,
          dashboard_widgets: localWidgets,
          product_fields: localProductFields,
          weekly_backup: localWeeklyBackup,
        },
      })
      if (!localFeatures.dark_mode && theme === 'dark') {
        setTheme('light')
      }
      await refreshShop()
      showToast('All settings & dynamic field controls saved!', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings', 'error')
    } finally {
      setSavingShop(false)
    }
  }

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCatName.trim() || savingCat) return
    const ok = await confirm({
      title: 'Add New Category?',
      message: `Create category "${newCatName.trim()}"?`,
      confirmLabel: 'Add Category',
      tone: 'primary',
    })
    if (!ok) return
    setSavingCat(true)
    try {
      const { category } = await apiPost<{ category: ProductCategory }>('/api/categories', {
        name: newCatName.trim(),
      })
      setCategories((prev) => [...prev, category].sort((a, b) => a.name.localeCompare(b.name)))
      setNewCatName('')
      triggerSyncRefresh()
      showToast(`Category "${category.name}" added`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create category', 'error')
    } finally {
      setSavingCat(false)
    }
  }

  const handleUpdateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editCat || !editCat.name.trim() || savingCat) return
    const ok = await confirm({
      title: 'Rename Category?',
      message: `Save category name as "${editCat.name.trim()}"?`,
      confirmLabel: 'Update Category',
      tone: 'warning',
    })
    if (!ok) return
    setSavingCat(true)
    try {
      const { category } = await apiPatch<{ category: ProductCategory }>(`/api/categories/${editCat.id}`, {
        name: editCat.name.trim(),
      })
      setCategories((prev) =>
        prev.map((c) => (c.id === category.id ? category : c)).sort((a, b) => a.name.localeCompare(b.name))
      )
      setEditCat(null)
      triggerSyncRefresh()
      showToast('Category updated', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error')
    } finally {
      setSavingCat(false)
    }
  }

  const handleDeleteCategory = async (cat: ProductCategory) => {
    const ok = await confirm({
      title: 'Delete Category?',
      message: `Warning: Delete category "${cat.name}"? Products in this category will become Uncategorized.`,
      confirmLabel: 'Delete Category',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiDelete(`/api/categories/${cat.id}`)
      setCategories((prev) => prev.filter((c) => c.id !== cat.id))
      triggerSyncRefresh()
      showToast(`Category "${cat.name}" deleted`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  const handleAddOption = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!optName.trim() || savingOpt) return
    const ok = await confirm({
      title: 'Add Dropdown Item?',
      message: `Add "${optName.trim()}" to ${optType.replace('_', ' ')} options?`,
      confirmLabel: 'Add Item',
      tone: 'primary',
    })
    if (!ok) return
    setSavingOpt(true)
    try {
      const { option } = await apiPost<{ option: CatalogOption }>('/api/catalog-options', {
        option_type: optType,
        name: optName.trim(),
        parent_brand: optType === 'model' ? optParentBrand.trim() : '',
      })
      setCatalogOptions((prev) => [...prev, option].sort((a, b) => a.name.localeCompare(b.name)))
      setOptName('')
      setOptParentBrand('')
      showToast(`"${option.name}" added`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add item', 'error')
    } finally {
      setSavingOpt(false)
    }
  }

  const handleUpdateOption = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editOpt || !editOpt.name.trim() || savingOpt) return
    const ok = await confirm({
      title: 'Update Dropdown Item?',
      message: `Save changes to "${editOpt.name.trim()}"?`,
      confirmLabel: 'Save Item',
      tone: 'warning',
    })
    if (!ok) return
    setSavingOpt(true)
    try {
      const { option } = await apiPatch<{ option: CatalogOption }>(`/api/catalog-options/${editOpt.id}`, {
        name: editOpt.name.trim(),
        parent_brand: editOpt.parent_brand || '',
      })
      setCatalogOptions((prev) => prev.map((o) => (o.id === option.id ? option : o)))
      setEditOpt(null)
      showToast('Catalog option updated', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error')
    } finally {
      setSavingOpt(false)
    }
  }

  const handleDeleteOption = async (opt: CatalogOption) => {
    const ok = await confirm({
      title: 'Delete Dropdown Item?',
      message: `Warning: Remove "${opt.name}" from saved catalog options?`,
      confirmLabel: 'Delete Item',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiDelete(`/api/catalog-options/${opt.id}`)
      setCatalogOptions((prev) => prev.filter((o) => o.id !== opt.id))
      showToast(`"${opt.name}" removed`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete option', 'error')
    }
  }

  const handleSaveOperatorName = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = activeOperatorName.trim()
    if (!clean) {
      showToast('Enter your name to tag new orders and bills.', 'error')
      return
    }
    const ok = await confirm({
      title: 'Update Active User Name?',
      message: `Set "${clean}" as the active user name for new orders, bills, and records?`,
      confirmLabel: 'Save User Name',
      tone: 'primary',
    })
    if (!ok) return
    setSavingOperatorName(true)
    try {
      await updateUserName(clean)
      showToast(`Active user name updated to "${clean}"`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update user name', 'error')
    } finally {
      setSavingOperatorName(false)
    }
  }

  const handleToggleCreatorNameDisplay = async (nextOn: boolean) => {
    if (togglingCreatorTag) return
    const ok = await confirm({
      title: nextOn ? 'Turn ON Creator Name Display?' : 'Turn OFF Creator Name Display?',
      message: nextOn
        ? 'Show small creator/user name tags on Orders, Bills, Invoices, Expenses, Purchases & Repairs?'
        : 'Hide creator/user name tags across Orders, Billing, Invoices, Expenses & Purchases?',
      confirmLabel: nextOn ? 'Turn ON' : 'Turn OFF',
      tone: 'warning',
    })
    if (!ok) return
    const nextFeatures = { ...localFeatures, show_creator_name: nextOn }
    setLocalFeatures(nextFeatures)
    setTogglingCreatorTag(true)
    try {
      await apiPatch('/api/shop', {
        settingsUpdates: {
          features: nextFeatures,
        },
      })
      await refreshShop()
      showToast(`User / creator name display turned ${nextOn ? 'ON' : 'OFF'}`, 'success')
    } catch (err) {
      setLocalFeatures(localFeatures)
      showToast(err instanceof Error ? err.message : 'Failed to update setting', 'error')
    } finally {
      setTogglingCreatorTag(false)
    }
  }

  const toggleWeeklyDataset = (key: WeeklyBackupDatasetKey) => {
    setLocalWeeklyBackup((prev) => {
      const exists = prev.datasets.includes(key)
      const next = exists ? prev.datasets.filter((k) => k !== key) : [...prev.datasets, key]
      return { ...prev, datasets: next }
    })
  }

  const toggleWeeklyCategory = (catId: string) => {
    setLocalWeeklyBackup((prev) => {
      const exists = prev.category_ids.includes(catId)
      const next = exists ? prev.category_ids.filter((id) => id !== catId) : [...prev.category_ids, catId]
      return { ...prev, category_ids: next }
    })
  }

  const handleSaveWeeklyBackupSettings = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (savingWeekly) return
    if (localWeeklyBackup.datasets.length === 0) {
      showToast('Select at least one weekly backup dataset.', 'error')
      return
    }
    const ok = await confirm({
      title: 'Save Weekly Backup Settings?',
      message: 'Save your selected weekly backup items, categories, reminder schedule, and Google Sheets links?',
      confirmLabel: 'Save Weekly Settings',
      tone: 'primary',
    })
    if (!ok) return
    setSavingWeekly(true)
    try {
      await apiPatch('/api/shop', {
        settingsUpdates: {
          weekly_backup: {
            ...localWeeklyBackup,
            google_sheet_url:
              localWeeklyBackup.google_sheet_url.trim() || DEFAULT_WEEKLY_BACKUP.google_sheet_url,
            apps_script_webhook_url:
              localWeeklyBackup.apps_script_webhook_url.trim() ||
              DEFAULT_WEEKLY_BACKUP.apps_script_webhook_url,
          },
        },
      })
      await refreshShop()
      showToast('Weekly backup & Google Sheets settings saved!', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save weekly backup settings', 'error')
    } finally {
      setSavingWeekly(false)
    }
  }

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    if (updatingAccount) return
    if (newPassword && newPassword !== confirmPassword) {
      showToast('New password and confirmation do not match', 'error')
      return
    }
    if (newPassword && newPassword.length < 6) {
      showToast('Password must be at least 6 characters long', 'error')
      return
    }
    const ok = await confirm({
      title: 'Update Login Credentials?',
      message: `Warning: Update owner login credentials (${loginEmail.trim()})? Make sure OWNER_EMAIL in your environment matches if you change your email.`,
      confirmLabel: 'Update Credentials',
      tone: 'warning',
    })
    if (!ok) return
    setUpdatingAccount(true)
    try {
      const res = await updateAccount({
        email: loginEmail,
        password: newPassword || undefined,
      })
      setNewPassword('')
      setConfirmPassword('')
      showToast(
        res.emailConfirmationPending
          ? 'Confirmation link sent to your new email! If OWNER_EMAIL is set in .env / Vercel, update it to match.'
          : 'Login credentials updated cleanly!',
        'success'
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Account update failed', 'error')
    } finally {
      setUpdatingAccount(false)
    }
  }

  const filteredOptions = catalogOptions.filter((o) => o.option_type === optType)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop Settings & Dynamic Controls"
        subtitle="Configure shop profile, categories, brands/models, dynamic product fields, account security & modules"
        breadcrumbs={[{ label: 'Settings' }]}
        actions={
          <PixelButton onClick={() => handleSaveShop()} loading={savingShop}>
            <Save className="h-4 w-4" />
            Save All Settings
          </PixelButton>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <PixelCard className="space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-extrabold">POS Appearance &amp; Dashboard Widgets</h2>
          <PixelSelect label="Theme Mode" value={theme} onChange={(e) => setTheme(e.target.value as ThemeMode)}>
            <option value="light">Light Workspace</option>
            {localFeatures.dark_mode && <option value="dark">Dark Workspace</option>}
            <option value="system">Match System</option>
          </PixelSelect>

          <div className="space-y-2 border-t border-[var(--pixel-border)] pt-3">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-[#0b57d0]">
              <LayoutGrid className="h-4 w-4" />
              Dashboard Widgets
            </div>
            {WIDGET_TOGGLE_LIST.map((w) => (
              <label key={w.key} className="flex items-center justify-between gap-2 text-xs font-medium py-1 cursor-pointer">
                <span>{w.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(localWidgets[w.key])}
                  onChange={(e) =>
                    setLocalWidgets((prev) => ({ ...prev, [w.key]: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#0b57d0]"
                />
              </label>
            ))}
          </div>

          <div className="space-y-2.5 border-t border-[var(--pixel-border)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0b57d0] dark:text-[#a8c7fa]">
                <Smartphone className="h-4 w-4" />
                <span>App Installation (PWA)</span>
              </div>
              {isInstalled && (
                <PixelBadge tone="green">
                  <CheckCircle2 className="h-3 w-3" />
                  Installed
                </PixelBadge>
              )}
            </div>
            {isInstalled ? (
              <p className="text-xs text-[var(--pixel-text-muted)]">
                GALAXY POS is running as an installed standalone app.
              </p>
            ) : canInstall ? (
              <PixelButton
                size="sm"
                variant="tonal"
                className="w-full"
                onClick={async () => {
                  const ok = await promptInstall()
                  if (ok) showToast('GALAXY POS installed!', 'success')
                }}
              >
                <Download className="h-4 w-4" />
                Install GALAXY POS App
              </PixelButton>
            ) : isIos ? (
              <p className="text-xs text-[var(--pixel-text-muted)]">
                On iPhone / iPad Safari: tap <strong>Share</strong> → <strong>Add to Home Screen</strong> to install GALAXY POS.
              </p>
            ) : (
              <p className="text-xs text-[var(--pixel-text-muted)]">
                Use Chrome or Edge (browser menu → <strong>Install GALAXY MOBILES POS</strong>) to install on desktop or Android.
              </p>
            )}
          </div>
        </PixelCard>

        <PixelCard className="p-5 sm:p-6 lg:col-span-2">
          <div className="mb-4 flex items-center gap-2">
            <Store className="h-5 w-5 text-[#0b57d0]" />
            <h2 className="text-base font-extrabold">Galaxy Mobiles Profile &amp; Invoice</h2>
          </div>
          <form onSubmit={handleSaveShop} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <PixelInput label="Shop Name *" value={shopName} onChange={(e) => setShopName(e.target.value)} required />
              <PixelInput label="Contact Phone" value={shopPhone} onChange={(e) => setShopPhone(e.target.value)} />
              <PixelInput label="Shop Email" type="email" value={shopEmail} onChange={(e) => setShopEmail(e.target.value)} />
              <PixelInput label="GSTIN (Optional)" value={gstin} onChange={(e) => setGstin(e.target.value)} />
              <PixelInput label="Invoice Prefix" value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value)} />
              <PixelInput label="Default POS Tax (%)" type="number" min="0" step="0.1" value={defaultTaxRate} onChange={(e) => setDefaultTaxRate(e.target.value)} />
              <PixelSelect label="Date Format" value={dateFormat} onChange={(e) => setDateFormat(e.target.value)}>
                <option value="dd/MM/yyyy">DD/MM/YYYY (India)</option>
                <option value="yyyy-MM-dd">YYYY-MM-DD</option>
                <option value="MM/dd/yyyy">MM/DD/YYYY</option>
              </PixelSelect>
              <PixelInput label="Logo Image URL (Optional)" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} />
            </div>
            <PixelInput label="Shop Address" value={shopAddress} onChange={(e) => setShopAddress(e.target.value)} />
            <PixelTextarea label="Invoice Footer / Warranty Note" rows={2} value={invoiceFooter} onChange={(e) => setInvoiceFooter(e.target.value)} />
          </form>
        </PixelCard>
      </div>

      {/* Dynamic Categories & Catalog Lists (Brands / Models / Accessory Types) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PixelCard className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FolderKanban className="h-5 w-5 text-[#0b57d0]" />
            <div>
              <h2 className="text-base font-extrabold">Product Categories ({categories.length})</h2>
              <p className="text-xs text-[var(--pixel-text-muted)]">Add, rename, or remove categories saved in Supabase.</p>
            </div>
          </div>

          <form onSubmit={handleAddCategory} className="flex gap-2">
            <PixelInput
              placeholder="New category name (e.g. Earbuds)"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
            />
            <PixelButton type="submit" loading={savingCat} className="shrink-0">
              <Plus className="h-4 w-4" />
              Add
            </PixelButton>
          </form>

          <div className="max-h-64 divide-y divide-[var(--pixel-border)] overflow-y-auto rounded-2xl border border-[var(--pixel-border)]">
            {categories.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--pixel-text-muted)]">No categories created yet.</p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
                  <span className="font-medium truncate">{cat.name}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditCat({ ...cat })}
                      className="rounded-lg p-1.5 text-[#0b57d0] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                      title="Edit Category"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      title="Delete Category"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </PixelCard>

        <PixelCard className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ListChecks className="h-5 w-5 text-[#0b57d0]" />
            <div>
              <h2 className="text-base font-extrabold">Brands, Models &amp; Dropdown Items</h2>
              <p className="text-xs text-[var(--pixel-text-muted)]">Manage searchable dropdown choices used across Product Forms.</p>
            </div>
          </div>

          {optionsMigrationNeeded && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              Run <code className="font-mono">supabase/migrations/0007_audit_fixes_and_orders.sql</code> in Supabase SQL Editor to add, edit, or delete saved Brands &amp; Models.
            </p>
          )}

          <div className="inline-flex rounded-full border border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] p-1 gap-1">
            {([
              { id: 'brand', label: 'Brands' },
              { id: 'model', label: 'Models' },
              { id: 'accessory_type', label: 'Accessory Types' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOptType(t.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                  optType === t.id ? 'bg-[#0b57d0] text-white' : 'text-[var(--pixel-text-muted)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAddOption} className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-[160px]">
              <PixelInput
                placeholder={optType === 'brand' ? 'Add Brand (e.g. Samsung)' : optType === 'model' ? 'Add Model (e.g. iPhone 15)' : 'Add Accessory Type'}
                value={optName}
                onChange={(e) => setOptName(e.target.value)}
              />
            </div>
            {optType === 'model' && (
              <div className="w-36">
                <PixelInput
                  placeholder="Brand (Optional)"
                  value={optParentBrand}
                  onChange={(e) => setOptParentBrand(e.target.value)}
                />
              </div>
            )}
            <PixelButton type="submit" loading={savingOpt} className="shrink-0">
              <Plus className="h-4 w-4" />
              Add
            </PixelButton>
          </form>

          <div className="max-h-52 divide-y divide-[var(--pixel-border)] overflow-y-auto rounded-2xl border border-[var(--pixel-border)]">
            {filteredOptions.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--pixel-text-muted)]">No saved items in this list yet.</p>
            ) : (
              filteredOptions.map((opt) => (
                <div key={opt.id} className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs sm:text-sm">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{opt.name}</p>
                    {opt.parent_brand && <p className="text-[11px] text-[var(--pixel-text-muted)]">{opt.parent_brand}</p>}
                  </div>
                  {!optionsMigrationNeeded && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditOpt({ ...opt })}
                        className="rounded-lg p-1.5 text-[#0b57d0] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                        title="Edit"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOption(opt)}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </PixelCard>
      </div>

      {/* Dynamic Product Form Field Visibility Controls */}
      <PixelCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">Dynamic Product Form Fields</h2>
            <p className="text-xs text-[var(--pixel-text-muted)]">
              Show or hide optional product fields in Add/Edit Product forms without affecting essential fields or database data.
            </p>
          </div>
          <PixelButton size="sm" onClick={() => handleSaveShop()} loading={savingShop}>
            Save Field Visibility
          </PixelButton>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {PRODUCT_FIELD_TOGGLES.map((f) => {
            const on = Boolean(localProductFields[f.key])
            return (
              <label
                key={f.key}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--pixel-border)] px-3.5 py-2.5 text-xs font-medium cursor-pointer"
              >
                <span>{f.label}</span>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    setLocalProductFields((prev) => ({ ...prev, [f.key]: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#0b57d0]"
                />
              </label>
            )
          })}
        </div>
      </PixelCard>

      {/* Active User Name & Creator Name ON/OFF Control */}
      <PixelCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold">User Identity &amp; Creator Name Display</h2>
            <p className="text-xs text-[var(--pixel-text-muted)]">
              Set your logged-in user name and toggle whether creator names show on Orders, Bills, Invoices, Purchases &amp; Expenses.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(localFeatures.show_creator_name)}
            disabled={togglingCreatorTag}
            onClick={() => handleToggleCreatorNameDisplay(!localFeatures.show_creator_name)}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              localFeatures.show_creator_name
                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] text-[var(--pixel-text-muted)]'
            }`}
          >
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                localFeatures.show_creator_name ? 'bg-emerald-600' : 'bg-slate-400'
              }`}
            />
            Show Creator Name: {localFeatures.show_creator_name ? 'ON' : 'OFF'}
          </button>
        </div>

        <form onSubmit={handleSaveOperatorName} className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
          <div className="sm:col-span-2">
            <PixelInput
              label="Active User Name (Recorded as Creator)"
              placeholder="e.g. Adnan"
              value={activeOperatorName}
              onChange={(e) => setActiveOperatorName(e.target.value)}
              required
            />
          </div>
          <PixelButton type="submit" loading={savingOperatorName}>
            <Save className="h-4 w-4" />
            Save User Name
          </PixelButton>
        </form>
      </PixelCard>

      {/* Owner Account Security (Login Email & Password) */}
      <PixelCard className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-[#0b57d0]" />
          <div>
            <h2 className="text-base font-extrabold">Owner Login Credentials (Email &amp; Password)</h2>
            <p className="text-xs text-[var(--pixel-text-muted)]">
              Update your Supabase login email or password. If you change login email, also update <code className="font-mono">OWNER_EMAIL</code> in Vercel / <code className="font-mono">.env</code>.
            </p>
          </div>
        </div>
        <form onSubmit={handleUpdateAccount} className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
          <PixelInput
            label="Login Email"
            type="email"
            value={loginEmail}
            onChange={(e) => setLoginEmail(e.target.value)}
            required
          />
          <PixelInput
            label="New Password (Optional)"
            type="password"
            placeholder="Min 6 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <PixelInput
            label="Confirm New Password"
            type="password"
            placeholder="Re-enter password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <div className="sm:col-span-3 flex justify-end">
            <PixelButton type="submit" loading={updatingAccount}>
              <KeyRound className="h-4 w-4" />
              Update Login Email / Password
            </PixelButton>
          </div>
        </form>
      </PixelCard>

      {/* Feature ON/OFF Switches */}
      <PixelCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-[#0b57d0]" />
            <div>
              <h2 className="text-base font-extrabold">Optional Feature Modules (ON / OFF)</h2>
              <p className="text-xs text-[var(--pixel-text-muted)]">
                Disabling a module hides its navigation menus and shortcuts without deleting any historical data.
              </p>
            </div>
          </div>
          <PixelButton size="sm" onClick={() => handleSaveShop()} loading={savingShop}>
            Save Switches
          </PixelButton>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURE_TOGGLE_LIST.map((item) => {
            const on = Boolean(localFeatures[item.key])
            return (
              <label
                key={item.key}
                className={`flex items-start justify-between gap-3 rounded-2xl border p-3.5 transition-colors cursor-pointer ${
                  on
                    ? 'border-[#0b57d0]/30 bg-[#d3e3fd]/25 dark:bg-[#004a77]/25'
                    : 'border-[var(--pixel-border)] bg-[var(--pixel-surface-container)]/50 opacity-75'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">{item.label}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--pixel-text-muted)]">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    setLocalFeatures((prev) => ({ ...prev, [item.key]: e.target.checked }))
                  }
                  className="mt-1 h-4 w-4 shrink-0 accent-[#0b57d0]"
                />
              </label>
            )
          })}
        </div>
      </PixelCard>

      {/* Weekly Backup & Google Sheets Configuration */}
      <PixelCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-[#0b57d0]" />
            <div>
              <h2 className="text-base font-extrabold">Weekly Backup &amp; Google Sheets Export</h2>
              <p className="text-xs text-[var(--pixel-text-muted)]">
                Automatically pushes your selected weekly backup to Google Sheets every Sunday night at 11:30 PM IST (and reminds on Sat 10 PM – Sun 11 AM until manually backed up).
              </p>
              {weeklyBackup.last_backup_at && (
                <p className="mt-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Last Weekly Sync / Backup: {formatISTDateTime(weeklyBackup.last_backup_at)}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-full border border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] px-3 py-1.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={localWeeklyBackup.auto_sync_google_sheet !== false}
                onChange={(e) =>
                  setLocalWeeklyBackup((prev) => ({ ...prev, auto_sync_google_sheet: e.target.checked }))
                }
                className="h-4 w-4 accent-[#0b57d0]"
              />
              Auto-Sync Sun 11:30 PM: {localWeeklyBackup.auto_sync_google_sheet !== false ? 'ON' : 'OFF'}
            </label>
            <label className="inline-flex items-center gap-2 rounded-full border border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] px-3 py-1.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(localWeeklyBackup.reminder_enabled)}
                onChange={(e) =>
                  setLocalWeeklyBackup((prev) => ({ ...prev, reminder_enabled: e.target.checked }))
                }
                className="h-4 w-4 accent-[#0b57d0]"
              />
              Weekend Reminder: {localWeeklyBackup.reminder_enabled ? 'ON' : 'OFF'}
            </label>
          </div>
        </div>

        <form onSubmit={handleSaveWeeklyBackupSettings} className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase text-[var(--pixel-text-muted)]">
              1. Select Weekly Backup Datasets
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {WEEKLY_BACKUP_DATASETS.map((item) => {
                const selected = localWeeklyBackup.datasets.includes(item.key)
                return (
                  <label
                    key={item.key}
                    className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#0b57d0]/40 bg-[#d3e3fd]/25 dark:bg-[#004a77]/25'
                        : 'border-[var(--pixel-border)] opacity-75'
                    }`}
                  >
                    <div>
                      <p className="font-bold">{item.label}</p>
                      <p className="mt-0.5 text-[11px] text-[var(--pixel-text-muted)]">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleWeeklyDataset(item.key)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#0b57d0]"
                    />
                  </label>
                )
              })}
            </div>
          </div>

          {categories.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-[var(--pixel-text-muted)]">
                2. Filter Products by Category (Optional — leave unchecked for All Categories)
              </p>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const checked = localWeeklyBackup.category_ids.includes(cat.id)
                  return (
                    <label
                      key={cat.id}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        checked
                          ? 'border-[#0b57d0] bg-[#d3e3fd]/50 text-[#041e49] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                          : 'border-[var(--pixel-border)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleWeeklyCategory(cat.id)}
                        className="h-3.5 w-3.5 accent-[#0b57d0]"
                      />
                      {cat.name}
                    </label>
                  )
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <div className="w-full sm:w-72">
              <PixelSelect
                label="Backup Sheet Layout"
                value={localWeeklyBackup.sheet_layout || 'single_partitioned'}
                onChange={(e) =>
                  setLocalWeeklyBackup((prev) => ({
                    ...prev,
                    sheet_layout: e.target.value as 'single_partitioned' | 'multiple_tabs',
                  }))
                }
              >
                <option value="single_partitioned">One Sheet (All Sections Partitioned)</option>
                <option value="multiple_tabs">Separate Tab per Dataset</option>
              </PixelSelect>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Google Sheet Connected
              </span>
              <PixelButton
                type="button"
                size="sm"
                variant="secondary"
                loading={runningWeeklyAction === 'xlsx'}
                disabled={runningWeeklyAction !== null}
                onClick={async () => {
                  setRunningWeeklyAction('xlsx')
                  try {
                    const res = await runWeeklyBackupDownload(localWeeklyBackup)
                    await refreshShop()
                    showToast(`Weekly backup downloaded (${res.filename})!`, 'success')
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Download failed', 'error')
                  } finally {
                    setRunningWeeklyAction(null)
                  }
                }}
              >
                <Download className="h-4 w-4" />
                Download Weekly .xlsx
              </PixelButton>
              <PixelButton
                type="button"
                size="sm"
                variant="tonal"
                loading={runningWeeklyAction === 'sheets'}
                disabled={runningWeeklyAction !== null}
                onClick={async () => {
                  setRunningWeeklyAction('sheets')
                  try {
                    const res = await runWeeklyBackupToGoogleSheets(localWeeklyBackup)
                    await refreshShop()
                    showToast(
                      res.mode === 'webhook'
                        ? `Sent ${res.periodStart} to ${res.periodEnd} backup to Google Sheets!`
                        : `Downloaded .xlsx & copied weekly data for Google Sheets!`,
                      'success'
                    )
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Google Sheets export failed', 'error')
                  } finally {
                    setRunningWeeklyAction(null)
                  }
                }}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Send to Google Sheets
              </PixelButton>
              <PixelButton type="submit" size="sm" loading={savingWeekly}>
                <DatabaseBackup className="h-4 w-4" />
                Save Weekly Settings
              </PixelButton>
            </div>
          </div>
        </form>
      </PixelCard>

      {/* Danger Zone: Clear Shop Data / Reset Database */}
      <PixelCard className="border-rose-300 bg-rose-50/40 p-5 sm:p-6 space-y-4 dark:border-rose-900/60 dark:bg-rose-950/20">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#f9dedc] text-[#b3261e] dark:bg-[#8c1d18] dark:text-[#f9dedc]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#b3261e] dark:text-[#f2b8b5]">
              Danger Zone — Clear Shop Data / Reset Database
            </h2>
            <p className="text-xs text-[var(--pixel-text-muted)]">
              Permanently delete transactional logs or reset all shop data from Supabase. Export a Backup first if needed. Your shop profile &amp; login remain intact.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <PixelButton
            type="button"
            variant="secondary"
            className="border-rose-300 text-[#b3261e] hover:bg-rose-100/70 dark:border-rose-800 dark:text-[#f2b8b5]"
            onClick={() => setClearScope('transactions')}
          >
            <Trash2 className="h-4 w-4" />
            Clear Transactions &amp; Logs
          </PixelButton>
          <PixelButton
            type="button"
            variant="danger"
            onClick={() => setClearScope('all')}
          >
            <Trash2 className="h-4 w-4" />
            Clear All Shop Data (Full Reset)
          </PixelButton>
        </div>
      </PixelCard>

      <PixelModal
        open={Boolean(clearScope)}
        onClose={() => !clearingDb && setClearScope(null)}
        title={clearScope === 'all' ? 'Warning: Clear ALL Shop Data?' : 'Warning: Clear Transactions & Logs?'}
        maxWidth="max-w-md"
      >
        {clearScope && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs sm:text-sm text-[#601410] dark:border-rose-900 dark:bg-rose-950/50 dark:text-[#f9dedc]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#b3261e] dark:text-[#f2b8b5]" />
              <div className="space-y-1.5">
                <p className="font-bold">This action cannot be undone!</p>
                {clearScope === 'all' ? (
                  <p>
                    This will permanently delete <strong>all Products, Variants, IMEIs, Categories, Locations, Customers, Suppliers, Services, Sales, Purchases, Repairs, Expenses, Payments, Cash Closings, and Orders</strong> from your live Supabase database.
                  </p>
                ) : (
                  <p>
                    This will permanently delete <strong>all Sales Invoices, Payments, Returns, Exchanges, Purchases, Repair Tickets, Expenses, Stock Movements, Cash Closings, and Home Orders</strong>. Products, Categories, Customers, and Suppliers are kept.
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--pixel-border)]">
              <PixelButton
                type="button"
                variant="secondary"
                disabled={clearingDb}
                onClick={() => setClearScope(null)}
              >
                Cancel
              </PixelButton>
              <PixelButton
                type="button"
                variant="danger"
                loading={clearingDb}
                disabled={clearCountdown > 0 || clearingDb}
                onClick={handleConfirmClearDb}
              >
                <Trash2 className="h-4 w-4" />
                {clearCountdown > 0
                  ? `Confirm Locked (${clearCountdown}s)`
                  : clearScope === 'all'
                    ? 'Confirm Clear All Data'
                    : 'Confirm Clear Transactions'}
              </PixelButton>
            </div>
          </div>
        )}
      </PixelModal>

      <PixelModal open={Boolean(editCat)} onClose={() => setEditCat(null)} title="Edit Category">
        {editCat && (
          <form onSubmit={handleUpdateCategory} className="space-y-4">
            <PixelInput
              label="Category Name *"
              value={editCat.name}
              onChange={(e) => setEditCat({ ...editCat, name: e.target.value })}
              required
            />
            <div className="flex justify-end gap-2">
              <PixelButton type="button" variant="secondary" onClick={() => setEditCat(null)}>Cancel</PixelButton>
              <PixelButton type="submit" loading={savingCat}>Save Category</PixelButton>
            </div>
          </form>
        )}
      </PixelModal>

      <PixelModal open={Boolean(editOpt)} onClose={() => setEditOpt(null)} title="Edit Dropdown Item">
        {editOpt && (
          <form onSubmit={handleUpdateOption} className="space-y-4">
            <PixelInput
              label="Name *"
              value={editOpt.name}
              onChange={(e) => setEditOpt({ ...editOpt, name: e.target.value })}
              required
            />
            {editOpt.option_type === 'model' && (
              <PixelInput
                label="Brand (Optional)"
                value={editOpt.parent_brand}
                onChange={(e) => setEditOpt({ ...editOpt, parent_brand: e.target.value })}
              />
            )}
            <div className="flex justify-end gap-2">
              <PixelButton type="button" variant="secondary" onClick={() => setEditOpt(null)}>Cancel</PixelButton>
              <PixelButton type="submit" loading={savingOpt}>Save</PixelButton>
            </div>
          </form>
        )}
      </PixelModal>
    </div>
  )
}
