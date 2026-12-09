import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Printer, Search, Sparkles } from 'lucide-react'
import { jsPDF } from 'jspdf'
import { apiGetWithCache, apiPatch } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatINR } from '../lib/format'
import type { Product } from '../types/database'
import {
  PageHeader,
  PaginationBar,
  PixelButton,
  PixelCard,
  PixelInput,
} from '../components/ui/PixelComponents'

/**
 * Computes valid EAN-13 Mod-10 check digit for a 12-digit numeric prefix.
 */
function calculateEan13CheckDigit(first12: string): string {
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const digit = Number(first12[i] || 0)
    sum += i % 2 === 0 ? digit : digit * 3
  }
  const mod = sum % 10
  return String(mod === 0 ? 0 : 10 - mod)
}

/**
 * Deterministic vector barcode SVG (visual Code-39/Code-128 style bars with clear encoding)
 * so printed labels show crisp stripes rather than a tiny icon.
 */
function BarcodeVector({ value }: { value: string }) {
  const clean = value || '000000'
  const bars: number[] = []
  // Start guard
  bars.push(2, 1, 2, 1)
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i)
    bars.push(((code >> 5) & 1) + 1, ((code >> 4) & 1) + 1, ((code >> 3) & 1) + 1, ((code >> 2) & 1) + 1, (code & 3) === 0 ? 2 : 1)
  }
  // Stop guard
  bars.push(2, 1, 2)

  let x = 4
  const rects: Array<{ x: number; w: number }> = []
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) {
      rects.push({ x, w: w * 1.4 })
    }
    x += w * 1.4
  })

  return (
    <svg
      viewBox={`0 0 ${Math.max(x + 4, 80)} 36`}
      className="mx-auto h-9 w-full max-w-[170px]"
      role="img"
      aria-label={`Barcode ${clean}`}
    >
      <rect x="0" y="0" width="100%" height="100%" fill="#ffffff" />
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y="2" width={r.w} height="30" fill="#000000" />
      ))}
    </svg>
  )
}

