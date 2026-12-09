import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CreditCard, Download, MessageCircle, Printer, RefreshCw, RotateCcw, Smartphone } from 'lucide-react'
import { apiGet, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { downloadSaleInvoicePdf, getSaleInvoicePdfFile } from '../lib/invoicePdf'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS } from '../lib/format'
import type { PaymentMethod, Sale, SaleItem, Shop } from '../types/database'
import {
  CreatorTag,
  PageHeader,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
} from '../components/ui/PixelComponents'

export function SaleInvoicePage() {
  const { id } = useParams<{ id: string }>()
  const { shop, loading: shopLoading, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [sale, setSale] = useState<Sale | null>(null)
  const [items, setItems] = useState<SaleItem[]>([])
  const [printMode, setPrintMode] = useState<'a4' | 'thermal'>('a4')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [reversalOpen, setReversalOpen] = useState(false)
  const [reversalType, setReversalType] = useState<'cancelled' | 'refunded'>('refunded')
  const [reversalReason, setReversalReason] = useState('')
  const [reversing, setReversing] = useState(false)

  const [collectOpen, setCollectOpen] = useState(false)
  const [collectAmt, setCollectAmt] = useState('')
  const [collectMethod, setCollectMethod] = useState<PaymentMethod>('cash')
  const [collecting, setCollecting] = useState(false)

  const loadInvoice = useCallback(async () => {
    if (!id) {
      setLoading(false)
      return
    }
    setLoadError(null)
    try {
      const res = await apiGet<{ sale: Sale; items: SaleItem[] }>(`/api/sales/${id}`)
      setSale(res.sale)
      setItems(res.items || [])
      setCollectAmt(String(res.sale?.balance_due || 0))
    } catch (err) {
      const cachedSales = readCache<{ sales?: Sale[] }>('sales_recent')?.sales || []
      const cachedSale = cachedSales.find((s) => s.id === id) || null
      if (cachedSale) {
        setSale(cachedSale)
        setItems([])
        setCollectAmt(String(cachedSale.balance_due || 0))
      } else {
        setSale(null)
        const msg = err instanceof Error ? err.message : 'Unable to load invoice'
        if (!msg.toLowerCase().includes('not found')) {
          setLoadError(msg)
        }
      }
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    loadInvoice()
  }, [loadInvoice])

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sale || !reversalReason.trim()) return
    setReversing(true)
    try {
      await apiPost(`/api/sales/${sale.id}/reverse`, {
        target_status: reversalType,
        reason: reversalReason.trim(),
      })
      showToast(`Invoice ${sale.invoice_number} marked as ${reversalType} and stock restored.`, 'success')
      setReversalOpen(false)
      setReversalReason('')
      triggerSyncRefresh()
      await loadInvoice()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reversal failed', 'error')
    } finally {
      setReversing(false)
    }
  }

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sale) return
    const ok = await confirm({
      title: 'Record Due Payment?',
      message: `Record ${formatINR(Number(collectAmt || 0))} (${collectMethod.toUpperCase()}) against invoice ${sale.invoice_number}?`,
      confirmLabel: 'Confirm Payment',
      tone: 'primary',
    })
    if (!ok) return
    setCollecting(true)
    try {
      await apiPost(`/api/sales/${sale.id}/collect-payment`, {
        amount: Number(collectAmt || 0),
        payment_method: collectMethod,
      })
      showToast('Payment collected!', 'success')
      setCollectOpen(false)
      triggerSyncRefresh()
      await loadInvoice()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to record payment', 'error')
    } finally {
      setCollecting(false)
    }
  }

  const fallbackShop: Shop = {
    id: sale?.shop_id || '',
    name: 'GALAXY MOBILES',
    address: '',
    phone: '',
    email: '',
    gstin: '',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    date_format: 'dd/MM/yyyy',
    invoice_prefix: 'GM',
    invoice_footer: 'Thank you for shopping at Galaxy Mobiles!',
    logo_url: '',
    created_at: '',
    updated_at: '',
  }
  const activeShop = shop || fallbackShop

  const handleWhatsAppShare = async () => {
    if (!sale) return
    try {
      const pdfFile = getSaleInvoicePdfFile(activeShop, sale, items, showCreator)
      const caption = `Invoice ${sale.invoice_number} from ${activeShop.name} • Total: ${formatINR(sale.total_amount)}`

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pdfFile] })
      ) {
        await navigator.share({
          title: `Invoice ${sale.invoice_number}`,
          text: caption,
          files: [pdfFile],
        })
        return
      }

      // Desktop / browsers without File Share API: download crisp PDF + open WhatsApp chat
      downloadSaleInvoicePdf(activeShop, sale, items, showCreator)
      const phone = (sale.customer_phone || '').replace(/\D/g, '')
      const target =
        phone.length >= 10 ? `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}` : 'https://wa.me/'
      window.open(`${target}?text=${encodeURIComponent(caption)}`, '_blank', 'noopener,noreferrer')
      showToast('Invoice PDF downloaded — attach the PDF file in WhatsApp!', 'success')
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      downloadSaleInvoicePdf(activeShop, sale, items, showCreator)
      showToast('Invoice PDF downloaded!', 'info')
    }
  }

  if (loading || (shopLoading && !shop && !sale)) {
    return <PixelCard className="p-8 text-center text-sm text-slate-500">Loading invoice…</PixelCard>
  }

  if (!sale) {
    return (
      <div className="space-y-4">
        <PageHeader title={loadError ? 'Unable to Load Invoice' : 'Invoice Not Found'} backTo="/sales/history" />
        <PixelCard className="p-8 text-center text-sm text-slate-500 space-y-3">
          <p>{loadError || 'This invoice could not be found.'}</p>
          <div className="flex justify-center gap-2">
            {loadError && (
              <PixelButton variant="tonal" onClick={loadInvoice}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </PixelButton>
            )}
            <PixelButton variant="secondary" onClick={() => navigate('/sales/history')}>
              Sales History
            </PixelButton>
          </div>
        </PixelCard>
      </div>
    )
  }

  const effectiveShop = shop || fallbackShop

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Invoice ${sale.invoice_number}`}
        subtitle={formatISTDateTime(sale.sale_date)}
        backTo="/sales/history"
        breadcrumbs={[
          { label: 'Sales History', to: '/sales/history' },
          { label: sale.invoice_number },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-full border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-0.5">
              <button
                type="button"
                onClick={() => setPrintMode('a4')}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  printMode === 'a4' ? 'bg-[#1a73e8] text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                A4 Invoice
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('thermal')}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  printMode === 'thermal' ? 'bg-[#1a73e8] text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                80mm Thermal
              </button>
            </div>
            <PixelButton variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print
            </PixelButton>
            <PixelButton onClick={() => downloadSaleInvoicePdf(effectiveShop, sale, items, showCreator)}>
              <Download className="h-4 w-4" />
              PDF
            </PixelButton>
            <PixelButton variant="tonal" onClick={handleWhatsAppShare}>
              <MessageCircle className="h-4 w-4" />
              WhatsApp
            </PixelButton>
            {sale.balance_due > 0 && sale.status === 'completed' && (
              <PixelButton variant="tonal" onClick={() => setCollectOpen(true)}>
                <CreditCard className="h-4 w-4" />
                Collect Due
              </PixelButton>
            )}
            {sale.status === 'completed' && (
              <PixelButton variant="danger" onClick={() => setReversalOpen(true)}>
                <RotateCcw className="h-4 w-4" />
                Cancel / Refund
              </PixelButton>
            )}
          </div>
        }
      />

      {printMode === 'thermal' ? (
        /* 80mm Thermal POS Receipt — explicit white paper & black ink regardless of Dark Mode */
        <div
          style={{ backgroundColor: '#ffffff', color: '#000000' }}
          className="thermal-receipt mx-auto max-w-[340px] rounded-2xl border border-slate-300 bg-white p-5 font-mono text-xs text-black shadow-sm print:max-w-[80mm] print:rounded-none print:border-0 print:p-2 print:shadow-none"
        >
          <div className="text-center border-b border-dashed border-slate-500 pb-3 space-y-0.5 text-black">
            <p className="text-base font-bold text-black">{effectiveShop.name}</p>
            {effectiveShop.address && <p className="text-black">{effectiveShop.address}</p>}
            {effectiveShop.phone && <p className="text-black">Ph: {effectiveShop.phone}</p>}
            {effectiveShop.gstin && <p className="text-black">GSTIN: {effectiveShop.gstin}</p>}
          </div>
          <div className="py-2.5 border-b border-dashed border-slate-500 space-y-0.5 text-black">
            <div className="flex justify-between">
              <span>Bill: {sale.invoice_number}</span>
              <span className="uppercase">{sale.status}</span>
            </div>
            <div>Date: {formatISTDateTime(sale.sale_date)}</div>
            <div>Cust: {sale.customer_name || 'Walk-in'} {sale.customer_phone ? `(${sale.customer_phone})` : ''}</div>
            {showCreator && sale.created_by_name && (
              <div className="text-[10px] text-neutral-700">By: {sale.created_by_name}</div>
            )}
          </div>
          <div className="py-2 border-b border-dashed border-slate-500 space-y-2 text-black">
            {items.map((item) => (
              <div key={item.id}>
                <div className="flex justify-between font-semibold">
                  <span>{item.product_name}</span>
                  <span>{formatINR(item.line_total)}</span>
                </div>
                <div className="text-[11px] text-neutral-700">
                  {item.quantity} x {formatINR(item.unit_price)}
                  {item.imei_number ? ` | IMEI:${item.imei_number}` : ''}
                  {item.warranty_months > 0 ? ` | ${item.warranty_months}m Wty` : ''}
                </div>
              </div>
            ))}
          </div>
          <div className="py-2.5 space-y-1 text-black">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatINR(sale.subtotal)}</span>
            </div>
            {sale.discount > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span>-{formatINR(sale.discount)}</span>
              </div>
            )}
            {sale.tax_amount > 0 && (
              <div className="flex justify-between">
                <span>Tax</span>
                <span>+{formatINR(sale.tax_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold border-t border-dashed border-slate-500 pt-1.5">
              <span>TOTAL</span>
              <span>{formatINR(sale.total_amount)}</span>
            </div>
            <div className="flex justify-between">
              <span>Paid ({PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method})</span>
              <span>{formatINR(sale.paid_amount ?? sale.total_amount)}</span>
            </div>
            {sale.balance_due > 0 && (
              <div className="flex justify-between font-bold">
                <span>BALANCE DUE</span>
                <span>{formatINR(sale.balance_due)}</span>
              </div>
            )}
          </div>
          <p className="pt-3 border-t border-dashed border-slate-500 text-center text-black">
            {effectiveShop.invoice_footer || 'Thank you! Visit Again.'}
          </p>
        </div>
      ) : (
        /* A4 Invoice */
        <PixelCard className="mx-auto max-w-3xl overflow-hidden p-6 sm:p-10 print:border-0 print:shadow-none">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-start dark:border-slate-800">
            <div className="flex items-start gap-3">
              {effectiveShop.logo_url ? (
                <img src={effectiveShop.logo_url} alt={effectiveShop.name} className="h-12 w-12 rounded-2xl object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1a73e8] text-white">
                  <Smartphone className="h-6 w-6" />
                </div>
              )}
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">{effectiveShop.name}</h2>
                {effectiveShop.address && <p className="text-xs text-slate-500">{effectiveShop.address}</p>}
                <p className="text-xs text-slate-500">
                  {[effectiveShop.phone && `Ph: ${effectiveShop.phone}`, effectiveShop.email, effectiveShop.gstin && `GSTIN: ${effectiveShop.gstin}`]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
              </div>
            </div>

            <div className="sm:text-right">
              <p className="text-xs font-bold uppercase tracking-wider text-[#1a73e8]">Retail Invoice</p>
              <p className="text-lg font-bold text-slate-900 dark:text-white">{sale.invoice_number}</p>
              <div className="mt-1 flex gap-1.5 sm:justify-end">
                <PixelBadge tone={sale.status === 'completed' ? 'green' : sale.status === 'refunded' ? 'amber' : 'red'}>
                  {sale.status.toUpperCase()}
                </PixelBadge>
                {sale.balance_due > 0 && <PixelBadge tone="amber">PARTIAL DUE</PixelBadge>}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 py-5 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Billed To</p>
              <p className="mt-1 font-bold text-slate-900 dark:text-white">
                {sale.customer_name || 'Walk-in Customer'}
              </p>
              {sale.customer_phone && <p className="text-xs text-slate-500">{sale.customer_phone}</p>}
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Date & Payment</p>
              <p className="mt-1 text-slate-800 dark:text-slate-200">{formatISTDateTime(sale.sale_date)}</p>
              <p className="text-xs font-medium text-slate-500">
                Method: {PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method}
              </p>
              <div className="mt-1 flex sm:justify-end">
                <CreatorTag name={sale.created_by_name} show={showCreator} prefix="Billed by" />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Item / IMEI / Warranty</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Price</th>
                  <th className="py-2.5 px-3 text-right">Tax</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="py-3 px-3 text-slate-500">{idx + 1}</td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{item.product_name}</p>
                      <p className="text-xs text-slate-500">
                        {[
                          item.brand,
                          item.model,
                          item.imei_number && `IMEI: ${item.imei_number}`,
                          item.warranty_months > 0 && `${item.warranty_months}m Warranty`,
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right">{item.quantity}</td>
                    <td className="py-3 px-3 text-right">{formatINR(item.unit_price)}</td>
                    <td className="py-3 px-3 text-right">{formatINR(item.tax_amount || 0)}</td>
                    <td className="py-3 px-3 text-right font-semibold text-slate-900 dark:text-white">
                      {formatINR(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex flex-col items-end border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="w-full max-w-xs space-y-2 text-sm">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal</span>
                <span>{formatINR(sale.subtotal)}</span>
              </div>
              {sale.discount > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Discount</span>
                  <span>- {formatINR(sale.discount)}</span>
                </div>
              )}
              {sale.tax_amount > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Tax</span>
                  <span>+ {formatINR(sale.tax_amount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                <span>Grand Total</span>
                <span>{formatINR(sale.total_amount)}</span>
              </div>
              {sale.balance_due > 0 && (
                <>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Paid</span>
                    <span>{formatINR(sale.paid_amount)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-rose-600">
                    <span>Balance Due</span>
                    <span>{formatINR(sale.balance_due)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {sale.notes && (
            <div className="mt-5 rounded-2xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
              <strong>Notes:</strong> {sale.notes}
            </div>
          )}

          {sale.reversal_reason && (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              <strong>Reversal Note ({sale.status}):</strong> {sale.reversal_reason}
            </div>
          )}

          <p className="mt-8 border-t border-slate-100 pt-4 text-center text-xs text-slate-500 dark:border-slate-800">
            {effectiveShop.invoice_footer || 'Thank you for shopping at Galaxy Mobiles!'}
          </p>
        </PixelCard>
      )}

      <div className="no-print flex justify-center gap-2">
        <PixelButton variant="tonal" onClick={() => navigate('/pos')}>
          New POS Bill
        </PixelButton>
      </div>

      {/* Collect Balance Modal */}
      <PixelModal open={collectOpen} onClose={() => setCollectOpen(false)} title="Collect Balance Payment">
        <form onSubmit={handleCollectPayment} className="space-y-4">
          <PixelInput
            label="Amount Received (₹) *"
            type="number"
            min="1"
            max={sale.balance_due}
            step="0.01"
            value={collectAmt}
            onChange={(e) => setCollectAmt(e.target.value)}
            required
          />
          <PixelSelect
            label="Payment Method"
            value={collectMethod}
            onChange={(e) => setCollectMethod(e.target.value as PaymentMethod)}
          >
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </PixelSelect>
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setCollectOpen(false)}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" loading={collecting}>
              Record Payment
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* Reversal Modal */}
      <PixelModal
        open={reversalOpen}
        onClose={() => setReversalOpen(false)}
        title="Cancel or Refund Sale"
        subtitle="Creates a reversal record and restores sold stock back to inventory."
      >
        <form onSubmit={handleReverse} className="space-y-4">
          <PixelSelect
            label="Reversal Type"
            value={reversalType}
            onChange={(e) => setReversalType(e.target.value as 'cancelled' | 'refunded')}
          >
            <option value="refunded">Refund Sale</option>
            <option value="cancelled">Cancel Sale</option>
          </PixelSelect>
          <PixelTextarea
            label="Reason (Required) *"
            rows={3}
            value={reversalReason}
            onChange={(e) => setReversalReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setReversalOpen(false)}>
              Close
            </PixelButton>
            <PixelButton type="submit" variant="danger" loading={reversing}>
              Confirm Reversal
            </PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
