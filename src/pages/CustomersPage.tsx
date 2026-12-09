import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Edit3, Plus, Search, Trash2, Users } from 'lucide-react'
import { apiDelete, apiGet, apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime } from '../lib/format'
import type { Customer, PaymentMethod, PaymentRecord, Sale, SaleItem, ServiceRecord } from '../types/database'
import {
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
} from '../components/ui/PixelComponents'

export function CustomersPage() {
  const { health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const cachedCustomers = readCache<{ customers: Customer[]; sales: Sale[] }>('customers')
  const [customers, setCustomers] = useState<Customer[]>(cachedCustomers?.customers || [])
  const [sales, setSales] = useState<Sale[]>(cachedCustomers?.sales || [])
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'name' | 'spent'>('name')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedCustomers)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useUnsavedChangesWarning(
    modalOpen && Boolean(name.trim() || phone.trim() || email.trim() || address.trim() || notes.trim()),
    {
      title: 'Discard Customer Changes?',
      message: 'You have unsaved customer details entered. Going back or leaving now will discard them.',
    }
  )

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [ledgerData, setLedgerData] = useState<{
    sales: Sale[]
    services: ServiceRecord[]
    warranties: SaleItem[]
    payments: PaymentRecord[]
    outstandingDue: number
  } | null>(null)
  const [paySaleId, setPaySaleId] = useState('')
  const [payAmt, setPayAmt] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [collecting, setCollecting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null)
  const [deleting, setDeleting] = useState(false)

  const openCustomerLedger = async (c: Customer) => {
    setSelectedCustomer(c)
    setLedgerLoading(true)
    setPaySaleId('')
    setPayAmt('')
    try {
      const data = await apiGet<{
        sales: Sale[]
        services: ServiceRecord[]
        warranties: SaleItem[]
        payments: PaymentRecord[]
        outstandingDue: number
      }>(`/api/customers/${c.id}/ledger`)
      setLedgerData(data)
      const firstDue = (data.sales || []).find((s) => Number(s.balance_due || 0) > 0 && s.status === 'completed')
      if (firstDue) {
        setPaySaleId(firstDue.id)
        setPayAmt(String(firstDue.balance_due))
      }
    } catch {
      setLedgerData(null)
    } finally {
      setLedgerLoading(false)
    }
  }

  const handleCollectDue = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedCustomer || !paySaleId || Number(payAmt || 0) <= 0) return
    const ok = await confirm({
      title: 'Collect Customer Payment?',
      message: `Record ${formatINR(Number(payAmt))} (${payMethod.toUpperCase()}) received from "${selectedCustomer.name}"?`,
      confirmLabel: 'Record Payment',
      tone: 'primary',
    })
    if (!ok) return
    setCollecting(true)
    try {
      await apiPost(`/api/sales/${paySaleId}/collect-payment`, {
        amount: Number(payAmt),
        payment_method: payMethod,
      })
      showToast('Customer payment recorded!', 'success')
      triggerSyncRefresh()
      await openCustomerLedger(selectedCustomer)
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Payment collection failed', 'error')
    } finally {
      setCollecting(false)
    }
  }

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const { data: res } = await apiGetWithCache<{ customers: Customer[]; sales: Sale[] }>('customers', '/api/customers')
      setCustomers(res.customers || [])
      setSales(res.sales || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load customers', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const customerTotals = useMemo(() => {
    const map: Record<string, { count: number; total: number; due: number; list: Sale[] }> = {}
    for (const s of sales) {
      if (!s.customer_id) continue
      if (!map[s.customer_id]) map[s.customer_id] = { count: 0, total: 0, due: 0, list: [] }
      map[s.customer_id].count += 1
      map[s.customer_id].total += Number(s.total_amount || 0)
      map[s.customer_id].due += Number(s.balance_due || 0)
      map[s.customer_id].list.push(s)
    }
    return map
  }, [sales])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    )
    return [...list].sort((a, b) => {
      if (sortBy === 'spent') {
        return (customerTotals[b.id]?.total ?? 0) - (customerTotals[a.id]?.total ?? 0)
      }
      return a.name.localeCompare(b.name)
    })
  }, [customers, search, sortBy, customerTotals])

  useEffect(() => {
    setPage(1)
  }, [search, sortBy])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedCustomers = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  const openModal = (c?: Customer) => {
    if (c) {
      setEditing(c)
      setName(c.name)
      setPhone(c.phone)
      setEmail(c.email)
      setAddress(c.address)
      setNotes(c.notes)
    } else {
      setEditing(null)
      setName('')
      setPhone('')
      setEmail('')
      setAddress('')
      setNotes('')
    }
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const ok = await confirm({
      title: editing ? 'Update Customer Details?' : 'Add New Customer?',
      message: editing
        ? `Save changes for customer "${name.trim()}"?`
        : `Add customer "${name.trim()}" to the directory?`,
      confirmLabel: editing ? 'Save Changes' : 'Add Customer',
      tone: editing ? 'warning' : 'primary',
    })
    if (!ok) return
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        notes: notes.trim(),
      }
      if (editing) {
        await apiPatch(`/api/customers/${editing.id}`, payload)
        showToast('Customer updated!', 'success')
      } else {
        await apiPost('/api/customers', payload)
        showToast('Customer added!', 'success')
      }
      setModalOpen(false)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save customer', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiDelete(`/api/customers/${deleteTarget.id}`)
      showToast(`Customer "${deleteTarget.name}" deleted.`, 'success')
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
        title="Customers"
        subtitle="Customer CRUD directory and purchase history"
        breadcrumbs={[{ label: 'Customers' }]}
        actions={
          <PixelButton onClick={() => openModal()}>
            <Plus className="h-4 w-4" />
            Add Customer
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PixelInput
            placeholder="Search customer by name, phone, or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
          <PixelSelect value={sortBy} onChange={(e) => setSortBy(e.target.value as 'name' | 'spent')}>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="spent">Sort: Highest Purchases</option>
          </PixelSelect>
        </div>
      </PixelCard>

      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="h-7 w-7" />}
          title="No customers found"
          description="Customers are added automatically during POS billing or manually here."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {paginatedCustomers.map((c) => {
            const stats = customerTotals[c.id] || { count: 0, total: 0, due: 0, list: [] }
            return (
              <PixelCard
                key={c.id}
                onClick={() => openCustomerLedger(c)}
                className="flex flex-col justify-between p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">{c.name}</h3>
                    <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{c.phone || 'No phone'}</p>
                    {c.email && <p className="truncate text-xs text-slate-500">{c.email}</p>}
                    {c.address && <p className="mt-1 text-xs text-slate-500">{c.address}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => openModal(c)}
                      className="rounded-full p-1.5 text-[#1a73e8] hover:bg-blue-50 cursor-pointer"
                      title="Edit customer"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(c)}
                      className="rounded-full p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Delete customer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <span className="text-slate-500">
                    {stats.count} bills {stats.due > 0 ? <strong className="text-rose-600">• Due {formatINR(stats.due)}</strong> : ''}
                  </span>
                  <span className="font-bold text-[#0b57d0] dark:text-[#a8c7fa]">{formatINR(stats.total)}</span>
                </div>
              </PixelCard>
            )
          })}
          </div>
          <PaginationBar page={safePage} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      <PixelModal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Customer' : 'Add Customer'}>
        <form onSubmit={handleSave} className="space-y-4">
          <PixelInput label="Customer Name *" value={name} onChange={(e) => setName(e.target.value)} required />
          <PixelInput label="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <PixelInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <PixelInput label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <PixelTextarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={saving}>Save Customer</PixelButton>
          </div>
        </form>
      </PixelModal>

      <PixelModal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={selectedCustomer?.name || 'Customer'}
        subtitle={`${selectedCustomer?.phone || 'No phone'} • Complete Customer Ledger`}
        maxWidth="max-w-2xl"
      >
        {selectedCustomer && (
          <div className="space-y-4">
            {ledgerLoading ? (
              <p className="py-4 text-sm text-[var(--pixel-text-muted)]">Loading customer ledger…</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-3">
                    <p className="text-[11px] font-bold uppercase text-[var(--pixel-text-muted)]">Purchases</p>
                    <p className="text-base font-extrabold">{ledgerData?.sales.length ?? 0}</p>
                  </div>
                  <div className="rounded-2xl bg-[var(--pixel-surface-container)] p-3">
                    <p className="text-[11px] font-bold uppercase text-[var(--pixel-text-muted)]">Repairs</p>
                    <p className="text-base font-extrabold">{ledgerData?.services.length ?? 0}</p>
                  </div>
                  <div className="rounded-2xl bg-[#fce8e6] dark:bg-rose-950/40 p-3">
                    <p className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">Outstanding Due</p>
                    <p className="text-base font-extrabold text-rose-600">
                      {formatINR(ledgerData?.outstandingDue ?? 0)}
                    </p>
                  </div>
                </div>

                {(ledgerData?.outstandingDue ?? 0) > 0 && (
                  <form onSubmit={handleCollectDue} className="rounded-2xl border border-[var(--pixel-border)] p-3.5 space-y-3">
                    <p className="text-xs font-extrabold uppercase text-[#0b57d0]">Record Customer Payment</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <PixelSelect value={paySaleId} onChange={(e) => setPaySaleId(e.target.value)}>
                        {(ledgerData?.sales || [])
                          .filter((s) => Number(s.balance_due || 0) > 0 && s.status === 'completed')
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.invoice_number} (Due {formatINR(s.balance_due)})
                            </option>
                          ))}
                      </PixelSelect>
                      <PixelInput type="number" step="0.01" min="0.01" placeholder="Amount ₹" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required />
                      <PixelSelect value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="card">Card</option>
                        <option value="bank_transfer">Bank Transfer</option>
                      </PixelSelect>
                    </div>
                    <div className="flex justify-end">
                      <PixelButton type="submit" size="sm" loading={collecting}>Collect Due</PixelButton>
                    </div>
                  </form>
                )}

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--pixel-text-muted)]">Purchase Invoices</h4>
                  {(ledgerData?.sales || []).length === 0 ? (
                    <p className="text-xs text-[var(--pixel-text-muted)]">No completed purchases linked yet.</p>
                  ) : (
                    <div className="max-h-40 overflow-y-auto divide-y divide-[var(--pixel-border)]">
                      {(ledgerData?.sales || []).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => navigate(`/sales/invoice/${s.id}`)}
                          className="flex w-full items-center justify-between py-2 text-left text-xs hover:bg-[var(--pixel-surface-container)] rounded-xl px-2 cursor-pointer"
                        >
                          <div>
                            <p className="font-bold text-[#0b57d0]">{s.invoice_number}</p>
                            <p className="text-[var(--pixel-text-muted)]">{formatISTDateTime(s.sale_date)}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold">{formatINR(s.total_amount)}</p>
                            {Number(s.balance_due || 0) > 0 && <p className="text-rose-600">Due {formatINR(s.balance_due)}</p>}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {(ledgerData?.services || []).length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--pixel-text-muted)]">Service &amp; Repair History</h4>
                    <div className="max-h-32 overflow-y-auto divide-y divide-[var(--pixel-border)] text-xs">
                      {ledgerData?.services.map((sv) => (
                        <div key={sv.id} className="flex justify-between py-2">
                          <span>{sv.job_number} • {sv.mobile_model} ({sv.service_name})</span>
                          <span className="font-bold">{formatINR(sv.service_charge)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(ledgerData?.warranties || []).length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--pixel-text-muted)]">Warranty Records</h4>
                    <div className="max-h-32 overflow-y-auto divide-y divide-[var(--pixel-border)] text-xs">
                      {ledgerData?.warranties.map((w) => (
                        <div key={w.id} className="flex justify-between py-2">
                          <span>{w.product_name} {w.imei_number ? `(${w.imei_number})` : ''}</span>
                          <span className="font-bold">{w.warranty_months} months</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </PixelModal>

      <PixelModal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Customer">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Are you sure you want to delete <strong>{deleteTarget?.name}</strong>? Historical invoices remain preserved.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PixelButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PixelButton>
          <PixelButton variant="danger" loading={deleting} onClick={handleDelete}>Delete</PixelButton>
        </div>
      </PixelModal>
    </div>
  )
}
