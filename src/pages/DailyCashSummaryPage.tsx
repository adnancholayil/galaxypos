import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Download, Lock, Printer, Search, Wallet } from 'lucide-react'
import { jsPDF } from 'jspdf'
import { apiGetWithCache, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime, roundMoney, toISTDateString } from '../lib/format'
import type { DailyCashClosing } from '../types/database'
import { PageHeader, PaginationBar, PixelBadge, PixelButton, PixelCard, PixelInput, PixelTextarea } from '../components/ui/PixelComponents'

interface CashPreview {
  cash_sales: number
  upi_sales: number
  card_sales: number
  bank_transfer_sales: number
  other_sales: number
  cash_dues_collected: number
  cash_expenses: number
  cash_refunds: number
  cash_paid_suppliers: number
}

export function DailyCashSummaryPage() {
  const { health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [date, setDate] = useState(() => toISTDateString())
  const [preview, setPreview] = useState<CashPreview>({
    cash_sales: 0,
    upi_sales: 0,
    card_sales: 0,
    bank_transfer_sales: 0,
    other_sales: 0,
    cash_dues_collected: 0,
    cash_expenses: 0,
    cash_refunds: 0,
    cash_paid_suppliers: 0,
  })
  const cacheKey = `cash_closing_${date}`
  const cachedClosing = readCache<{
    closedRecord: DailyCashClosing | null
    history: DailyCashClosing[]
    preview: CashPreview
  }>(cacheKey)
  const [closedRecord, setClosedRecord] = useState<DailyCashClosing | null>(cachedClosing?.closedRecord || null)
  const [history, setHistory] = useState<DailyCashClosing[]>(cachedClosing?.history || [])
  const [historySearch, setHistorySearch] = useState('')
  const [historyPage, setHistoryPage] = useState(1)
  const historyPageSize = 5
  const [openingCash, setOpeningCash] = useState('0')
  const [actualCash, setActualCash] = useState('')
  const [closingNotes, setClosingNotes] = useState('')
  const [closing, setClosing] = useState(false)
  const [loading, setLoading] = useState(!cachedClosing)

  useUnsavedChangesWarning(
    !closedRecord && Boolean(actualCash.trim() || closingNotes.trim()),
    {
      title: 'Leave Cash Closing?',
      message: 'You have entered cash closing numbers that are not saved yet. Going back or leaving now will discard them.',
    }
  )

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    if (!readCache(cacheKey)) setLoading(true)
    try {
      const { data: res } = await apiGetWithCache<{
        closedRecord: DailyCashClosing | null
        history: DailyCashClosing[]
        preview: CashPreview
      }>(cacheKey, `/api/cash-closing?date=${encodeURIComponent(date)}`)
      setClosedRecord(res.closedRecord || null)
      setHistory(res.history || [])
      if (res.preview) setPreview(res.preview)
      const prevClosing = (res.history || []).find((h) => h.business_date < date)
      if (!res.closedRecord && prevClosing) {
        setOpeningCash(String(prevClosing.actual_cash ?? 0))
      } else if (!res.closedRecord) {
        setOpeningCash('0')
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load daily closing', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, cacheKey, date, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const shown: CashPreview = closedRecord
    ? {
        cash_sales: Number(closedRecord.cash_sales ?? preview.cash_sales),
        upi_sales: Number(closedRecord.upi_sales ?? preview.upi_sales),
        card_sales: Number(closedRecord.card_sales ?? preview.card_sales),
        bank_transfer_sales: Number(closedRecord.bank_transfer_sales ?? preview.bank_transfer_sales),
        other_sales: preview.other_sales,
        cash_dues_collected: Number(closedRecord.cash_dues_collected ?? preview.cash_dues_collected),
        cash_expenses: Number(closedRecord.cash_expenses ?? preview.cash_expenses),
        cash_refunds: Number(closedRecord.cash_refunds ?? preview.cash_refunds),
        cash_paid_suppliers: Number(closedRecord.cash_paid_suppliers ?? preview.cash_paid_suppliers),
      }
    : preview

  const expectedCash = roundMoney(
    Number(openingCash || 0) +
      shown.cash_sales +
      shown.cash_dues_collected -
      (shown.cash_expenses + shown.cash_refunds + shown.cash_paid_suppliers)
  )
  const actualNum = actualCash === '' ? expectedCash : Number(actualCash || 0)
  const cashDifference = roundMoney(actualNum - expectedCash)
  const digitalTotal = roundMoney(shown.upi_sales + shown.card_sales + shown.bank_transfer_sales + shown.other_sales)

  const handleDownloadPdf = () => {
    const doc = new jsPDF()
    doc.setFontSize(16)
    doc.text(`GALAXY MOBILES — Daily Cash Closing (${date})`, 14, 18)
    doc.setFontSize(10)
    doc.text(closedRecord ? `Status: CLOSED (${formatISTDateTime(closedRecord.closed_at)})` : 'Status: OPEN REGISTER PREVIEW', 14, 25)
    const lines = [
      ['Opening Cash', formatINR(closedRecord ? closedRecord.opening_cash : Number(openingCash || 0))],
      ['+ Cash Sales', formatINR(shown.cash_sales)],
      ['+ Cash Dues Collected', formatINR(shown.cash_dues_collected)],
      ['- Cash Expenses', formatINR(shown.cash_expenses)],
      ['- Cash Refunds', formatINR(shown.cash_refunds)],
      ['- Cash Paid Suppliers', formatINR(shown.cash_paid_suppliers)],
      ['Expected Physical Cash', formatINR(closedRecord ? closedRecord.expected_cash : expectedCash)],
      ['Actual Counted Cash', formatINR(closedRecord ? closedRecord.actual_cash : actualNum)],
      ['Difference', formatINR(closedRecord ? closedRecord.difference : cashDifference)],
      ['Digital Receipts (UPI/Card/Bank)', formatINR(digitalTotal)],
    ]
    let y = 36
    lines.forEach(([label, val]) => {
      doc.text(label, 14, y)
      doc.text(val, 190, y, { align: 'right' })
      y += 8
    })
    doc.save(`galaxy-cash-closing-${date}.pdf`)
    showToast('Daily cash closing PDF downloaded', 'success')
  }

  const handleCloseDay = async (e: React.FormEvent) => {
    e.preventDefault()
    if (closedRecord) return
    const ok = await confirm({
      title: 'Close & Lock Daily Cash Register?',
      message: `Warning: Lock daily cash closing for ${date} with counted cash ${formatINR(actualNum)} (Difference: ${formatINR(cashDifference)})? Closed days cannot be edited.`,
      confirmLabel: 'Lock & Close Day',
      tone: 'warning',
    })
    if (!ok) return
    setClosing(true)
    try {
      await apiPost('/api/cash-closing', {
        business_date: date,
        opening_cash: Number(openingCash || 0),
        actual_cash: actualNum,
        notes: closingNotes.trim(),
      })
      showToast(`Daily cash register closed cleanly for ${date}!`, 'success')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not close business day', 'error')
    } finally {
      setClosing(false)
    }
  }

  useEffect(() => {
    setHistoryPage(1)
  }, [historySearch])

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase()
    if (!q) return history
    return history.filter(
      (h) =>
        h.business_date.toLowerCase().includes(q) ||
        (h.notes || '').toLowerCase().includes(q)
    )
  }, [history, historySearch])

  const historyTotalPages = Math.max(1, Math.ceil(filteredHistory.length / historyPageSize))
  const safeHistoryPage = Math.min(historyPage, historyTotalPages)
  const paginatedHistory = filteredHistory.slice((safeHistoryPage - 1) * historyPageSize, safeHistoryPage * historyPageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Daily Cash Closing"
        subtitle={`Physical drawer cash, digital UPI/card/bank separation & end-of-day register for ${date} (IST)`}
        breadcrumbs={[{ label: 'Daily Cash Closing' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PixelButton size="sm" variant="tonal" onClick={handleDownloadPdf}>
              <Download className="h-4 w-4" />
              Closing PDF
            </PixelButton>
            <PixelButton size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Closing Sheet
            </PixelButton>
          </div>
        }
      />

      <PixelCard className="no-print flex flex-wrap items-end justify-between gap-4 p-4">
        <div className="w-60">
          <PixelInput label="Business Date (IST)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {closedRecord ? (
          <PixelBadge tone="green">
            <Lock className="h-3.5 w-3.5 mr-1 inline" /> Day Closed on {formatISTDateTime(closedRecord.closed_at)}
          </PixelBadge>
        ) : (
          <PixelBadge tone="amber">Register Open — Ready for EOD Closing</PixelBadge>
        )}
      </PixelCard>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <PixelCard className="p-5">
          <div className="flex items-center gap-2 text-[#0b57d0]">
            <Wallet className="h-5 w-5" />
            <p className="text-xs font-extrabold uppercase">Expected Physical Cash</p>
          </div>
          <p className="mt-2 text-2xl font-extrabold">
            {loading ? '—' : formatINR(closedRecord ? closedRecord.expected_cash : expectedCash)}
          </p>
          <p className="mt-1 text-xs text-[var(--pixel-text-muted)]">
            Excludes UPI, Card &amp; Bank transfers automatically
          </p>
        </PixelCard>

        <PixelCard className="p-5">
          <p className="text-xs font-extrabold uppercase text-emerald-700">Digital Receipts (Non-Cash)</p>
          <p className="mt-2 text-2xl font-extrabold text-emerald-600">{loading ? '—' : formatINR(digitalTotal)}</p>
          <p className="mt-1 text-xs text-[var(--pixel-text-muted)]">
            UPI {formatINR(shown.upi_sales)} • Card {formatINR(shown.card_sales)} • Bank {formatINR(shown.bank_transfer_sales)}
          </p>
        </PixelCard>

        <PixelCard className="p-5">
          <p className="text-xs font-extrabold uppercase text-rose-700">Physical Cash Outflows</p>
          <p className="mt-2 text-2xl font-extrabold text-rose-600">
            {loading
              ? '—'
              : formatINR(shown.cash_expenses + shown.cash_refunds + shown.cash_paid_suppliers)}
          </p>
          <p className="mt-1 text-xs text-[var(--pixel-text-muted)]">
            Exp {formatINR(shown.cash_expenses)} • Refunds {formatINR(shown.cash_refunds)} • Suppliers {formatINR(shown.cash_paid_suppliers)}
          </p>
        </PixelCard>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PixelCard className="p-5 space-y-3 text-sm">
          <h2 className="text-base font-extrabold">Physical Cash Breakdown ({date})</h2>
          <div className="space-y-2">
            <div className="flex justify-between">
              <span>Opening Cash</span>
              <span className="font-bold">{formatINR(closedRecord ? closedRecord.opening_cash : Number(openingCash || 0))}</span>
            </div>
            <div className="flex justify-between text-emerald-600">
              <span>+ Cash Sales</span>
              <span className="font-bold">+ {formatINR(shown.cash_sales)}</span>
            </div>
            <div className="flex justify-between text-emerald-600">
              <span>+ Cash Received (Old Customer Dues)</span>
              <span className="font-bold">+ {formatINR(shown.cash_dues_collected)}</span>
            </div>
            <div className="flex justify-between text-rose-600">
              <span>− Cash Expenses</span>
              <span className="font-bold">− {formatINR(shown.cash_expenses)}</span>
            </div>
            <div className="flex justify-between text-rose-600">
              <span>− Cash Refunds</span>
              <span className="font-bold">− {formatINR(shown.cash_refunds)}</span>
            </div>
            <div className="flex justify-between text-rose-600">
              <span>− Cash Paid to Suppliers</span>
              <span className="font-bold">− {formatINR(shown.cash_paid_suppliers)}</span>
            </div>
            <div className="flex justify-between border-t border-[var(--pixel-border)] pt-2.5 text-base font-extrabold">
              <span>Expected Physical Cash</span>
              <span>{formatINR(closedRecord ? closedRecord.expected_cash : expectedCash)}</span>
            </div>
          </div>
        </PixelCard>

        <PixelCard className="p-5">
          {closedRecord ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2 text-emerald-600 font-extrabold text-base">
                <CheckCircle2 className="h-5 w-5" />
                Business Day Closed &amp; Locked
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[var(--pixel-surface-container)] p-4">
                <div>
                  <p className="text-xs text-[var(--pixel-text-muted)]">Actual Cash Counted</p>
                  <p className="text-lg font-extrabold">{formatINR(closedRecord.actual_cash)}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--pixel-text-muted)]">Drawer Difference</p>
                  <p className={`text-lg font-extrabold ${closedRecord.difference === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {formatINR(closedRecord.difference)}
                  </p>
                </div>
              </div>
              {closedRecord.notes && <p className="text-xs text-[var(--pixel-text-muted)]">Notes: {closedRecord.notes}</p>}
            </div>
          ) : (
            <form onSubmit={handleCloseDay} className="space-y-4">
              <h2 className="text-base font-extrabold">Submit Physical Cash Count &amp; Close Day</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <PixelInput label="Opening Cash (₹)" type="number" step="0.01" min="0" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} />
                <PixelInput label="Actual Cash Counted (₹)" type="number" step="0.01" min="0" placeholder={String(expectedCash)} value={actualCash} onChange={(e) => setActualCash(e.target.value)} required />
              </div>
              <div className="flex items-center justify-between rounded-2xl bg-[var(--pixel-surface-container)] px-4 py-2.5 text-xs font-bold">
                <span>Difference (Actual − Expected)</span>
                <span className={cashDifference === 0 ? 'text-emerald-600' : cashDifference > 0 ? 'text-blue-600' : 'text-rose-600'}>
                  {formatINR(cashDifference)}
                </span>
              </div>
              <PixelTextarea label="Closing Notes" rows={2} value={closingNotes} onChange={(e) => setClosingNotes(e.target.value)} />
              <div className="flex justify-end">
                <PixelButton type="submit" loading={closing}>
                  <Lock className="h-4 w-4" />
                  Close Business Day ({date})
                </PixelButton>
              </div>
            </form>
          )}
        </PixelCard>
      </div>

      {history.length > 0 && (
        <PixelCard className="overflow-hidden">
          <div className="p-4 border-b border-[var(--pixel-border)] flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-extrabold">Recent Daily Closings</h2>
            <div className="w-full sm:w-64">
              <PixelInput
                placeholder="Search closings by date or note..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                leftIcon={<Search className="h-3.5 w-3.5" />}
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--pixel-surface-container)] uppercase text-[var(--pixel-text-muted)]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Cash Sales</th>
                  <th className="px-4 py-3 text-right">UPI + Card</th>
                  <th className="px-4 py-3 text-right">Expected Cash</th>
                  <th className="px-4 py-3 text-right">Actual Cash</th>
                  <th className="px-4 py-3 text-right">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pixel-border)]">
                {paginatedHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3 font-bold">{h.business_date}</td>
                    <td className="px-4 py-3 text-right">{formatINR(h.cash_sales)}</td>
                    <td className="px-4 py-3 text-right">{formatINR(h.upi_sales + h.card_sales + h.bank_transfer_sales)}</td>
                    <td className="px-4 py-3 text-right">{formatINR(h.expected_cash)}</td>
                    <td className="px-4 py-3 text-right font-bold">{formatINR(h.actual_cash)}</td>
                    <td className={`px-4 py-3 text-right font-bold ${h.difference === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {formatINR(h.difference)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-[var(--pixel-border)] px-4 py-3">
            <PaginationBar page={safeHistoryPage} totalPages={historyTotalPages} totalItems={filteredHistory.length} pageSize={historyPageSize} onPageChange={setHistoryPage} />
          </div>
        </PixelCard>
      )}
    </div>
  )
}