export function BarcodeManagementPage() {
  const { shop, health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()

  const cachedProds = readCache<{ products: Product[] }>('products')
  const [products, setProducts] = useState<Product[]>(cachedProds?.products || [])
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 150)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [editingBarcode, setEditingBarcode] = useState<Record<string, string>>(() =>
    Object.fromEntries((cachedProds?.products || []).map((p) => [p.id, p.barcode || '']))
  )
  const [copiesMap, setCopiesMap] = useState<Record<string, number>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const pageSize = 8

  const loadProducts = useCallback(async () => {
    if (!health.ok) return
    try {
      const { data: res } = await apiGetWithCache<{ products: Product[] }>('products', '/api/products')
      const list = res.products || []
      setProducts(list)
      setEditingBarcode(Object.fromEntries(list.map((p) => [p.id, p.barcode || ''])))
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load products', 'error')
    }
  }, [health.ok, showToast])

  useEffect(() => {
    loadProducts()
  }, [loadProducts, syncTick])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    if (!q) return products
    return products.filter((p) =>
      [p.name, p.brand, p.sku, p.barcode, p.imei_number]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    )
  }, [products, debouncedSearch])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  const generateValidEan13 = (prodId: string) => {
    const base12 = `890${String(Math.floor(100000000 + Math.random() * 899999999))}`
    const ean13 = `${base12}${calculateEan13CheckDigit(base12)}`
    setEditingBarcode((prev) => ({ ...prev, [prodId]: ean13 }))
  }

  const saveBarcode = async (p: Product) => {
    const nextCode = (editingBarcode[p.id] || '').trim()
    if (nextCode) {
      const dup = products.find((other) => other.id !== p.id && (other.barcode || '').trim().toLowerCase() === nextCode.toLowerCase())
      if (dup) {
        showToast(`Barcode "${nextCode}" is already assigned to "${dup.name}".`, 'error')
        return
      }
    }
    const ok = await confirm({
      title: p.barcode ? 'Update Product Barcode?' : 'Save New Barcode?',
      message: nextCode
        ? `Assign barcode "${nextCode}" to "${p.name}"?`
        : `Warning: Clear existing barcode from "${p.name}"?`,
      confirmLabel: 'Save Barcode',
      tone: !nextCode || p.barcode ? 'warning' : 'primary',
    })
    if (!ok) return
    setSavingId(p.id)
    try {
      await apiPatch(`/api/products/${p.id}`, { barcode: nextCode })
      showToast(`Barcode saved for "${p.name}"`, 'success')
      triggerSyncRefresh()
      await loadProducts()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update barcode', 'error')
    } finally {
      setSavingId(null)
    }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const labelsToPrint = useMemo(() => {
    const picked = products.filter((p) => selectedIds.includes(p.id))
    const expanded: Product[] = []
    for (const p of picked) {
      const count = Math.max(Math.min(Number(copiesMap[p.id] || 1), 30), 1)
      for (let i = 0; i < count; i++) expanded.push(p)
    }
    return expanded
  }, [products, selectedIds, copiesMap])

  const handleDownloadLabelsPdf = () => {
    if (labelsToPrint.length === 0) return
    const doc = new jsPDF({ unit: 'mm', format: 'a4' })
    const cols = 3
    const cellW = 60
    const cellH = 34
    const startX = 12
    const startY = 14
    const gap = 3

    labelsToPrint.forEach((p, idx) => {
      const posInPage = idx % 24
      if (idx > 0 && posInPage === 0) doc.addPage()
      const col = posInPage % cols
      const row = Math.floor(posInPage / cols)
      const x = startX + col * (cellW + gap)
      const y = startY + row * (cellH + gap)

      doc.setDrawColor(180)
      doc.rect(x, y, cellW, cellH)
      doc.setFontSize(7)
      doc.setFont('helvetica', 'bold')
      doc.text((shop?.name || 'GALAXY MOBILES').toUpperCase(), x + cellW / 2, y + 5, { align: 'center' })

      doc.setFontSize(8.5)
      doc.text(p.name.slice(0, 28), x + cellW / 2, y + 10.5, { align: 'center' })

      const code = editingBarcode[p.id] || p.barcode || p.sku
      // Draw crisp barcode stripes in PDF
      let bx = x + 10
      const maxBx = x + cellW - 10
      for (let c = 0; c < code.length && bx < maxBx; c++) {
        const ch = code.charCodeAt(c)
        for (let bit = 0; bit < 4 && bx < maxBx; bit++) {
          const w = ((ch >> bit) & 1) ? 0.85 : 0.45
          if ((c + bit) % 2 === 0) doc.rect(bx, y + 13, w, 9, 'F')
          bx += w + 0.35
        }
      }

      doc.setFontSize(7.5)
      doc.setFont('courier', 'normal')
      doc.text(code, x + cellW / 2, y + 25.5, { align: 'center' })

      doc.setFontSize(10)
      doc.setFont('helvetica', 'bold')
      doc.text(formatINR(p.selling_price), x + cellW / 2, y + 31, { align: 'center' })
    })

    doc.save(`galaxy-barcode-labels-${labelsToPrint.length}.pdf`)
    showToast('Barcode sheet PDF downloaded', 'success')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Barcode Management"
        subtitle="Assign, generate valid EAN-13 barcodes, and print or download price labels"
        breadcrumbs={[{ label: 'Barcode Management' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton size="sm" variant="secondary" disabled={labelsToPrint.length === 0} onClick={handleDownloadLabelsPdf}>
              <Download className="h-4 w-4" />
              Labels PDF ({labelsToPrint.length})
            </PixelButton>
            <PixelButton size="sm" disabled={labelsToPrint.length === 0} onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Labels ({labelsToPrint.length})
            </PixelButton>
          </div>
        }
      />

      <PixelCard className="no-print p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex-1 min-w-[220px]">
          <PixelInput
            placeholder="Search product by name, SKU, or barcode…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>
        <div className="flex items-center gap-2">
          <PixelButton
            size="sm"
            variant="tonal"
            onClick={() => setSelectedIds(filtered.map((p) => p.id))}
            disabled={filtered.length === 0}
          >
            Select Visible
          </PixelButton>
          {selectedIds.length > 0 && (
            <PixelButton size="sm" variant="secondary" onClick={() => setSelectedIds([])}>
              Clear ({selectedIds.length})
            </PixelButton>
          )}
        </div>
      </PixelCard>

      <PixelCard className="no-print overflow-hidden">
        {/* Mobile Cards */}
        <div className="divide-y divide-[var(--pixel-border)] sm:hidden">
          {paginated.map((p) => (
            <div key={p.id} className="p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(p.id)}
                    onChange={() => toggleSelect(p.id)}
                    className="mt-1 h-4 w-4 accent-[#0b57d0]"
                  />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-sm text-[var(--pixel-text)]">{p.name}</p>
                    <p className="text-xs text-[var(--pixel-text-muted)]">SKU: {p.sku} • {formatINR(p.selling_price)}</p>
                  </div>
                </label>
                {selectedIds.includes(p.id) && (
                  <input
                    type="number"
                    min="1"
                    max="30"
                    aria-label="Copies"
                    value={copiesMap[p.id] ?? 1}
                    onChange={(e) => setCopiesMap((prev) => ({ ...prev, [p.id]: Math.max(Number(e.target.value || 1), 1) }))}
                    className="h-9 w-16 rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] px-2 text-center text-base"
                  />
                )}
              </div>
              <PixelInput
                value={editingBarcode[p.id] ?? ''}
                onChange={(e) => setEditingBarcode((prev) => ({ ...prev, [p.id]: e.target.value }))}
                placeholder="Enter or generate EAN-13 barcode…"
              />
              <div className="flex gap-2 justify-end">
                <PixelButton size="sm" variant="tonal" onClick={() => generateValidEan13(p.id)}>
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate
                </PixelButton>
                <PixelButton size="sm" loading={savingId === p.id} onClick={() => saveBarcode(p)}>
                  Save
                </PixelButton>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
              <tr>
                <th className="px-4 py-3.5">Print</th>
                <th className="px-4 py-3.5">Product / SKU</th>
                <th className="px-4 py-3.5">Price</th>
                <th className="px-4 py-3.5">Barcode Value</th>
                <th className="px-4 py-3.5">Copies</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginated.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(p.id)}
                      onChange={() => toggleSelect(p.id)}
                      className="h-4 w-4 accent-[#1a73e8]"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-white">{p.name}</p>
                    <p className="text-xs text-slate-500">SKU: {p.sku}</p>
                  </td>
                  <td className="px-4 py-3 font-bold">{formatINR(p.selling_price)}</td>
                  <td className="px-4 py-3">
                    <input
                      type="text"
                      value={editingBarcode[p.id] ?? ''}
                      onChange={(e) => setEditingBarcode((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      placeholder="Enter or generate EAN-13 barcode…"
                      className="h-9 w-48 rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={copiesMap[p.id] ?? 1}
                      onChange={(e) => setCopiesMap((prev) => ({ ...prev, [p.id]: Math.max(Number(e.target.value || 1), 1) }))}
                      className="h-9 w-16 rounded-xl border border-slate-200 bg-white px-2 text-center text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <PixelButton size="sm" variant="tonal" onClick={() => generateValidEan13(p.id)}>
                      <Sparkles className="h-3.5 w-3.5" />
                      Generate
                    </PixelButton>
                    <PixelButton size="sm" loading={savingId === p.id} onClick={() => saveBarcode(p)}>
                      Save
                    </PixelButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={page}
          totalPages={totalPages}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setPage}
        />
      </PixelCard>

      {/* Printable Label Sheet */}
      {labelsToPrint.length > 0 && (
        <div className="space-y-3">
          <h3 className="no-print text-sm font-bold">Label Print Preview</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {labelsToPrint.map((p, idx) => {
              const code = editingBarcode[p.id] || p.barcode || p.sku
              return (
                <div
                  key={`${p.id}-${idx}`}
                  className="rounded-xl border border-dashed border-slate-400 bg-white p-3 text-center text-slate-900 break-inside-avoid"
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider">{shop?.name || 'GALAXY MOBILES'}</p>
                  <p className="mt-0.5 truncate text-xs font-bold">{p.name}</p>
                  <div className="my-1.5">
                    <BarcodeVector value={code} />
                    <p className="mt-0.5 font-mono text-[11px]">{code}</p>
                  </div>
                  <p className="text-sm font-bold">{formatINR(p.selling_price)}</p>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
