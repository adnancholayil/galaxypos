import { apiPost } from './api'
import { getValidAccessToken } from './supabaseAuth'
import { toISTDateString } from './format'
import type { WeeklyBackupDatasetKey, WeeklyBackupSettings } from '../types/database'

const LOCAL_WEEKEND_DONE_KEY = 'gm_weekly_backup_done_key'
const LOCAL_AUTOSYNC_DONE_KEY = 'gm_weekly_auto_sync_done_key'

export const WEEKLY_BACKUP_DATASETS: Array<{
  key: WeeklyBackupDatasetKey
  label: string
  desc: string
}> = [
  { key: 'sales', label: 'Weekly Sales & Bills', desc: 'All invoices, totals, and profits from last 7 days' },
  { key: 'orders', label: 'Orders & To-Do', desc: 'Pending and completed customer/restock orders (last 7 days)' },
  { key: 'products', label: 'Products & Stock', desc: 'Active catalog items & stock levels (supports category filter)' },
  { key: 'purchases', label: 'Weekly Purchases', desc: 'Supplier restock bills from last 7 days' },
  { key: 'expenses', label: 'Weekly Expenses', desc: 'Operating expenses recorded over last 7 days' },
  { key: 'payments', label: 'Weekly Payments Ledger', desc: 'Cash/UPI/Card inflows and outflows from last 7 days' },
  { key: 'repair_jobs', label: 'Weekly Repair Jobs', desc: 'Service tickets registered over last 7 days' },
  { key: 'customers', label: 'Customers List', desc: 'Customer contacts and directory' },
  { key: 'suppliers', label: 'Suppliers List', desc: 'Distributor and supplier contacts' },
]

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `const SPREADSHEET_ID = '1df1Bw8ZuNmJNY9wjHC01tcTqmbEaNPj5IWYbAREosvY';

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  (data.sheets || []).forEach(function(sheetData) {
    var name = String(sheetData.name || 'Weekly_Backup').substring(0, 31);
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.clearContents();
    if (Array.isArray(sheetData.grid) && sheetData.grid.length > 0) {
      var maxCols = Math.max.apply(null, sheetData.grid.map(function(r) { return r.length; }));
      var padded = sheetData.grid.map(function(r) {
        var row = r.slice();
        while (row.length < maxCols) row.push('');
        return row;
      });
      sh.getRange(1, 1, padded.length, maxCols).setValues(padded);
      return;
    }
    var rows = sheetData.rows || [];
    if (rows.length === 0) { sh.appendRow(['No records for ' + (data.periodStart || '') + ' to ' + (data.periodEnd || '')]); return; }
    var headers = Object.keys(rows[0]);
    sh.appendRow(headers);
    var values = rows.map(function(r) { return headers.map(function(h) { return r[h] == null ? '' : (typeof r[h] === 'object' ? JSON.stringify(r[h]) : r[h]); }); });
    sh.getRange(2, 1, values.length, headers.length).setValues(values);
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`

export function getISTDateParts(date: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)

  const get = (type: string) => parts.find((p) => p.type === type)?.value || ''
  const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  const weekday = wkMap[get('weekday')] ?? 0
  const hourRaw = Number(get('hour'))
  const hour = hourRaw === 24 ? 0 : hourRaw
  const minute = Number(get('minute'))
  const year = get('year')
  const month = get('month')
  const day = get('day')
  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    isoDate: `${year}-${month}-${day}`,
  }
}

/**
 * Weekend backup reminder window: Saturday 10:00 PM (22:00) through Sunday 11:00 AM IST.
 */
export function isWeekendBackupWindow(date: Date = new Date()): boolean {
  const { weekday, hour } = getISTDateParts(date)
  if (weekday === 6 && hour >= 22) return true
  if (weekday === 0 && hour < 11) return true
  return false
}

/**
 * Returns the Saturday YYYY-MM-DD key identifying the current weekend cycle.
 */
