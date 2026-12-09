import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, ShieldCheck } from 'lucide-react'
import { apiGetWithCache } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useShop } from '../context/ShopContext'
import { useDebouncedValue } from '../lib/hooks'
import { formatISTDate } from '../lib/format'
import type { SaleItem } from '../types/database'
import {
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelCard,
  PixelInput,
  TableSkeleton,
} from '../components/ui/PixelComponents'

export function WarrantyTrackingPage() {
  const { health, isOnline, syncTick } = useShop()
  const navigate = useNavigate()

  const cachedWarranty = readCache<{ warrantyItems: SaleItem[] }>('warranty')
  const [items, setItems] = useState<SaleItem[]>(cachedWarranty?.warrantyItems || [])
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 160)
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedWarranty)

  const loadWarranty = useCallback(async () => {
    if (!health.ok && isOnline) {
      setLoading(false)
      return
    }
    try {
      const { data } = await apiGetWithCache<{ warrantyItems: SaleItem[] }>('warranty', '/api/warranty')
      setItems(data.warrantyItems || [])
    } catch {
      // ignore if offline without cache
    } finally {
      setLoading(false)
    }
  }, [health.ok, isOnline])

  useEffect(() => {
    loadWarranty()
  }, [loadWarranty, syncTick])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    if (!q) return items
    return items.filter((i) =>
      [
        i.product_name,
        i.imei_number,
        i.serial_number,
        i.sku,
        i.sales?.invoice_number,
        i.sales?.customer_name,
        i.sales?.customer_phone,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    )
  }, [items, debouncedSearch])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Warranty Tracking"
        subtitle="Verify warranty coverage by IMEI, serial number, invoice #, or customer phone"
        breadcrumbs={[{ label: 'Warranty Tracking' }]}
      />

      <PixelCard className="p-4">
        <PixelInput
          placeholder="Search IMEI, serial number, invoice #, customer name or phone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
        />
      </PixelCard>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-7 w-7" />}
          title="No warranty records found"
          description="Products sold with warranty months (> 0) appear here automatically for IMEI/bill verification."
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Invoice & Sale Date</th>
                  <th className="px-4 py-3.5">Customer</th>
                  <th className="px-4 py-3.5">Product & IMEI / S/N</th>
                  <th className="px-4 py-3.5">Warranty</th>
                  <th className="px-4 py-3.5">Valid Until</th>
                  <th className="px-4 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginated.map((item) => {
                  const saleDate = new Date(item.sales?.sale_date || item.created_at)
                  const expiry = new Date(saleDate)
                  expiry.setMonth(expiry.getMonth() + item.warranty_months)
                  const isActive = expiry.getTime() >= Date.now() && item.sales?.status === 'completed'
                  return (
                    <tr key={item.id}>
                      <td className="px-4 py-3.5 text-xs">
                        <button
                          type="button"
                          onClick={() => navigate(`/sales/invoice/${item.sale_id}`)}
                          className="font-bold text-[#1a73e8] hover:underline cursor-pointer"
                        >
                          {item.sales?.invoice_number || 'Invoice'}
                        </button>
                        <div className="text-slate-500">{formatISTDate(saleDate)}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium">{item.sales?.customer_name || 'Walk-in'}</p>
                        <p className="text-xs text-slate-500">{item.sales?.customer_phone}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold">{item.product_name}</p>
                        <p className="text-xs text-slate-500">
                          {item.imei_number ? `IMEI: ${item.imei_number}` : item.serial_number ? `S/N: ${item.serial_number}` : `SKU: ${item.sku}`}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold">{item.warranty_months} Months</td>
                      <td className="px-4 py-3.5 text-xs">{formatISTDate(expiry)}</td>
                      <td className="px-4 py-3.5">
                        <PixelBadge tone={isActive ? 'green' : 'red'}>
                          {isActive ? 'Active' : 'Expired / Void'}
                        </PixelBadge>
                      </td>
                    </tr>
                  )
                })}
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
      )}
    </div>
  )
}
