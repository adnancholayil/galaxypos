import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react'
import { apiDownload, apiGet, apiPost } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { downloadTextFile, toISTDateString } from '../lib/format'
import type { Product, ProductCategory } from '../types/database'
import {
  PageHeader,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelSelect,
} from '../components/ui/PixelComponents'

const IMPORT_FIELDS = [
  { key: 'name', label: 'Product Name *' },
  { key: 'brand', label: 'Brand' },
  { key: 'category', label: 'Category' },
  { key: 'model', label: 'Model' },
  { key: 'variant', label: 'Variant' },
  { key: 'sku', label: 'SKU' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'imei', label: 'IMEI / Serial' },
  { key: 'purchase_price', label: 'Purchase Price' },
  { key: 'selling_price', label: 'Selling Price' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'supplier', label: 'Supplier' },
  { key: 'location', label: 'Location' },
  { key: 'warranty', label: 'Warranty (Months)' },
] as const

const EXPORT_DATASETS = [
  { id: 'products', label: 'Products Catalog' },
  { id: 'variants', label: 'Product Variants' },
  { id: 'inventory', label: 'Current Inventory Valuation' },
  { id: 'imeis', label: 'IMEI / Serial Records' },
  { id: 'stock_movements', label: 'Stock Movements' },
  { id: 'sales', label: 'Sales Invoices' },
  { id: 'sale_items', label: 'Sale Line Items' },
  { id: 'purchases', label: 'Purchases' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'customers', label: 'Customers' },
  { id: 'services', label: 'Service Catalog' },
  { id: 'repair_jobs', label: 'Repair Jobs' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'payments', label: 'Payments Ledger' },
  { id: 'daily_closing', label: 'Daily Cash Closings' },
]