export function getWeekendCycleKey(date: Date = new Date()): string {
  const { weekday, isoDate } = getISTDateParts(date)
  if (weekday === 0) {
    const prevSat = new Date(new Date(`${isoDate}T12:00:00+05:30`).getTime() - 24 * 60 * 60 * 1000)
    return toISTDateString(prevSat)
  }
  return isoDate
}

export function getLocalCompletedWeekendKey(): string {
  try {
    return localStorage.getItem(LOCAL_WEEKEND_DONE_KEY) || ''
  } catch {
    return ''
  }
}

export function markLocalWeekendBackupDone(weekendKey: string) {
  try {
    if (weekendKey) {
      localStorage.setItem(LOCAL_WEEKEND_DONE_KEY, weekendKey)
    }
  } catch {
    // ignore storage limits
  }
}

export function shouldShowWeekendBackupModal(
  settings: WeeklyBackupSettings,
  now: Date = new Date()
): boolean {
  if (settings.reminder_enabled === false) return false
  if (!isWeekendBackupWindow(now)) return false
  const cycleKey = getWeekendCycleKey(now)
  if (settings.last_backup_weekend_key === cycleKey) return false
  if (getLocalCompletedWeekendKey() === cycleKey) return false
  return true
}

/**
 * Returns Sunday YYYY-MM-DD (IST) for the weekly automatic sync cycle (runs Sun >= 23:30 IST).
 */
export function getSundayAutoSyncKey(date: Date = new Date()): string {
  const { weekday, isoDate } = getISTDateParts(date)
  if (weekday === 1) {
    const prevSun = new Date(new Date(`${isoDate}T12:00:00+05:30`).getTime() - 24 * 60 * 60 * 1000)
    return toISTDateString(prevSun)
  }
  return isoDate
}

export function getLocalAutoSyncDoneKey(): string {
  try {
    return localStorage.getItem(LOCAL_AUTOSYNC_DONE_KEY) || ''
  } catch {
    return ''
  }
}

export function markLocalAutoSyncDone(weekKey: string) {
  try {
    if (weekKey) {
      localStorage.setItem(LOCAL_AUTOSYNC_DONE_KEY, weekKey)
    }
  } catch {
    // ignore storage limits
  }
}

/**
 * Automatic Google Sheet weekly backup window: Sunday 11:30 PM IST (23:30+)
 * with Monday morning fallback if the Sunday cron/app window was missed.
 */
export function isSundayNightAutoSyncDue(
  settings: WeeklyBackupSettings,
  now: Date = new Date()
): boolean {
  if (settings.auto_sync_google_sheet === false) return false
  if (!(settings.apps_script_webhook_url || '').trim()) return false
  const { weekday, hour, minute } = getISTDateParts(now)
  const inWindow =
    (weekday === 0 && (hour > 23 || (hour === 23 && minute >= 30))) ||
    (weekday === 1 && hour < 12)
  if (!inWindow) return false
  const weekKey = getSundayAutoSyncKey(now)
  if (settings.last_auto_sync_week_key === weekKey) return false
  if (getLocalAutoSyncDoneKey() === weekKey) return false
  return true
}

function buildWeeklyTsvText(
  summary: Record<string, unknown>,
  sheets: Array<{ name: string; rows?: Array<Record<string, unknown>>; grid?: unknown[][] }>
): string {
  const blocks: string[] = []
  const gridSheet = sheets.find((s) => Array.isArray(s.grid) && s.grid.length > 0)
  if (gridSheet?.grid) {
    for (const row of gridSheet.grid) {
      blocks.push(
        row.map((v) => String(v ?? '').replace(/[\r\n\t]+/g, ' ')).join('\t')
      )
    }
    return blocks.join('\n')
  }

  blocks.push('GALAXY MOBILES - WEEKLY BACKUP SUMMARY')
  blocks.push(Object.keys(summary).join('\t'))
  blocks.push(Object.values(summary).map((v) => String(v ?? '')).join('\t'))

  for (const sheet of sheets) {
    if (sheet.name === 'Summary' || !sheet.rows?.length) continue
    blocks.push('')
    blocks.push(`=== ${sheet.name} ===`)
    const headers = Object.keys(sheet.rows[0])
    blocks.push(headers.join('\t'))
    for (const row of sheet.rows) {
      blocks.push(
        headers
          .map((h) => String(row[h] ?? '').replace(/[\r\n\t]+/g, ' '))
          .join('\t')
      )
    }
  }
  return blocks.join('\n')
}

