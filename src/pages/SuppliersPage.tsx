import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Edit3, Plus, Search, Trash2, Truck } from 'lucide-react'
import { apiDelete, apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime } from '../lib/format'
import type { PaymentMethod, Purchase, Supplier } from '../types/database'
import {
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

export function SuppliersPage() {
  const { health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()

  const cachedSup = readCache<{ suppliers: Supplier[]; purchases: Purchase[] }>('suppliers')
  const [suppliers, setSuppliers] = useState<Supplier[]>(cachedSup?.suppliers || [])
  const [purchases, setPurchases] = useState<Purchase[]>(cachedSup?.purchases || [])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(!cachedSup)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [name, setName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [gstin, setGstin] = useState('')
  const [contact, setContact] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useUnsavedChangesWarning(
    modalOpen &&
      Boolean(
        name.trim() ||
          companyName.trim() ||
          gstin.trim() ||
          contact.trim() ||
          email.trim() ||
          address.trim() ||
          notes.trim()
      ),
    {
      title: 'Discard Supplier Changes?',
      message: 'You have unsaved supplier details entered. Going back or leaving now will discard them.',
    }
  )

  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null)
  const [payAmt, setPayAmt] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [payingSup, setPayingSup] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 8

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const { data: res } = await apiGetWithCache<{ suppliers: Supplier[]; purchases: Purchase[] }>('suppliers', '/api/suppliers')
      setSuppliers(res.suppliers || [])
      setPurchases(res.purchases || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load suppliers', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const supplierStats = useMemo(() => {
    const map: Record<string, { count: number; total: number; due: number; list: Purchase[] }> = {}
    for (const p of purchases) {
      if (!p.supplier_id) continue
      if (!map[p.supplier_id]) map[p.supplier_id] = { count: 0, total: 0, due: 0, list: [] }
      map[p.supplier_id].count += 1
      map[p.supplier_id].total += Number(p.total_amount || 0)
      map[p.supplier_id].due += Math.max(Number(p.total_amount || 0) - Number(p.paid_amount || 0), 0)
      map[p.supplier_id].list.push(p)
    }
    return map
  }, [purchases])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return suppliers
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.contact_number.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q)
    )
  }, [suppliers, search])

  useEffect(() => {
    setPage(1)
  }, [search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  )

  const openModal = (s?: Supplier) => {
    if (s) {
      setEditing(s)
      setName(s.name)
      setCompanyName(s.company_name || '')
      setGstin(s.gstin || '')
      setContact(s.contact_number)
      setEmail(s.email)
      setAddress(s.address)
      setNotes(s.notes)
    } else {
      setEditing(null)
      setName('')
      setCompanyName('')
      setGstin('')
      setContact('')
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
      title: editing ? 'Save Supplier Changes?' : 'Add New Supplier?',
      message: editing
        ? `Update supplier details for "${name.trim()}"?`
        : `Add supplier "${name.trim()}" to your directory?`,
      confirmLabel: editing ? 'Save Changes' : 'Add Supplier',
      tone: editing ? 'warning' : 'primary',
    })
    if (!ok) return
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        company_name: companyName.trim(),
        gstin: gstin.trim(),
        contact_number: contact.trim(),
        email: email.trim(),
        address: address.trim(),
        notes: notes.trim(),
      }
      if (editing) {
        await apiPatch(`/api/suppliers/${editing.id}`, payload)
        showToast('Supplier updated!', 'success')
      } else {
        await apiPost('/api/suppliers', payload)
        showToast('Supplier saved!', 'success')
      }
      setModalOpen(false)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save supplier', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await apiDelete(`/api/suppliers/${deleteTarget.id}`)
      showToast(`Supplier "${deleteTarget.name}" deleted.`, 'success')
      setDeleteTarget(null)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedSupplier || Number(payAmt || 0) <= 0) return
    const ok = await confirm({
      title: 'Confirm Supplier Payment?',
      message: `Record outgoing payment of ${formatINR(Number(payAmt))} (${payMethod.toUpperCase()}) to "${selectedSupplier.name}"?`,
      confirmLabel: 'Record Payment',
      tone: 'warning',
    })
    if (!ok) return
    setPayingSup(true)
    try {
      await apiPost(`/api/suppliers/${selectedSupplier.id}/pay`, {
        amount: Number(payAmt),
        payment_method: payMethod,
      })
      showToast('Supplier balance payment recorded!', 'success')
      setPayAmt('')
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Payment failed', 'error')
    } finally {
      setPayingSup(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Suppliers"
        subtitle="Distributors, wholesalers, GSTIN, outstanding dues, and purchase history"
        breadcrumbs={[{ label: 'Suppliers' }]}
        actions={
          <PixelButton onClick={() => openModal()}>
            <Plus className="h-4 w-4" />
            Add Supplier
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <PixelInput
          placeholder="Search supplier by name, contact number, or address…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
        />
      </PixelCard>

      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={<Truck className="h-7 w-7" />}
          title="No suppliers found"
          description="Add your phone and accessory distributors to track purchase history."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {paginated.map((s) => {
              const stats = supplierStats[s.id] || { count: 0, total: 0, due: 0, list: [] }
              return (
                <PixelCard
                  key={s.id}
                  onClick={() => {
                    setSelectedSupplier(s)
                    setPayAmt(stats.due > 0 ? String(stats.due) : '')
                  }}
                  className="flex flex-col justify-between p-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">{s.name}</h3>
                      {s.company_name && <p className="text-xs font-semibold text-[#0b57d0]">{s.company_name}</p>}
                      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{s.contact_number || 'No contact'}</p>
                      {s.gstin && <p className="text-xs text-slate-500">GSTIN: {s.gstin}</p>}
                      {s.address && <p className="mt-1 text-xs text-slate-500">{s.address}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openModal(s)}
                        className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 cursor-pointer"
                        title="Edit supplier"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        className="rounded-full p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete supplier"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <span className="text-slate-500">
                      {stats.count} purchases {stats.due > 0 ? <strong className="text-rose-600">• Due {formatINR(stats.due)}</strong> : ''}
                    </span>
                    <span className="font-bold text-[#1a73e8]">{formatINR(stats.total)}</span>
                  </div>
                </PixelCard>
              )
            })}
          </div>
          <PixelCard className="overflow-hidden">
            <PaginationBar page={page} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
          </PixelCard>
        </div>
      )}

      <PixelModal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Supplier' : 'Add Supplier'}>
        <form onSubmit={handleSave} className="space-y-4">
          <PixelInput label="Supplier Name *" value={name} onChange={(e) => setName(e.target.value)} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <PixelInput label="Company Name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            <PixelInput label="GSTIN (Optional)" value={gstin} onChange={(e) => setGstin(e.target.value)} />
          </div>
          <PixelInput label="Contact Number" value={contact} onChange={(e) => setContact(e.target.value)} />
          <PixelInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <PixelInput label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <PixelTextarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={saving}>Save Supplier</PixelButton>
          </div>
        </form>
      </PixelModal>

      <PixelModal
        open={Boolean(selectedSupplier)}
        onClose={() => setSelectedSupplier(null)}
        title={selectedSupplier?.name || 'Supplier'}
        subtitle={`${selectedSupplier?.company_name ? `${selectedSupplier.company_name} • ` : ''}${selectedSupplier?.contact_number || ''}`}
      >
        {selectedSupplier && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 justify-end">
              <PixelButton
                size="sm"
                variant="tonal"
                onClick={() => {
                  const s = selectedSupplier
                  setSelectedSupplier(null)
                  openModal(s)
                }}
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Supplier
              </PixelButton>
              <PixelButton
                size="sm"
                variant="danger"
                onClick={() => {
                  const s = selectedSupplier
                  setSelectedSupplier(null)
                  setDeleteTarget(s)
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Supplier
              </PixelButton>
            </div>
            {(supplierStats[selectedSupplier.id]?.due ?? 0) > 0 && (
              <form onSubmit={handlePaySupplier} className="rounded-2xl border border-[var(--pixel-border)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-extrabold">
                  <span>Outstanding Payable</span>
                  <span className="text-rose-600">{formatINR(supplierStats[selectedSupplier.id].due)}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <PixelInput type="number" step="0.01" min="0.01" placeholder="Pay Amount ₹" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required />
                  <PixelSelect value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                  </PixelSelect>
                </div>
                <div className="flex justify-end">
                  <PixelButton type="submit" size="sm" loading={payingSup}>Record Payment</PixelButton>
                </div>
              </form>
            )}
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Purchase History</h4>
            {(supplierStats[selectedSupplier.id]?.list || []).length === 0 ? (
              <p className="py-4 text-sm text-slate-500">No purchase orders recorded for this supplier yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                {supplierStats[selectedSupplier.id].list.map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <p className="font-semibold">{p.invoice_number}</p>
                      <p className="text-xs text-slate-500">{formatISTDateTime(p.purchase_date)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">{formatINR(p.total_amount)}</p>
                      <PixelBadge tone={p.payment_status === 'paid' ? 'green' : 'amber'}>{p.payment_status}</PixelBadge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </PixelModal>

      <PixelModal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Supplier">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Delete supplier <strong>{deleteTarget?.name}</strong>? Historical purchase records will remain intact.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PixelButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PixelButton>
          <PixelButton variant="danger" loading={deleting} onClick={handleDelete}>Delete</PixelButton>
        </div>
      </PixelModal>
    </div>
  )
}
