import React, { useEffect, useState } from 'react'
import { CheckCircle2, Download, LayoutGrid, Save, Sliders, Smartphone, Store } from 'lucide-react'
import { apiPatch } from '../lib/api'
import { DEFAULT_DASHBOARD_WIDGETS, DEFAULT_FEATURE_SETTINGS, useShop } from '../context/ShopContext'
import { useTheme, type ThemeMode } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { usePwaInstallPrompt } from '../lib/hooks'
import type { DashboardWidgetSettings, FeatureSettings } from '../types/database'
import {
  PageHeader,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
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
  { key: 'backup_restore', label: '18. Backup & Restore', desc: 'Full 21-table JSON backup & safe restore tools' },
  { key: 'dark_mode', label: '19. Dark Mode Support', desc: 'Allow switching to Material You Dark theme' },
  { key: 'allow_negative_stock', label: 'Allow Negative Stock Billing', desc: 'Optional override to permit billing when stock hits 0' },
]

const WIDGET_TOGGLE_LIST: Array<{ key: keyof DashboardWidgetSettings; label: string }> = [
  { key: 'show_payment_breakdown', label: 'Show Cash / UPI / Card Received Breakdown' },
  { key: 'show_outstanding_dues', label: 'Show Customer Outstanding Due Summary' },
  { key: 'show_daily_closing', label: 'Show Daily Cash Closing Status Badge' },
  { key: 'show_recent_purchases', label: 'Show Recent Purchases Panel' },
  { key: 'show_quick_modules', label: 'Show Shop Operations Module Grid' },
]

export function SettingsPage() {
  const { shop, features, dashboardWidgets, refreshShop, getSettingValue } = useShop()
  const { theme, setTheme } = useTheme()
  const { showToast } = useToast()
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
  const [savingShop, setSavingShop] = useState(false)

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

  const handleSaveShop = async (e?: React.FormEvent) => {
    e?.preventDefault()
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
        },
      })
      if (!localFeatures.dark_mode && theme === 'dark') {
        setTheme('light')
      }
      await refreshShop()
      showToast('Settings & feature toggles saved persistently!', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings', 'error')
    } finally {
      setSavingShop(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop Settings & Feature Controls"
        subtitle="Configure Galaxy Mobiles business profile, theme, optional module switches, and dashboard widgets"
        breadcrumbs={[{ label: 'Settings' }]}
        actions={
          <PixelButton onClick={() => handleSaveShop()} loading={savingShop}>
            <Save className="h-4 w-4" />
            Save All Settings
          </PixelButton>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <PixelCard className="space-y-4 p-6">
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

        <PixelCard className="p-6 lg:col-span-2">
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

      {/* Feature ON/OFF Switches */}
      <PixelCard className="p-6 space-y-4">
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
    </div>
  )
}
