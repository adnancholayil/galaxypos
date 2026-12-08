import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarClock, DatabaseBackup, Download, FileJson, FileSpreadsheet, Upload } from 'lucide-react'
import { apiDownload, apiGet, apiPost } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { downloadTextFile, toISTDateString } from '../lib/format'
import {
  runWeeklyBackupDownload,
  runWeeklyBackupToGoogleSheets,
  WEEKLY_BACKUP_DATASETS,
} from '../lib/weeklyBackup'
import { PageHeader, PixelButton, PixelCard, PixelModal } from '../components/ui/PixelComponents'

interface ValidatedBackup {
  schema_version: string
  exported_at: string
  shop_name?: string
  product_categories: unknown[]
  stock_locations?: unknown[]
  products: unknown[]
  product_variants?: unknown[]
  product_imeis?: unknown[]
  customers: unknown[]
  suppliers: unknown[]
  services: unknown[]
}

interface DryRunSummary {
  categories: number
  locations: number
  products: number
  variants: number
  imeis: number
  customers: number
  suppliers: number
  services: number
  existingProductsCount: number
  duplicateSkuConflicts: number
}

export function BackupRestorePage() {
  const { isFeatureEnabled, weeklyBackup, refreshShop, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [exporting, setExporting] = useState(false)
  const [weeklyRunning, setWeeklyRunning] = useState<'xlsx' | 'sheets' | null>(null)
  const [pendingBackup, setPendingBackup] = useState<ValidatedBackup | null>(null)
  const [dryRun, setDryRun] = useState<DryRunSummary | null>(null)
  const [restoring, setRestoring] = useState(false)

  const exportFullJsonBackup = async () => {
    setExporting(true)
    try {
      const payload = await apiGet<Record<string, unknown>>('/api/backup/export')
      downloadTextFile(
        `galaxy-mobiles-full-backup-${toISTDateString()}.json`,
        JSON.stringify(payload, null, 2),
        'application/json'
      )
      showToast('Full 21-table JSON backup downloaded!', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Backup export failed', 'error')
    } finally {
      setExporting(false)
    }
  }

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as Partial<ValidatedBackup>
      if (
        !parsed ||
        !['galaxy-mobiles-v1', 'galaxy-mobiles-v2'].includes(String(parsed.schema_version)) ||
        !Array.isArray(parsed.products)
      ) {
        throw new Error('Invalid backup format. Expected a Galaxy Mobiles v1/v2 JSON backup.')
      }
      const dry = await apiPost<{ summary: DryRunSummary }>('/api/backup/restore', {
        ...parsed,
        dryRun: true,
      })
      setDryRun(dry.summary)
      setPendingBackup(parsed as ValidatedBackup)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not validate JSON backup', 'error')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleConfirmRestore = async () => {
    if (!pendingBackup) return
    setRestoring(true)
    try {
      const res = await apiPost<Record<string, number>>('/api/backup/restore', pendingBackup)
      showToast(
        `Restored: ${res.products ?? 0} products, ${res.variants ?? 0} variants, ${res.imeis ?? 0} IMEIs, ${res.customers ?? 0} customers.`,
        'success'
      )
      setPendingBackup(null)
      setDryRun(null)
      triggerSyncRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Restore failed', 'error')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Full Backup & Safe Restore"
        subtitle="Export complete 21-table JSON system backups, validate conflicts before restoring, or download XLSX/CSV sheets"
        breadcrumbs={[{ label: 'Backup & Restore' }]}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PixelCard className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <FileJson className="h-5 w-5 text-[#0b57d0]" />
            <h2 className="text-base font-extrabold">Complete 21-Table JSON Backup &amp; Restore</h2>
          </div>
          <p className="text-xs text-[var(--pixel-text-muted)]">
            Preserves IDs, relationships, variants, IMEI records, locations, sales, returns, exchanges, closings, and settings.
          </p>
          <div className="space-y-3 pt-1">
            <PixelButton className="w-full" onClick={exportFullJsonBackup} loading={exporting}>
              <DatabaseBackup className="h-4 w-4" />
              Download Full JSON Backup
            </PixelButton>
            <input ref={fileInputRef} type="file" accept="application/json,.json" className="hidden" onChange={handleFileSelect} />
            <PixelButton variant="tonal" className="w-full" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-4 w-4" />
              Validate &amp; Restore JSON Backup File
            </PixelButton>
          </div>
        </PixelCard>

        <PixelCard className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-extrabold">Quick Excel &amp; CSV Spreadsheets</h2>
          </div>
          <div className="space-y-2.5">
            <PixelButton
              variant="secondary"
              className="w-full justify-between"
              onClick={async () => {
                try {
                  await apiDownload('/api/export/products?format=xlsx', `products-${toISTDateString()}.xlsx`)
                  showToast('Products workbook downloaded', 'success')
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Export failed', 'error')
                }
              }}
            >
              <span>Download Products Workbook (.xlsx)</span>
              <Download className="h-4 w-4" />
            </PixelButton>
            <PixelButton
              variant="secondary"
              className="w-full justify-between"
              onClick={async () => {
                try {
                  await apiDownload('/api/export/sales?format=xlsx', `sales-${toISTDateString()}.xlsx`)
                  showToast('Sales workbook downloaded', 'success')
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Export failed', 'error')
                }
              }}
            >
              <span>Download Sales Workbook (.xlsx)</span>
              <Download className="h-4 w-4" />
            </PixelButton>
            {isFeatureEnabled('excel_import_export') && (
              <PixelButton variant="tonal" className="w-full" onClick={() => navigate('/products/import')}>
                Open Full 15-Dataset XLSX/CSV Import &amp; Export Center
              </PixelButton>
            )}
          </div>
        </PixelCard>

        <PixelCard className="space-y-4 p-6 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="h-5 w-5 text-[#0b57d0]" />
              <div>
                <h2 className="text-base font-extrabold">Weekly Selected Backup &amp; Google Sheets</h2>
                <p className="text-xs text-[var(--pixel-text-muted)]">
                  Includes:{' '}
                  {weeklyBackup.datasets
                    .map((k) => WEEKLY_BACKUP_DATASETS.find((d) => d.key === k)?.label || k)
                    .join(', ')}
                </p>
              </div>
            </div>
            <PixelButton size="sm" variant="secondary" onClick={() => navigate('/settings')}>
              Configure Datasets in Settings
            </PixelButton>
          </div>
          <div className="flex flex-wrap gap-3">
            <PixelButton
              loading={weeklyRunning === 'xlsx'}
              disabled={weeklyRunning !== null}
              onClick={async () => {
                setWeeklyRunning('xlsx')
                try {
                  const res = await runWeeklyBackupDownload(weeklyBackup)
                  await refreshShop()
                  showToast(`Downloaded ${res.filename}!`, 'success')
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Weekly backup failed', 'error')
                } finally {
                  setWeeklyRunning(null)
                }
              }}
            >
              <Download className="h-4 w-4" />
              Download Weekly Workbook (.xlsx)
            </PixelButton>
            <PixelButton
              variant="tonal"
              loading={weeklyRunning === 'sheets'}
              disabled={weeklyRunning !== null}
              onClick={async () => {
                setWeeklyRunning('sheets')
                try {
                  const res = await runWeeklyBackupToGoogleSheets(weeklyBackup)
                  await refreshShop()
                  showToast(
                    res.mode === 'webhook'
                      ? `Pushed weekly backup (${res.periodStart} to ${res.periodEnd}) to Google Sheets!`
                      : `Weekly workbook downloaded & copied for Google Sheets!`,
                    'success'
                  )
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Google Sheets export failed', 'error')
                } finally {
                  setWeeklyRunning(null)
                }
              }}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Send Weekly Backup to Google Sheets
            </PixelButton>
          </div>
        </PixelCard>
      </div>

      <PixelModal
        open={Boolean(pendingBackup)}
        onClose={() => {
          setPendingBackup(null)
          setDryRun(null)
        }}
        title="Validate & Confirm Safe Restore"
        subtitle="Existing records are merged safely without automatic erasure."
      >
        {pendingBackup && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-4 text-xs space-y-1.5">
              <p><strong>Schema Version:</strong> {pendingBackup.schema_version}</p>
              <p><strong>Source Shop:</strong> {pendingBackup.shop_name || 'Galaxy Mobiles'}</p>
              <p><strong>Exported At:</strong> {pendingBackup.exported_at}</p>
              <p><strong>Products:</strong> {dryRun?.products ?? pendingBackup.products.length} (Conflicts / matching SKUs: {dryRun?.duplicateSkuConflicts ?? 0})</p>
              <p><strong>Variants / IMEIs / Locations:</strong> {dryRun?.variants ?? 0} variants • {dryRun?.imeis ?? 0} IMEIs • {dryRun?.locations ?? 0} locations</p>
              <p><strong>Customers / Suppliers / Services:</strong> {dryRun?.customers ?? 0} • {dryRun?.suppliers ?? 0} • {dryRun?.services ?? 0}</p>
            </div>
            <div className="flex justify-end gap-2">
              <PixelButton variant="secondary" onClick={() => setPendingBackup(null)}>Cancel</PixelButton>
              <PixelButton loading={restoring} onClick={handleConfirmRestore}>Confirm &amp; Restore Safely</PixelButton>
            </div>
          </div>
        )}
      </PixelModal>
    </div>
  )
}