export async function runWeeklyBackupDownload(
  settings: WeeklyBackupSettings,
  now: Date = new Date()
): Promise<{ filename: string; weekendKey: string }> {
  const weekendKey = isWeekendBackupWindow(now) ? getWeekendCycleKey(now) : ''
  const token = await getValidAccessToken()
  const res = await fetch('/api/backup/weekly', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      format: 'xlsx',
      sheetLayout: settings.sheet_layout || 'single_partitioned',
      datasets: settings.datasets,
      categoryIds: settings.category_ids,
      weekendKey: weekendKey || undefined,
    }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let msg = `Weekly backup failed (${res.status})`
    try {
      const parsed = JSON.parse(text) as { error?: string }
      if (parsed.error) msg = parsed.error
    } catch {
      if (text) msg = text
    }
    throw new Error(msg)
  }

  const blob = await res.blob()
  const filename = `galaxy-mobiles-weekly-backup-${toISTDateString(now)}.xlsx`
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)

  if (weekendKey) {
    markLocalWeekendBackupDone(weekendKey)
  }
  return { filename, weekendKey }
}

export async function runWeeklyBackupToGoogleSheets(
  settings: WeeklyBackupSettings,
  now: Date = new Date(),
  options?: { autoSyncWeekKey?: string }
): Promise<{ mode: 'webhook' | 'sheet_import'; periodStart: string; periodEnd: string; weekendKey: string }> {
  const weekendKey = isWeekendBackupWindow(now) ? getWeekendCycleKey(now) : ''
  const autoSyncWeekKey = options?.autoSyncWeekKey || ''
  const webhookUrl = (settings.apps_script_webhook_url || '').trim()

  if (webhookUrl) {
    const res = await apiPost<{ periodStart: string; periodEnd: string; pushed?: boolean }>('/api/backup/weekly', {
      action: 'google_sheet_push',
      webhookUrl,
      sheetLayout: settings.sheet_layout || 'single_partitioned',
      datasets: settings.datasets,
      categoryIds: settings.category_ids,
      weekendKey: weekendKey || undefined,
      autoSyncWeekKey: autoSyncWeekKey || undefined,
    })
    if (weekendKey) markLocalWeekendBackupDone(weekendKey)
    if (autoSyncWeekKey) markLocalAutoSyncDone(autoSyncWeekKey)
    return {
      mode: 'webhook',
      periodStart: res.periodStart,
      periodEnd: res.periodEnd,
      weekendKey,
    }
  }

  // Fallback without webhook: fetch structured data + copy TSV + download multi-sheet .xlsx + open Google Sheets
  const data = await apiPost<{
    periodStart: string
    periodEnd: string
    summary: Record<string, unknown>
    sheets: Array<{ name: string; rows?: Array<Record<string, unknown>>; grid?: unknown[][] }>
  }>('/api/backup/weekly', {
    format: 'json',
    sheetLayout: settings.sheet_layout || 'single_partitioned',
    datasets: settings.datasets,
    categoryIds: settings.category_ids,
    weekendKey: weekendKey || undefined,
  })

  try {
    const tsv = buildWeeklyTsvText(data.summary, data.sheets)
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(tsv)
    }
  } catch {
    // ignore clipboard permission errors on restricted mobile webviews
  }

  await runWeeklyBackupDownload(settings, now)
  const targetUrl = (settings.google_sheet_url || '').trim() || 'https://sheets.new'
  window.open(targetUrl, '_blank', 'noopener,noreferrer')
  if (weekendKey) markLocalWeekendBackupDone(weekendKey)
  return {
    mode: 'sheet_import',
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
    weekendKey,
  }
}
