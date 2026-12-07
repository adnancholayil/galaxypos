import { useCallback, useEffect, useMemo, useState } from 'react'
import { Barcode, Printer, Search, Sparkles } from 'lucide-react'
import { apiGet, apiPatch } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatINR } from '../lib/format'
import type { Product } from '../types/database'
import { PageHeader, PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function BarcodeManagementPage() {
  const { shop, health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()

  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [editingBarcode, setEditingBarcode] = useState<Record<string, string>>({})
  const [savingId, setSavingId] = useState<string | null>(null)

  const loadProducts = useCallback(async () => {
    if (!health.ok) return
    const res = await apiGet<{ products: Product[] }>('/api/products')
    const list = res.products || []
    setProducts(list)
    setEditingBarcode(Object.fromEntries(list.map((p) => [p.id, p.barcode || ''])))
  }, [health.ok])

  useEffect(() => {
    loadProducts()
  }, [loadProducts, syncTick])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return products
    return products.filter((p) =>
      [p.name, p.brand, p.sku, p.barcode, p.imei_number]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    )
  }, [products, search])

  const generateEan13Like = (prodId: string) => {
    const digits = `890${Math.floor(100000000 + Math.random() * 900000000)}1`
    setEditingBarcode((prev) => ({ ...prev, [prodId]: digits }))
  }

  const saveBarcode = async (p: Product) => {
    setSavingId(p.id)
    try {
      await apiPatch(`/api/products/${p.id}`, { barcode: editingBarcode[p.id] || '' })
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

  const labelsToPrint = products.filter((p) => selectedIds.includes(p.id))

  return (
    <div className="space-y-5">
      <PageHeader
        title="Barcode Management"
        subtitle="Assign, generate, and print price/barcode labels for shop items"
        breadcrumbs={[{ label: 'Barcode Management' }]}
        actions={
          <PixelButton disabled={labelsToPrint.length === 0} onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print Selected Labels ({labelsToPrint.length})
          </PixelButton>
        }
      />

      <PixelCard className="no-print p-4">
        <PixelInput
          placeholder="Search product by name, SKU, or barcode…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
        />
      </PixelCard>

      <PixelCard className="no-print overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
              <tr>
                <th className="px-4 py-3.5">Print</th>
                <th className="px-4 py-3.5">Product / SKU</th>
                <th className="px-4 py-3.5">Price</th>
                <th className="px-4 py-3.5">Barcode Value</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((p) => (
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
                      placeholder="Enter or generate barcode…"
                      className="h-9 w-48 rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <PixelButton size="sm" variant="tonal" onClick={() => generateEan13Like(p.id)}>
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
      </PixelCard>

      {/* Printable Label Sheet */}
      {labelsToPrint.length > 0 && (
        <div className="space-y-3">
          <h3 className="no-print text-sm font-bold">Label Print Preview</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {labelsToPrint.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-dashed border-slate-400 bg-white p-3 text-center text-slate-900"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider">{shop?.name || 'GALAXY MOBILES'}</p>
                <p className="mt-0.5 truncate text-xs font-bold">{p.name}</p>
                <div className="my-1.5 flex items-center justify-center gap-1 font-mono text-xs">
                  <Barcode className="h-5 w-5" />
                  <span>{editingBarcode[p.id] || p.barcode || p.sku}</span>
                </div>
                <p className="text-sm font-bold">{formatINR(p.selling_price)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
