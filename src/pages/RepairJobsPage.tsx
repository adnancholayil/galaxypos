import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Smartphone, Truck, Wrench } from 'lucide-react'
import { apiGetWithCache, apiPatch } from '../lib/api'
import { readCache } from '../lib/offlineQueue'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { formatINR, formatISTDateTime } from '../lib/format'
import type { ServiceRecord } from '../types/database'
import {
  CreatorTag,
  EmptyState,
  PageHeader,
  PaginationBar,
  PixelBadge,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelSelect,
} from '../components/ui/PixelComponents'

export function RepairJobsPage() {
  const { health, syncTick, triggerSyncRefresh, isFeatureEnabled } = useShop()
  const showCreator = isFeatureEnabled('show_creator_name')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const cachedJobs = readCache<{ jobs: ServiceRecord[] }>('services_jobs')
  const [jobs, setJobs] = useState<ServiceRecord[]>(cachedJobs?.jobs || [])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [deliveryFilter, setDeliveryFilter] = useState('all')
  const [page, setPage] = useState(1)
  const pageSize = 8
  const [loading, setLoading] = useState(!cachedJobs)

  const loadJobs = useCallback(async () => {
    if (!health.ok) {
      setLoading(false)
      return
    }
    try {
      const { data: res } = await apiGetWithCache<{ jobs: ServiceRecord[] }>('services_jobs', '/api/services/jobs')
      setJobs(res.jobs || [])
    } finally {
      setLoading(false)
    }
  }, [health.ok])

  useEffect(() => {
    loadJobs()
  }, [loadJobs, syncTick])

  const quickUpdate = async (job: ServiceRecord, patch: Partial<ServiceRecord>) => {
    const isDelivery = patch.delivery_status === 'delivered' || patch.status === 'delivered'
    const ok = await confirm({
      title: isDelivery ? 'Mark Delivered & Paid?' : 'Update Repair Job Status?',
      message: isDelivery
        ? `Confirm marking repair "${job.job_number || job.mobile_model}" as Delivered & Paid (${formatINR(job.service_charge)})?`
        : `Update status for "${job.job_number || job.mobile_model}"?`,
      confirmLabel: isDelivery ? 'Mark Delivered & Paid' : 'Update Job',
      tone: 'warning',
    })
    if (!ok) return
    try {
      await apiPatch(`/api/services/jobs/${job.id}`, patch)
      showToast(`Updated ${job.job_number || job.mobile_model}`, 'success')
      triggerSyncRefresh()
      await loadJobs()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error')
    }
  }

  const filtered = jobs.filter((j) => {
    if (statusFilter !== 'all' && j.status !== statusFilter) return false
    if (deliveryFilter !== 'all' && (j.delivery_status || 'pending') !== deliveryFilter) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [j.job_number, j.customer_name, j.customer_phone, j.mobile_model, j.device_brand, j.imei_number, j.service_name]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q))
  })

  useEffect(() => {
    setPage(1)
  }, [search, statusFilter, deliveryFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedJobs = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Repair Job Tracking"
        subtitle="Track repair progress, delivery readiness, and customer payments"
        breadcrumbs={[{ label: 'Mobile Service', to: '/services' }, { label: 'Repair Job Tracking' }]}
        actions={
          <PixelButton onClick={() => navigate('/services')}>
            <Wrench className="h-4 w-4" />
            Manage / Register Repair
          </PixelButton>
        }
      />

      <PixelCard className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <PixelInput
            placeholder="Search job #, customer, IMEI, model…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <PixelSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Repair Status</option>
            <option value="pending">Received / Pending</option>
            <option value="diagnosing">Diagnosing</option>
            <option value="waiting_for_parts">Waiting for Parts</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </PixelSelect>
          <PixelSelect value={deliveryFilter} onChange={(e) => setDeliveryFilter(e.target.value)}>
            <option value="all">All Delivery Status</option>
            <option value="pending">Pending</option>
            <option value="ready">Ready for Pickup</option>
            <option value="delivered">Delivered</option>
          </PixelSelect>
        </div>
      </PixelCard>

      {!loading && filtered.length === 0 ? (
        <EmptyState
          icon={<Smartphone className="h-7 w-7" />}
          title="No repair jobs match your filter"
          description="Register new repair jobs from Mobile Service Management."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {paginatedJobs.map((j) => (
            <PixelCard key={j.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-[#1a73e8]">{j.job_number || 'JOB'}</span>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {j.device_brand} {j.mobile_model} — {j.service_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {j.customer_name || 'Walk-in'} {j.customer_phone ? `• ${j.customer_phone}` : ''}{' '}
                    {j.imei_number ? `• IMEI: ${j.imei_number}` : ''}
                  </p>
                </div>
                <p className="text-base font-bold">{formatINR(j.service_charge)}</p>
              </div>

              {(j.problem_description || j.technician_notes || j.device_condition || j.accessories_received) && (
                <div className="rounded-xl bg-[var(--pixel-surface-container)] p-2.5 text-xs text-[var(--pixel-text-muted)] space-y-1">
                  {j.problem_description && <p><strong>Complaint:</strong> {j.problem_description}</p>}
                  {j.device_condition && <p><strong>Condition:</strong> {j.device_condition}</p>}
                  {j.accessories_received && <p><strong>Accessories:</strong> {j.accessories_received}</p>}
                  {j.technician_notes && <p><strong>Tech Note:</strong> {j.technician_notes}</p>}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex flex-wrap gap-1.5">
                  <PixelBadge tone={j.status === 'completed' ? 'green' : j.status === 'in_progress' ? 'blue' : 'amber'}>
                    {j.status.replace('_', ' ')}
                  </PixelBadge>
                  <PixelBadge tone={j.delivery_status === 'delivered' ? 'green' : j.delivery_status === 'ready' ? 'blue' : 'neutral'}>
                    Delivery: {j.delivery_status || 'pending'}
                  </PixelBadge>
                  <PixelBadge tone={j.payment_status === 'paid' ? 'green' : 'amber'}>
                    Pay: {j.payment_status}
                  </PixelBadge>
                  <CreatorTag name={j.created_by_name} show={showCreator} />
                </div>
                <span className="text-[11px] text-slate-400">{formatISTDateTime(j.service_date)}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {j.status !== 'completed' && (
                  <PixelButton
                    size="sm"
                    variant="tonal"
                    onClick={() => quickUpdate(j, { status: 'completed', delivery_status: 'ready' })}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Repaired (Ready)
                  </PixelButton>
                )}
                {j.delivery_status !== 'delivered' && (
                  <PixelButton
                    size="sm"
                    variant="secondary"
                    onClick={() => quickUpdate(j, { status: 'delivered', delivery_status: 'delivered', payment_status: 'paid', paid_amount: j.service_charge })}
                  >
                    <Truck className="h-3.5 w-3.5" />
                    Mark Delivered &amp; Paid
                  </PixelButton>
                )}
              </div>
            </PixelCard>
          ))}
          </div>
          <PaginationBar page={safePage} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}
    </div>
  )
}
