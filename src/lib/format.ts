export const IST_TIMEZONE = 'Asia/Kolkata'

/**
 * Formats a number in Indian Rupees (e.g. ₹1,250.00).
 * Uses deterministic rounding to avoid floating-point display artifacts.
 */
export function formatINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0)
  if (!Number.isFinite(num)) return '₹0.00'
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rounded)
}

/**
 * Round monetary arithmetic strictly to 2 decimal places.
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata timezone for a given Date.
 */
export function toISTDateString(date: Date | string = new Date()): string {
  const d = typeof date === 'string' ? new Date(date) : date
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970'
  const m = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${day}`
}

/**
 * Formats a UTC timestamp into readable IST date.
 */
export function formatISTDate(
  isoString: string | Date,
  dateFormat: string = 'dd/MM/yyyy'
): string {
  const d = typeof isoString === 'string' ? new Date(isoString) : isoString
  if (Number.isNaN(d.getTime())) return '—'

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d)
  const dd = parts.find((p) => p.type === 'day')?.value ?? ''
  const mm = parts.find((p) => p.type === 'month')?.value ?? ''
  const yyyy = parts.find((p) => p.type === 'year')?.value ?? ''

  if (dateFormat === 'yyyy-MM-dd') return `${yyyy}-${mm}-${dd}`
  if (dateFormat === 'MM/dd/yyyy') return `${mm}/${dd}/${yyyy}`
  return `${dd}/${mm}/${yyyy}`
}

/**
 * Formats a UTC timestamp into readable IST date & time.
 */
export function formatISTDateTime(isoString: string | Date): string {
  const d = typeof isoString === 'string' ? new Date(isoString) : isoString
  if (Number.isNaN(d.getTime())) return '—'

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d)
}

/**
 * Converts an IST YYYY-MM-DD date range to UTC ISO boundaries for PostgreSQL queries.
 */
export function istDateRangeToUTC(startDateIST: string, endDateIST: string): {
  startUtc: string
  endUtc: string
} {
  const startUtc = new Date(`${startDateIST}T00:00:00+05:30`).toISOString()
  const endUtc = new Date(`${endDateIST}T23:59:59.999+05:30`).toISOString()
  return { startUtc, endUtc }
}

/**
 * Generates a unique idempotency key for atomic financial RPC calls.
 */
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
}

/**
 * Converts array of objects to downloadable CSV string with proper escaping.
 */
export function toCSV(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return ''
  const headers = Object.keys(rows[0])
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val)
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ]
  return lines.join('\r\n')
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  credit: 'Credit',
  other: 'Other',
}
