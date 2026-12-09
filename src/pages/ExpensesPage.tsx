import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Edit3, Plus, Receipt, Search, Trash2 } from 'lucide-react'
import { apiDelete, apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS, toISTDateString } from '../lib/format'
import type { Expense, PaymentMethod } from '../types/database'
import {
  CreatorTag,
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
} from '../components/ui/PixelComponents'

const EXPENSE_CATEGORIES = ['Rent', 'Electricity & Internet', 'Staff Salary', 'Shop Maintenance', 'Transport & Courier', 'Marketing', 'General']

export function ExpensesPage() {
  const { health, syncTick, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()

  const cachedExpenses = readCache<{ expenses: Expense[] }>('expenses')
  const [expenses, setExpenses] = useState<Expense[]>(cachedExpenses?.expenses || [])
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedExpenses)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Expense | null>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('General')
  const [amount, setAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [expenseDate, setExpenseDate] = useState(() => toISTDateString())
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useUnsavedChangesWarning(
    modalOpen && Boolean(title.trim() || amount.trim() || notes.trim()),
    {
      title: 'Discard Expense Entry?',
      message: 'You have unsaved expense details entered. Going back or leaving now will discard them.',
    }
  )

  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null)
  const [deleting, setDeleting] = useState(false)

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const { data: res } = await apiGetWithCache<{ expenses: Expense[] }>('expenses', '/api/expenses')
      setExpenses(res.expenses || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load expenses', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return expenses.filter((e) => {
      if (catFilter !== 'all' && e.category !== catFilter) return false
      if (!q) return true
      return e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q) || e.notes.toLowerCase().includes(q)
    })
  }, [expenses, search, catFilter])

  useEffect(() => {
    setPage(1)
  }, [search, catFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedExpenses = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const totalAmount = filtered.reduce((s, e) => s + Number(e.amount || 0), 0)

  const openModal = (exp?: Expense) => {
    if (exp) {
      setEditing(exp)
      setTitle(exp.title)
      setCategory(exp.category)
      setAmount(String(exp.amount))
      setPaymentMethod(exp.payment_method)
      setExpenseDate(toISTDateString(exp.expense_date))
      setNotes(exp.notes)
    } else {
      setEditing(null)
      setTitle('')
      setCategory('General')
      setAmount('')
      setPaymentMethod('cash')
      setExpenseDate(toISTDateString())
      setNotes('')
    }
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    const numAmount = Number(amount || 0)
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      showToast('Please enter a valid positive expense amount.', 'error')
      return
    }
    const ok = await confirm({
      title: editing ? 'Save Expense Changes?' : 'Record New Expense?',
      message: editing
        ? `Update expense "${title.trim()}" (${formatINR(numAmount)})?`
        : `Record expense "${title.trim()}" for ${formatINR(numAmount)} (${paymentMethod.toUpperCase()})?`,
      confirmLabel: editing ? 'Save Changes' : 'Record Expense',
      tone: editing ? 'warning' : 'primary',
    })
    if (!ok) return
    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        category,
        amount: Math.max(Number(amount || 0), 0),
        payment_method: paymentMethod,
        expense_date: new Date(`${expenseDate}T12:00:00+05:30`).toISOString(),
        notes: notes.trim(),
      }
      if (editing) {
        await apiPatch(`/api/expenses/${editing.id}`, payload)
        showToast('Expense updated!', 'success')
      } else {
        await apiPost('/api/expenses', payload)
        showToast('Expense recorded!', 'success')
      }
      setModalOpen(false)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save expense', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiDelete(`/api/expenses/${deleteTarget.id}`)
      showToast('Expense deleted.', 'success')
      setDeleteTarget(null)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expenses"
        subtitle="Track shop rent, electricity, salaries, courier, and daily operating expenses"
        breadcrumbs={[{ label: 'Expenses' }]}
        actions={
          <PixelButton onClick={() => openModal()}>
            <Plus className="h-4 w-4" />
            Add Expense
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
          <PixelInput
            placeholder="Search expense title or notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
          <PixelSelect value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="all">All Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </PixelSelect>
          <div className="rounded-2xl bg-rose-50 px-4 py-2.5 text-right dark:bg-rose-950/40">
            <span className="text-xs text-rose-700 dark:text-rose-300 block">Filtered Total</span>
            <span className="text-lg font-bold text-rose-700 dark:text-rose-300">{formatINR(totalAmount)}</span>
          </div>
        </div>
      </PixelCard>

      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-7 w-7" />}
          title="No expenses recorded"
          description="Log operating expenses here so Profit & Loss and Daily Cash Summary stay accurate."
          action={<PixelButton onClick={() => openModal()}>Add First Expense</PixelButton>}
        />
      ) : (
        <PixelCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3.5">Date</th>
                  <th className="px-4 py-3.5">Title & Notes</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5">Method</th>
                  <th className="px-4 py-3.5 text-right">Amount</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedExpenses.map((exp) => (
                  <tr key={exp.id}>
                    <td className="px-4 py-3.5 text-xs text-slate-500">{formatISTDateTime(exp.expense_date)}</td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-900 dark:text-white">{exp.title}</p>
                      {exp.notes && <p className="text-xs text-slate-500">{exp.notes}</p>}
                      <CreatorTag name={exp.created_by_name} show={showCreator} />
                    </td>
                    <td className="px-4 py-3.5"><PixelBadge tone="neutral">{exp.category}</PixelBadge></td>
                    <td className="px-4 py-3.5 text-xs">{PAYMENT_METHOD_LABELS[exp.payment_method] || exp.payment_method}</td>
                    <td className="px-4 py-3.5 text-right font-bold text-rose-600">{formatINR(exp.amount)}</td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex gap-1">
                        <button type="button" onClick={() => openModal(exp)} className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 cursor-pointer">
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget(exp)} className="rounded-full p-2 text-rose-600 hover:bg-rose-50 cursor-pointer">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4 py-3 dark:border-slate-800">
            <PaginationBar page={safePage} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
          </div>
        </PixelCard>
      )}

      <PixelModal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Expense' : 'Add Expense'}>
        <form onSubmit={handleSave} className="space-y-4">
          <PixelInput label="Expense Title *" placeholder="e.g. Shop Electricity Bill" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <PixelSelect label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </PixelSelect>
            <PixelInput label="Amount (₹) *" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            <PixelSelect label="Payment Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="other">Other</option>
            </PixelSelect>
            <PixelInput label="Date (IST)" type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
          </div>
          <PixelTextarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={saving}>Save Expense</PixelButton>
          </div>
        </form>
      </PixelModal>

      <PixelModal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Expense">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Delete expense <strong>{deleteTarget?.title}</strong> ({formatINR(deleteTarget?.amount)})?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PixelButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PixelButton>
          <PixelButton variant="danger" loading={deleting} onClick={handleDelete}>Delete</PixelButton>
        </div>
      </PixelModal>
    </div>
  )
}