export function ProductImportExportPage() {
  const { health, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const fileRef = useRef<HTMLInputElement>(null)

  const [existingSkus, setExistingSkus] = useState<Set<string>>(new Set())
  const [categories, setCategories] = useState<ProductCategory[]>([])

  // Import state
  const [fileName, setFileName] = useState('')
  const [headers, setHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<{
    imported: number
    failed: number
    errors: Array<{ row: number; error: string }>
  } | null>(null)

  // Export state
  const [exportDataset, setExportDataset] = useState('products')
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'csv'>('xlsx')
  const [exportStart, setExportStart] = useState('')
  const [exportEnd, setExportEnd] = useState('')
  const [exportCatId, setExportCatId] = useState('all')
  const [exporting, setExporting] = useState(false)

  useUnsavedChangesWarning(rawRows.length > 0 && !importResult, {
    title: 'Discard Pending Product Import?',
    message: 'You loaded a spreadsheet ready to import. Going back or leaving now will discard it.',
  })

  useEffect(() => {
    if (!health.ok) return
    Promise.all([
      apiGet<{ products: Product[] }>('/api/products?includeInactive=true'),
      apiGet<{ categories: ProductCategory[] }>('/api/categories'),
    ])
      .then(([pRes, cRes]) => {
        setExistingSkus(new Set((pRes.products || []).map((p) => p.sku.toLowerCase())))
        setCategories(cRes.categories || [])
      })
      .catch(() => {})
  }, [health.ok])

  const autoMapColumns = (cols: string[]) => {
    const next: Record<string, string> = {}
    for (const f of IMPORT_FIELDS) {
      const match = cols.find((c) => {
        const clean = c.toLowerCase().replace(/[^a-z0-9]/g, '')
        const keyClean = f.key.replace(/_/g, '')
        return (
          clean === keyClean ||
          clean.includes(keyClean) ||
          (f.key === 'name' && clean.includes('product')) ||
          (f.key === 'imei' && (clean.includes('imei') || clean.includes('serial'))) ||
          (f.key === 'purchase_price' && (clean.includes('buy') || clean.includes('cost') || clean.includes('purchase'))) ||
          (f.key === 'selling_price' && (clean.includes('sell') || clean.includes('mrp') || clean.includes('price')))
        )
      })
      next[f.key] = match || ''
    }
    setMapping(next)
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportResult(null)
    setFileName(file.name)
    try {
      let res: { headers: string[]; rows: Record<string, string>[] }
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const buf = await file.arrayBuffer()
        const bytes = new Uint8Array(buf)
        let bin = ''
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
        const base64 = btoa(bin)
        res = await apiPost('/api/import/preview', { fileName: file.name, format: 'xlsx', base64 })
      } else {
        const text = await file.text()
        res = await apiPost('/api/import/preview', { fileName: file.name, format: 'csv', text })
      }
      setHeaders(res.headers || [])
      setRawRows(res.rows || [])
      autoMapColumns(res.headers || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not parse file', 'error')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const mappedPreview = useMemo(() => {
    const seenSkus = new Set<string>()
    return rawRows.map((row, idx) => {
      const obj: Record<string, string> = {}
      for (const f of IMPORT_FIELDS) {
        const srcCol = mapping[f.key]
        obj[f.key] = srcCol ? String(row[srcCol] ?? '').trim() : ''
      }
      const errors: string[] = []
      if (!obj.name) errors.push('Missing product name')
      const skuLower = obj.sku.toLowerCase()
      if (skuLower) {
        if (existingSkus.has(skuLower)) errors.push('Duplicate SKU already exists')
        if (seenSkus.has(skuLower)) errors.push('Duplicate SKU inside file')
        seenSkus.add(skuLower)
      }
      if (Number(obj.purchase_price || 0) < 0 || Number(obj.selling_price || 0) < 0) {
        errors.push('Negative price')
      }
      return { rowNum: idx + 2, data: obj, errors }
    })
  }, [rawRows, mapping, existingSkus])

  const validRows = useMemo(() => mappedPreview.filter((r) => r.errors.length === 0), [mappedPreview])

  const handleConfirmImport = async () => {
    if (validRows.length === 0) return
    const ok = await confirm({
      title: 'Confirm Bulk Product Import?',
      message: `Import ${validRows.length} product row(s) into Galaxy Mobiles inventory?`,
      confirmLabel: `Import ${validRows.length} Items`,
      tone: 'primary',
    })
    if (!ok) return
    setImporting(true)
    try {
      const res = await apiPost<{
        imported: number
        failed: number
        errors: Array<{ row: number; error: string }>
      }>('/api/import/commit', {
        rows: validRows.map((v) => v.data),
      })
      setImportResult(res)
      showToast(`Imported ${res.imported} products! ${res.failed > 0 ? `(${res.failed} failed)` : ''}`, 'success')
      triggerSyncRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk import failed', 'error')
    } finally {
      setImporting(false)
    }
  }

  const downloadTemplateCsv = () => {
    const sample =
      'Product Name,Brand,Category,Model,Variant,SKU,Barcode,IMEI,Purchase Price,Selling Price,Quantity,Supplier,Location,Warranty\n' +
      'Galaxy A55 5G,Samsung,Smartphones,SM-A556E,,SAM-A55-128,8806095123456,359988776655441,28000,32999,1,Samsung Dist,Display Shelf,12\n' +
      'Tempered Glass iPhone 15,Spigen,Tempered Glass,iP15,Privacy Glass (Premium),TG-IP15-PRV,8809811223344,,180,499,20,Mobile Access Hub,Rack 1,0\n'
    downloadTextFile('galaxy-mobiles-import-template.csv', sample, 'text/csv;charset=utf-8;')
  }

  const handleDownloadExport = async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams({ format: exportFormat })
      if (exportStart || exportEnd) {
        params.set('start', exportStart || exportEnd)
        params.set('end', exportEnd || exportStart)
      }
      if (exportCatId !== 'all') {
        params.set('categoryId', exportCatId)
      }
      await apiDownload(
        `/api/export/${exportDataset}?${params.toString()}`,
        `galaxy-mobiles-${exportDataset}-${toISTDateString()}.${exportFormat}`
      )
      showToast(`Exported ${exportDataset}.${exportFormat} cleanly!`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed', 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Excel & CSV Import / Export"
        subtitle="Bulk import inventory with column mapping & duplicate detection, or export filtered XLSX/CSV sheets"
        backTo="/products"
        breadcrumbs={[{ label: 'Products', to: '/products' }, { label: 'Import / Export' }]}
        actions={
          <PixelButton variant="tonal" onClick={downloadTemplateCsv}>
            <Download className="h-4 w-4" />
            Download Sample Template
          </PixelButton>
        }
      />

      {/* Export Center */}
      <PixelCard className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-extrabold">Excel (.xlsx) &amp; CSV Export Center</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
          <PixelSelect label="Dataset" value={exportDataset} onChange={(e) => setExportDataset(e.target.value)}>
            {EXPORT_DATASETS.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </PixelSelect>
          <PixelSelect label="Format" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as 'xlsx' | 'csv')}>
            <option value="xlsx">Excel Workbook (.xlsx)</option>
            <option value="csv">CSV Spreadsheet (.csv)</option>
          </PixelSelect>
          <PixelInput label="From Date (Optional)" type="date" value={exportStart} onChange={(e) => setExportStart(e.target.value)} />
          <PixelInput label="To Date (Optional)" type="date" value={exportEnd} onChange={(e) => setExportEnd(e.target.value)} />
          <PixelSelect label="Category Filter" value={exportCatId} onChange={(e) => setExportCatId(e.target.value)}>
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </PixelSelect>
        </div>
        <div className="flex justify-end">
          <PixelButton loading={exporting} onClick={handleDownloadExport}>
            <Download className="h-4 w-4" />
            Download {exportFormat.toUpperCase()}
          </PixelButton>
        </div>
      </PixelCard>

      {/* Bulk Product Import */}
      <PixelCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold">Bulk Product Import (.xlsx / .csv)</h2>
            <p className="text-xs text-[var(--pixel-text-muted)]">
              Reads file, maps columns, validates rows, detects duplicate SKUs, and previews before importing without overwriting existing items.
            </p>
          </div>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={handleFileChange} />
          <PixelButton variant="tonal" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" />
            Upload XLSX or CSV
          </PixelButton>
        </div>

        {headers.length > 0 && (
          <div className="space-y-4">
            <p className="text-xs font-bold text-[#0b57d0]">
              File loaded: {fileName} ({rawRows.length} rows) — Map Columns:
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {IMPORT_FIELDS.map((f) => (
                <PixelSelect
                  key={f.key}
                  label={f.label}
                  value={mapping[f.key] || ''}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                >
                  <option value="">-- Skip --</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </PixelSelect>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--pixel-surface-container)] p-3.5 text-xs">
              <div className="flex flex-wrap gap-3 font-bold">
                <span className="text-emerald-600">{validRows.length} Valid Ready</span>
                <span className="text-rose-600">{mappedPreview.length - validRows.length} Errors / Duplicates</span>
              </div>
              <PixelButton loading={importing} disabled={validRows.length === 0} onClick={handleConfirmImport}>
                Confirm &amp; Import {validRows.length} Valid Products
              </PixelButton>
            </div>

            <div className="max-h-80 overflow-auto rounded-2xl border border-[var(--pixel-border)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--pixel-surface-container)] uppercase text-[var(--pixel-text-muted)]">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Product Name</th>
                    <th className="px-3 py-2">SKU</th>
                    <th className="px-3 py-2 text-right">Buy / Sell</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pixel-border)]">
                  {mappedPreview.slice(0, 100).map((r) => (
                    <tr key={r.rowNum}>
                      <td className="px-3 py-2">{r.rowNum}</td>
                      <td className="px-3 py-2 font-bold">{r.data.name || '—'}</td>
                      <td className="px-3 py-2">{r.data.sku || 'Auto'}</td>
                      <td className="px-3 py-2 text-right">₹{r.data.purchase_price || 0} / ₹{r.data.selling_price || 0}</td>
                      <td className="px-3 py-2 text-right">{r.data.quantity || 0}</td>
                      <td className="px-3 py-2">
                        {r.errors.length === 0 ? (
                          <PixelBadge tone="green">
                            <CheckCircle2 className="h-3 w-3 mr-1 inline" /> Valid
                          </PixelBadge>
                        ) : (
                          <PixelBadge tone="red">
                            <XCircle className="h-3 w-3 mr-1 inline" /> {r.errors.join(', ')}
                          </PixelBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {importResult && (
          <div className="rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface-container)] p-4 text-xs space-y-1.5">
            <p className="font-extrabold text-sm">
              Import Summary: {importResult.imported} imported, {importResult.failed} failed
            </p>
            {importResult.errors.slice(0, 10).map((e, i) => (
              <p key={i} className="text-rose-600">Row {e.row}: {e.error}</p>
            ))}
          </div>
        )}
      </PixelCard>
    </div>
  )
}
