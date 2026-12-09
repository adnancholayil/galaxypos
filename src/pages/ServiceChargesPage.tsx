import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Edit3, Plus, Printer, Trash2, Wrench } from 'lucide-react'
import { apiDelete, apiGetWithCache, apiPatch, apiPost } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import { formatINR, formatISTDateTime, PAYMENT_METHOD_LABELS, toISTDateString } from '../lib/format'
import type { PaymentMethod, Product, RepairJobStatus, ServiceCatalogItem, ServicePartUsed, ServiceRecord } from '../types/database'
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

export function ServiceChargesPage({ defaultTab = 'records' }: { defaultTab?: 'records' | 'catalog' }) {
  const { shop, health, syncTick, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [tab, setTab] = useState<'records' | 'catalog'>(defaultTab)
  useEffect(() => {
    setTab(defaultTab)
  }, [defaultTab])
  const [rateSearch, setRateSearch] = useState('')
  const [rateCategoryFilter, setRateCategoryFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [ratePage, setRatePage] = useState(1)
  const pageSize = 8
  const [startDate, setStartDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return toISTDateString(d)
  })
  const [endDate, setEndDate] = useState(() => toISTDateString())
  const jobsCacheKey = `service_jobs_${startDate}_${endDate}`
  const cachedCatalog = readCache<{ services: ServiceCatalogItem[] }>('service_catalog')
  const cachedJobs = readCache<{ jobs: ServiceRecord[] }>(jobsCacheKey)
  const [catalog, setCatalog] = useState<ServiceCatalogItem[]>(cachedCatalog?.services || [])
  const [records, setRecords] = useState<ServiceRecord[]>(cachedJobs?.jobs || [])
  const [products, setProducts] = useState<Product[]>(
    () => readCache<{ products: Product[] }>('products')?.products || []
  )
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(!cachedJobs && !cachedCatalog)

  // New / Edit Repair Registration Modal
  const [recordModalOpen, setRecordModalOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<ServiceRecord | null>(null)
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [serviceName, setServiceName] = useState('')
  const [deviceBrand, setDeviceBrand] = useState('')
  const [mobileModel, setMobileModel] = useState('')
  const [imeiNumber, setImeiNumber] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [problemDescription, setProblemDescription] = useState('')
  const [deviceCondition, setDeviceCondition] = useState('')
  const [accessoriesReceived, setAccessoriesReceived] = useState('')
  const [estimatedDeliveryAt, setEstimatedDeliveryAt] = useState('')
  const [partsUsed, setPartsUsed] = useState<ServicePartUsed[]>([])
  const [technicianNotes, setTechnicianNotes] = useState('')
  const [serviceCharge, setServiceCharge] = useState('0')
  const [estimatedCost, setEstimatedCost] = useState('0')
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pending' | 'partial'>('paid')
  const [paidAmount, setPaidAmount] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [status, setStatus] = useState<RepairJobStatus>('pending')
  const [deliveryStatus, setDeliveryStatus] = useState<'pending' | 'ready' | 'delivered'>('pending')
  const [savingRecord, setSavingRecord] = useState(false)

  // Service Invoice Print Preview Modal
  const [invoiceRecord, setInvoiceRecord] = useState<ServiceRecord | null>(null)

  // Service Catalog Modal
  const [catalogModalOpen, setCatalogModalOpen] = useState(false)
  const [editingService, setEditingService] = useState<ServiceCatalogItem | null>(null)
  const [catName, setCatName] = useState('')
  const [catCategory, setCatCategory] = useState('Display & Glass')
  const [catType, setCatType] = useState('repair')
  const [catQuality, setCatQuality] = useState('Standard')
  const [catPartsCost, setCatPartsCost] = useState('0')
  const [catLabourCost, setCatLabourCost] = useState('0')
  const [catMinutes, setCatMinutes] = useState('60')
  const [catWarranty, setCatWarranty] = useState('3')
  const [catCharge, setCatCharge] = useState('0')
  const [catCost, setCatCost] = useState('0')
  const [catDesc, setCatDesc] = useState('')
  const [catActive, setCatActive] = useState(true)
  const [savingCat, setSavingCat] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'job' | 'catalog'; id: string; label: string } | null>(null)

  const hasUnsavedServiceForm =
    (recordModalOpen &&
      Boolean(
        serviceName.trim() ||
          customerName.trim() ||
          customerPhone.trim() ||
          deviceBrand.trim() ||
          mobileModel.trim() ||
          imeiNumber.trim() ||
          problemDescription.trim()
      )) ||
    (catalogModalOpen && Boolean(catName.trim() || catDesc.trim()))

  useUnsavedChangesWarning(hasUnsavedServiceForm, {
    title: 'Discard Service Entry?',
    message: 'You have unsaved repair or service details entered. Going back or leaving now will discard them.',
  })

  const loadData = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const [catRes, recRes, prodRes] = await Promise.all([
        apiGetWithCache<{ services: ServiceCatalogItem[] }>('service_catalog', '/api/services/catalog'),
        apiGetWithCache<{ jobs: ServiceRecord[] }>(
          jobsCacheKey,
          `/api/services/jobs?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
        ),
        apiGetWithCache<{ products: Product[] }>('products', '/api/products'),
      ])
      setCatalog(catRes.data.services || [])
      setRecords(recRes.data.jobs || [])
      setProducts(prodRes.data.products || [])
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load service records', 'error')
    } finally {
      setLoading(false)
    }
  }, [health.ok, jobsCacheKey, startDate, endDate, showToast])

  useEffect(() => {
    loadData()
  }, [loadData, syncTick])

  const openRepairModal = (rec?: ServiceRecord, presetSvc?: ServiceCatalogItem) => {
    if (rec) {
      setEditingRecord(rec)
      setSelectedServiceId(rec.service_id || '')
      setServiceName(rec.service_name)
      setDeviceBrand(rec.device_brand || '')
      setMobileModel(rec.mobile_model)
      setImeiNumber(rec.imei_number || '')
      setCustomerName(rec.customer_name)
      setCustomerPhone(rec.customer_phone)
      setProblemDescription(rec.problem_description || '')
      setDeviceCondition(rec.device_condition || '')
      setAccessoriesReceived(rec.accessories_received || '')
      setEstimatedDeliveryAt(rec.estimated_delivery_at ? rec.estimated_delivery_at.slice(0, 10) : '')
      setPartsUsed(Array.isArray(rec.parts_used) ? rec.parts_used : [])
      setTechnicianNotes(rec.technician_notes || rec.service_notes || '')
      setServiceCharge(String(rec.service_charge))
      setEstimatedCost(String(rec.estimated_cost))
      setPaymentStatus(rec.payment_status)
      setPaidAmount(String(rec.paid_amount ?? 0))
      setPaymentMethod(rec.payment_method)
      setStatus(rec.status)
      setDeliveryStatus(rec.delivery_status || 'pending')
    } else {
      setEditingRecord(null)
      setSelectedServiceId(presetSvc?.id || '')
      setServiceName(presetSvc?.name || '')
      setDeviceBrand('')
      setMobileModel('')
      setImeiNumber('')
      setCustomerName('')
      setCustomerPhone('')
      setProblemDescription('')
      setDeviceCondition('')
      setAccessoriesReceived('')
      setEstimatedDeliveryAt('')
      setPartsUsed([])
      setTechnicianNotes('')
      setServiceCharge(String(presetSvc?.service_charge ?? 0))
      setEstimatedCost(
        String(
          presetSvc
            ? (Number(presetSvc.parts_cost || 0) + Number(presetSvc.labour_cost || 0) || presetSvc.estimated_cost || 0)
            : 0
        )
      )
      setPaymentStatus('pending')
      setPaidAmount('0')
      setPaymentMethod('cash')
      setStatus('pending')
      setDeliveryStatus('pending')
    }
    setRecordModalOpen(true)
  }

  const handleSelectCatalogService = (svcId: string) => {
    setSelectedServiceId(svcId)
    const found = catalog.find((s) => s.id === svcId)
    if (found) {
      setServiceName(found.name)
      setServiceCharge(String(found.service_charge))
      setEstimatedCost(String(found.estimated_cost))
    }
  }

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!serviceName.trim() || !mobileModel.trim()) return
    const ok = await confirm({
      title: editingRecord ? 'Update Repair Job?' : 'Create Repair Ticket?',
      message: editingRecord
        ? `Save changes to repair job "${editingRecord.job_number || serviceName.trim()}" (${mobileModel.trim()})?`
        : `Register new repair for ${mobileModel.trim()} — "${serviceName.trim()}" (${formatINR(Number(serviceCharge || 0))})?`,
      confirmLabel: editingRecord ? 'Save Job' : 'Create Repair',
      tone: editingRecord ? 'warning' : 'primary',
    })
    if (!ok) return
    setSavingRecord(true)
    try {
      const payload = {
        service_id: selectedServiceId || null,
        service_name: serviceName.trim(),
        device_brand: deviceBrand.trim(),
        mobile_model: mobileModel.trim(),
        imei_number: imeiNumber.trim(),
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        problem_description: problemDescription.trim(),
        device_condition: deviceCondition.trim(),
        accessories_received: accessoriesReceived.trim(),
        estimated_delivery_at: estimatedDeliveryAt ? `${estimatedDeliveryAt}T18:00:00+05:30` : null,
        parts_used: partsUsed.filter((p) => p.name.trim() || p.product_id),
        technician_notes: technicianNotes.trim(),
        service_notes: technicianNotes.trim(),
        service_charge: Math.max(Number(serviceCharge || 0), 0),
        estimated_cost: Math.max(Number(estimatedCost || 0), 0),
        payment_status: paymentStatus,
        paid_amount: Number(paidAmount || 0),
        payment_method: paymentMethod,
        status,
        delivery_status: deliveryStatus,
      }
      if (editingRecord) {
        await apiPatch(`/api/services/jobs/${editingRecord.id}`, payload)
        showToast('Repair job updated!', 'success')
      } else {
        await apiPost('/api/services/jobs', payload)
        showToast('New repair job registered!', 'success')
      }
      setRecordModalOpen(false)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save repair job', 'error')
    } finally {
      setSavingRecord(false)
    }
  }

  const openCatalogForm = (svc?: ServiceCatalogItem) => {
    if (svc) {
      setEditingService(svc)
      setCatName(svc.name)
      setCatCategory(svc.category)
      setCatType(svc.service_type || 'repair')
      setCatQuality(svc.quality_variant || 'Standard')
      setCatPartsCost(String(svc.parts_cost ?? svc.estimated_cost ?? 0))
      setCatLabourCost(String(svc.labour_cost ?? 0))
      setCatMinutes(String(svc.estimated_minutes ?? 60))
      setCatWarranty(String(svc.warranty_months ?? 0))
      setCatCharge(String(svc.service_charge))
      setCatCost(String(svc.estimated_cost))
      setCatDesc(svc.description)
      setCatActive(svc.is_active)
    } else {
      setEditingService(null)
      setCatName('')
      setCatCategory('Display & Glass')
      setCatType('repair')
      setCatQuality('Standard')
      setCatPartsCost('0')
      setCatLabourCost('0')
      setCatMinutes('60')
      setCatWarranty('3')
      setCatCharge('0')
      setCatCost('0')
      setCatDesc('')
      setCatActive(true)
    }
    setCatalogModalOpen(true)
  }

  const handleSaveCatalog = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!catName.trim()) return
    const ok = await confirm({
      title: editingService ? 'Update Service Rate?' : 'Add Service Rate?',
      message: editingService
        ? `Update service rate "${catName.trim()}" (${formatINR(Number(catCharge || 0))})?`
        : `Add service rate "${catName.trim()}" (${formatINR(Number(catCharge || 0))}) to catalog?`,
      confirmLabel: editingService ? 'Save Rate' : 'Add Rate',
      tone: editingService ? 'warning' : 'primary',
    })
    if (!ok) return
    setSavingCat(true)
    try {
      const pCost = Math.max(Number(catPartsCost || 0), 0)
      const lCost = Math.max(Number(catLabourCost || 0), 0)
      const manualEst = Math.max(Number(catCost || 0), 0)
      const computedCost = manualEst > 0 ? manualEst : pCost + lCost
      const payload = {
        name: catName.trim(),
        category: catCategory.trim() || 'General Repair',
        service_type: catType.trim(),
        quality_variant: catQuality.trim(),
        parts_cost: pCost,
        labour_cost: lCost,
        estimated_minutes: Math.max(Math.floor(Number(catMinutes || 60)), 0),
        warranty_months: Math.max(Math.floor(Number(catWarranty || 0)), 0),
        service_charge: Math.max(Number(catCharge || 0), 0),
        estimated_cost: computedCost,
        description: catDesc.trim(),
        is_active: catActive,
      }
      if (editingService) {
        await apiPatch(`/api/services/catalog/${editingService.id}`, payload)
        showToast('Service type updated', 'success')
      } else {
        await apiPost('/api/services/catalog', payload)
        showToast('Service type added', 'success')
      }
      setCatalogModalOpen(false)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save service', 'error')
    } finally {
      setSavingCat(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    try {
      if (deleteTarget.kind === 'job') {
        await apiDelete(`/api/services/jobs/${deleteTarget.id}`)
      } else {
        await apiDelete(`/api/services/catalog/${deleteTarget.id}`)
      }
      showToast('Deleted successfully.', 'success')
      setDeleteTarget(null)
      triggerSyncRefresh()
      await loadData()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  const filteredRecords = records.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [r.job_number, r.service_name, r.mobile_model, r.device_brand, r.customer_name, r.customer_phone, r.imei_number]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q))
  })

  useEffect(() => {
    setPage(1)
  }, [search, statusFilter, startDate, endDate])

  useEffect(() => {
    setRatePage(1)
  }, [rateSearch, rateCategoryFilter])

  const totalRecordPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize))
  const safePage = Math.min(page, totalRecordPages)
  const paginatedRecords = filteredRecords.slice((safePage - 1) * pageSize, safePage * pageSize)

  const rateCategories = Array.from(new Set(catalog.map((c) => c.category).filter(Boolean))).sort()
  const filteredCatalog = catalog.filter((svc) => {
    if (rateCategoryFilter !== 'all' && svc.category !== rateCategoryFilter) return false
    const q = rateSearch.trim().toLowerCase()
    if (!q) return true
    return [svc.name, svc.category, svc.quality_variant, svc.service_type, svc.description]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q))
  })
  const totalRatePages = Math.max(1, Math.ceil(filteredCatalog.length / pageSize))
  const safeRatePage = Math.min(ratePage, totalRatePages)
  const paginatedCatalog = filteredCatalog.slice((safeRatePage - 1) * pageSize, safeRatePage * pageSize)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Mobile Service & Repairs"
        subtitle="Register customer repairs, manage parts & technician notes, track delivery, and print service bills"
        breadcrumbs={[{ label: 'Mobile Service' }]}
        actions={
          <div className="flex flex-wrap gap-1.5">
            <PixelButton size="sm" variant="secondary" onClick={() => navigate('/services/jobs')}>
              Repair Job Board
            </PixelButton>
            <PixelButton size="sm" variant="tonal" onClick={() => openCatalogForm()}>
              <Plus className="h-3.5 w-3.5" />
              Add Service Rate
            </PixelButton>
            <PixelButton size="sm" onClick={() => openRepairModal()}>
              <Wrench className="h-3.5 w-3.5" />
              New Repair
            </PixelButton>
          </div>
        }
      />

      <div className="inline-flex rounded-full border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-1 gap-1">
        <button
          type="button"
          onClick={() => setTab('records')}
          className={`rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
            tab === 'records' ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'text-[var(--pixel-text-muted)]'
          }`}
        >
          Repair Jobs ({records.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('catalog')}
          className={`rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
            tab === 'catalog' ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#041e49]' : 'text-[var(--pixel-text-muted)]'
          }`}
        >
          Service Rate Card ({catalog.length})
        </button>
      </div>

      {tab === 'records' ? (
        <>
          <PixelCard className="p-3 sm:p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1">
                <PixelInput
                  label="Search"
                  placeholder="Job #, customer, model, IMEI…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <PixelSelect label="Repair Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All Status</option>
                  <option value="pending">Received / Pending</option>
                  <option value="diagnosing">Diagnosing</option>
                  <option value="waiting_for_parts">Waiting for Parts</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                  <option value="delivered">Delivered</option>
                  <option value="cancelled">Cancelled</option>
                </PixelSelect>
              </div>
              <PixelInput label="From Date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <PixelInput label="To Date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </PixelCard>

          {!loading && filteredRecords.length === 0 ? (
            <EmptyState
              icon={<Wrench className="h-6 w-6" />}
              title="No repair jobs found"
              description="Register a new mobile repair ticket to track IMEI, problem description, parts, and delivery."
              action={<PixelButton size="sm" onClick={() => openRepairModal()}>New Repair Registration</PixelButton>}
            />
          ) : (
            <PixelCard className="overflow-hidden">
              {/* Mobile Repair Cards */}
              <div className="divide-y divide-[var(--pixel-border)] sm:hidden">
                {paginatedRecords.map((r) => (
                  <div key={r.id} className="space-y-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#0b57d0] dark:text-[#a8c7fa]">
                        {r.job_number || 'JOB'} • {formatISTDateTime(r.service_date)}
                      </span>
                      <PixelBadge
                        tone={r.status === 'completed' ? 'green' : r.status === 'in_progress' ? 'blue' : 'amber'}
                      >
                        {r.status.replace('_', ' ')}
                      </PixelBadge>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[var(--pixel-text)]">
                        {r.device_brand} {r.mobile_model} — {r.service_name}
                      </p>
                      <p className="text-[11px] text-[var(--pixel-text-muted)]">
                        {r.customer_name || 'Walk-in'} {r.customer_phone ? `• ${r.customer_phone}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-sm font-semibold text-[var(--pixel-text)]">
                        {formatINR(r.service_charge)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setInvoiceRecord(r)}
                          className="rounded-full p-1.5 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                          title="Service Invoice"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openRepairModal(r)}
                          className="rounded-full p-1.5 text-[#0b57d0] dark:text-[#a8c7fa] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                          title="Edit Repair Job"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: 'job', id: r.id, label: r.job_number || r.service_name })}
                          className="rounded-full p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                    <tr>
                      <th className="px-4 py-3">Job # / Date</th>
                      <th className="px-4 py-3">Device & Problem</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Repair / Delivery</th>
                      <th className="px-4 py-3 text-right">Charge</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredRecords.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium text-[#1a73e8]">{r.job_number || 'JOB'}</div>
                          <div className="text-slate-500">{formatISTDateTime(r.service_date)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">
                            {r.device_brand} {r.mobile_model} — {r.service_name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {r.imei_number ? `IMEI: ${r.imei_number} • ` : ''}
                            {r.problem_description || r.technician_notes || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium">{r.customer_name || 'Walk-in'}</p>
                          <p className="text-xs text-slate-500">{r.customer_phone}</p>
                        </td>
                        <td className="px-4 py-3 space-y-1">
                          <div>
                            <PixelBadge
                              tone={r.status === 'completed' ? 'green' : r.status === 'in_progress' ? 'blue' : 'amber'}
                            >
                              {r.status.replace('_', ' ')}
                            </PixelBadge>
                          </div>
                          <div className="text-[11px] text-slate-500 capitalize">
                            Delivery: {r.delivery_status || 'pending'} • Pay: {r.payment_status}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">{formatINR(r.service_charge)}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setInvoiceRecord(r)}
                              className="rounded-full p-2 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              title="Service Invoice"
                            >
                              <Printer className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openRepairModal(r)}
                              className="rounded-full p-2 text-[#1a73e8] hover:bg-blue-50 cursor-pointer"
                              title="Edit Repair Job"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'job', id: r.id, label: r.job_number || r.service_name })}
                              className="rounded-full p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </PixelCard>
          )}
          {filteredRecords.length > pageSize && (
            <PixelCard className="overflow-hidden">
              <PaginationBar page={page} totalPages={totalRecordPages} totalItems={filteredRecords.length} pageSize={pageSize} onPageChange={setPage} />
            </PixelCard>
          )}
        </>
      ) : (
        <div className="space-y-4">
          <PixelCard className="p-3 sm:p-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <PixelInput
                placeholder="Search service rates by name, category, or variant…"
                value={rateSearch}
                onChange={(e) => setRateSearch(e.target.value)}
              />
              <PixelSelect value={rateCategoryFilter} onChange={(e) => setRateCategoryFilter(e.target.value)}>
                <option value="all">All Service Categories</option>
                {rateCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </PixelSelect>
            </div>
          </PixelCard>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {paginatedCatalog.map((svc) => (
              <PixelCard key={svc.id} className="flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#1a73e8]">{svc.category} {svc.quality_variant ? `• ${svc.quality_variant}` : ''}</span>
                    <PixelBadge tone={svc.is_active ? 'green' : 'neutral'}>
                      {svc.is_active ? 'Active' : 'Inactive'}
                    </PixelBadge>
                  </div>
                  <h3 className="mt-1 text-sm sm:text-base font-medium text-slate-900 dark:text-white">{svc.name}</h3>
                  {svc.description && <p className="mt-1 text-xs text-slate-500">{svc.description}</p>}
                  <p className="mt-1.5 text-[11px] text-[var(--pixel-text-muted)]">
                    Parts: {formatINR(svc.parts_cost || 0)} • Labour: {formatINR(svc.labour_cost || 0)} • {svc.warranty_months || 0}m warranty
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <div>
                    <p className="text-base font-semibold">{formatINR(svc.service_charge)}</p>
                    <p className="text-[11px] text-slate-500">Est. Cost: {formatINR(svc.estimated_cost)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <PixelButton size="sm" variant="tonal" onClick={() => openRepairModal(undefined, svc)}>
                      Create Job
                    </PixelButton>
                    <PixelButton size="sm" variant="secondary" onClick={() => openCatalogForm(svc)}>
                      <Edit3 className="h-3.5 w-3.5" />
                    </PixelButton>
                    <PixelButton
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteTarget({ kind: 'catalog', id: svc.id, label: svc.name })}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </PixelButton>
                </div>
              </div>
            </PixelCard>
          ))}
          </div>
          <PaginationBar page={safeRatePage} totalPages={totalRatePages} totalItems={filteredCatalog.length} pageSize={pageSize} onPageChange={setRatePage} />
        </div>
      )}

      {/* Repair Registration / Edit Modal */}
      <PixelModal
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        title={editingRecord ? `Edit Repair: ${editingRecord.job_number || editingRecord.service_name}` : 'New Repair Registration'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveRecord} className="space-y-4">
          <PixelSelect label="Service Rate Card Preset (Optional)" value={selectedServiceId} onChange={(e) => handleSelectCatalogService(e.target.value)}>
            <option value="">Custom Repair…</option>
            {catalog.filter((s) => s.is_active).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({formatINR(s.service_charge)})
              </option>
            ))}
          </PixelSelect>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PixelInput label="Customer Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            <PixelInput label="Customer Phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
            <PixelInput label="Device Brand" placeholder="Samsung / Apple / Redmi" value={deviceBrand} onChange={(e) => setDeviceBrand(e.target.value)} />
            <PixelInput label="Mobile Model *" placeholder="e.g. iPhone 13 / A55" value={mobileModel} onChange={(e) => setMobileModel(e.target.value)} required />
            <PixelInput label="IMEI Number" placeholder="15-digit IMEI" value={imeiNumber} onChange={(e) => setImeiNumber(e.target.value)} />
            <PixelInput label="Service / Repair Title *" placeholder="e.g. Display Replacement" value={serviceName} onChange={(e) => setServiceName(e.target.value)} required />
          </div>

          <PixelTextarea label="Problem Description" rows={2} placeholder="Customer reported issue…" value={problemDescription} onChange={(e) => setProblemDescription(e.target.value)} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <PixelInput label="Device Condition" placeholder="Scratches / Dead / Cracked" value={deviceCondition} onChange={(e) => setDeviceCondition(e.target.value)} />
            <PixelInput label="Accessories Received" placeholder="SIM Tray / Case / Box" value={accessoriesReceived} onChange={(e) => setAccessoriesReceived(e.target.value)} />
            <PixelInput label="Est. Delivery Date" type="date" value={estimatedDeliveryAt} onChange={(e) => setEstimatedDeliveryAt(e.target.value)} />
          </div>

          {/* Parts Used (With Optional Inventory Stock Deduction) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Parts Used (Deducted from stock when completed)
              </span>
              <button
                type="button"
                onClick={() => setPartsUsed((prev) => [...prev, { product_id: null, name: '', qty: 1, cost: 0 }])}
                className="text-xs font-semibold text-[#1a73e8] hover:underline cursor-pointer"
              >
                + Add Part
              </button>
            </div>
            {partsUsed.map((pt, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-12 sm:col-span-4">
                  <PixelSelect
                    value={pt.product_id || ''}
                    onChange={(e) => {
                      const prodId = e.target.value || null
                      const prod = products.find((p) => p.id === prodId)
                      setPartsUsed((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                product_id: prodId,
                                name: prod ? prod.name : r.name,
                                cost: prod ? prod.purchase_price : r.cost,
                              }
                            : r
                        )
                      )
                    }}
                  >
                    <option value="">Custom Part (Manual)…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} (Stock: {p.quantity})</option>
                    ))}
                  </PixelSelect>
                </div>
                <div className="col-span-5 sm:col-span-3">
                  <PixelInput
                    placeholder="Part name"
                    value={pt.name}
                    onChange={(e) => setPartsUsed((prev) => prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))}
                  />
                </div>
                <div className="col-span-2">
                  <PixelInput
                    type="number"
                    min="1"
                    value={String(pt.qty)}
                    onChange={(e) => setPartsUsed((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value || 1) } : r)))}
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <PixelInput
                    type="number"
                    min="0"
                    placeholder="Cost"
                    value={String(pt.cost)}
                    onChange={(e) => setPartsUsed((prev) => prev.map((r, i) => (i === idx ? { ...r, cost: Number(e.target.value || 0) } : r)))}
                  />
                </div>
                <div className="col-span-1 text-right">
                  <button type="button" onClick={() => setPartsUsed((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-500 cursor-pointer">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <PixelTextarea label="Technician Notes" rows={2} value={technicianNotes} onChange={(e) => setTechnicianNotes(e.target.value)} />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <PixelInput label="Repair Charge (₹) *" type="number" min="0" step="0.01" value={serviceCharge} onChange={(e) => setServiceCharge(e.target.value)} required />
            <PixelInput label="Parts/Est. Cost (₹)" type="number" min="0" step="0.01" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} />
            <PixelInput label="Advance / Paid (₹)" type="number" min="0" step="0.01" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
            <PixelSelect label="Repair Status" value={status} onChange={(e) => setStatus(e.target.value as RepairJobStatus)}>
              <option value="pending">Received / Pending</option>
              <option value="diagnosing">Diagnosing</option>
              <option value="waiting_for_parts">Waiting for Parts</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </PixelSelect>
            <PixelSelect label="Delivery Status" value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value as ServiceRecord['delivery_status'])}>
              <option value="pending">Pending</option>
              <option value="ready">Ready for Pickup</option>
              <option value="delivered">Delivered</option>
            </PixelSelect>
            <PixelSelect label="Payment Status" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as ServiceRecord['payment_status'])}>
              <option value="pending">Pending</option>
              <option value="partial">Partial</option>
              <option value="paid">Paid</option>
            </PixelSelect>
          </div>

          <PixelSelect label="Payment Method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </PixelSelect>

          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setRecordModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={savingRecord}>Save Repair Job</PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* Service Invoice Modal */}
      <PixelModal open={Boolean(invoiceRecord)} onClose={() => setInvoiceRecord(null)} title="Service Invoice">
        {invoiceRecord && (
          <div className="space-y-4 text-sm">
            <div className="rounded-2xl border border-slate-200 p-5 dark:border-slate-700 space-y-3">
              <div className="flex justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
                <div>
                  <h3 className="font-bold text-lg">{shop?.name || 'GALAXY MOBILES'}</h3>
                  <p className="text-xs text-slate-500">{shop?.address || ''} {shop?.phone ? `• ${shop.phone}` : ''}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-[#1a73e8]">{invoiceRecord.job_number || 'SERVICE'}</p>
                  <p className="text-xs text-slate-500">{formatISTDateTime(invoiceRecord.service_date)}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><strong>Customer:</strong> {invoiceRecord.customer_name || 'Walk-in'} ({invoiceRecord.customer_phone || '—'})</div>
                <div><strong>Device:</strong> {invoiceRecord.device_brand} {invoiceRecord.mobile_model}</div>
                <div><strong>IMEI:</strong> {invoiceRecord.imei_number || '—'}</div>
                <div><strong>Status:</strong> {invoiceRecord.status} / Delivery: {invoiceRecord.delivery_status}</div>
              </div>
              <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                <p><strong>Service:</strong> {invoiceRecord.service_name}</p>
                {invoiceRecord.problem_description && <p className="text-xs text-slate-500">Issue: {invoiceRecord.problem_description}</p>}
                {invoiceRecord.technician_notes && <p className="text-xs text-slate-500">Tech Note: {invoiceRecord.technician_notes}</p>}
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-3 font-bold text-base dark:border-slate-700">
                <span>Total Service Charge ({PAYMENT_METHOD_LABELS[invoiceRecord.payment_method]})</span>
                <span>{formatINR(invoiceRecord.service_charge)}</span>
              </div>
            </div>
            <div className="no-print flex justify-end gap-2">
              <PixelButton variant="secondary" onClick={() => setInvoiceRecord(null)}>Close</PixelButton>
              <PixelButton onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Service Invoice
              </PixelButton>
            </div>
          </div>
        )}
      </PixelModal>

      {/* Catalog Modal */}
      <PixelModal open={catalogModalOpen} onClose={() => setCatalogModalOpen(false)} title={editingService ? 'Edit Service Rate' : 'Add Service Rate'}>
        <form onSubmit={handleSaveCatalog} className="space-y-4">
          <PixelInput label="Service Name *" value={catName} onChange={(e) => setCatName(e.target.value)} required />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <PixelInput label="Category *" value={catCategory} onChange={(e) => setCatCategory(e.target.value)} required />
            <PixelInput label="Service Type" placeholder="repair / software" value={catType} onChange={(e) => setCatType(e.target.value)} />
            <PixelInput label="Quality / Variant" placeholder="OLED / Original / Standard" value={catQuality} onChange={(e) => setCatQuality(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <PixelInput label="Parts Cost (₹)" type="number" min="0" step="0.01" value={catPartsCost} onChange={(e) => setCatPartsCost(e.target.value)} />
            <PixelInput label="Labour Cost (₹)" type="number" min="0" step="0.01" value={catLabourCost} onChange={(e) => setCatLabourCost(e.target.value)} />
            <PixelInput label="Selling Charge (₹) *" type="number" min="0" step="0.01" value={catCharge} onChange={(e) => setCatCharge(e.target.value)} required />
            <PixelInput label="Est. Time (Mins)" type="number" min="0" value={catMinutes} onChange={(e) => setCatMinutes(e.target.value)} />
            <PixelInput label="Warranty (Months)" type="number" min="0" value={catWarranty} onChange={(e) => setCatWarranty(e.target.value)} />
            <PixelInput label="Total Est. Cost (₹)" type="number" min="0" step="0.01" value={catCost} onChange={(e) => setCatCost(e.target.value)} />
          </div>
          <PixelTextarea label="Description" rows={2} value={catDesc} onChange={(e) => setCatDesc(e.target.value)} />
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={catActive} onChange={(e) => setCatActive(e.target.checked)} className="h-4 w-4 accent-[#1a73e8]" />
            Active
          </label>
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setCatalogModalOpen(false)}>Cancel</PixelButton>
            <PixelButton type="submit" loading={savingCat}>Save</PixelButton>
          </div>
        </form>
      </PixelModal>

      <PixelModal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Confirm Delete">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Are you sure you want to delete <strong>{deleteTarget?.label}</strong>?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <PixelButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PixelButton>
          <PixelButton variant="danger" onClick={handleConfirmDelete}>Delete</PixelButton>
        </div>
      </PixelModal>
    </div>
  )
}
