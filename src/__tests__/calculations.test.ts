import { describe, expect, it } from 'vitest'
import { calculateCartTotals, calculateProfitMetrics } from '../lib/calculations'
import { formatINR, istDateRangeToUTC, toCSV, toISTDateString } from '../lib/format'
import {
  getSundayAutoSyncKey,
  getWeekendCycleKey,
  isSundayNightAutoSyncDue,
  isWeekendBackupWindow,
  shouldShowWeekendBackupModal,
} from '../lib/weeklyBackup'
import { DEFAULT_WEEKLY_BACKUP } from '../context/ShopContext'

describe('Financial & Formatting Helpers', () => {
  it('formats Indian Rupees accurately', () => {
    expect(formatINR(1250)).toBe('₹1,250.00')
    expect(formatINR(125000.5)).toBe('₹1,25,000.50')
    expect(formatINR(0)).toBe('₹0.00')
  })

  it('converts UTC timestamp to IST YYYY-MM-DD', () => {
    expect(toISTDateString('2026-12-05T20:00:00.000Z')).toBe('2026-12-06')
  })

  it('computes exact IST day boundaries in UTC', () => {
    const { startUtc, endUtc } = istDateRangeToUTC('2026-12-05', '2026-12-05')
    expect(startUtc).toBe('2026-12-04T18:30:00.000Z')
    expect(endUtc).toBe('2026-12-05T18:29:59.999Z')
  })

  it('escapes CSV cells with commas and quotes properly', () => {
    const csv = toCSV([{ name: 'Phone, "Pro"', price: 19999 }])
    expect(csv).toBe('name,price\r\n"Phone, ""Pro""",19999')
  })
})

describe('Profit Calculator & POS Cart Calculations', () => {
  it('calculates profit metrics accurately with quantity and discount', () => {
    const res = calculateProfitMetrics({
      purchasePrice: 12000,
      sellingPrice: 15000,
      quantity: 2,
      discount: 1000,
    })

    expect(res.totalPurchaseCost).toBe(24000)
    expect(res.grossSellingAmount).toBe(30000)
    expect(res.netSellingAmount).toBe(29000)
    expect(res.grossProfit).toBe(5000)
    expect(res.profitPerUnit).toBe(2500)
    expect(res.profitPercentage).toBe(20.83)
  })

  it('calculates cart totals with tax and discount clamping', () => {
    const res = calculateCartTotals(
      [
        { quantity: 2, unitPrice: 10000, unitCost: 8500, taxRate: 18 },
        { quantity: 1, unitPrice: 1000, unitCost: 500, discount: 100, taxRate: 18 },
      ],
      500
    )

    // Line 1: base 20000, tax 3600
    // Line 2: base 900, tax 162
    // Subtotal: 20900, Discount: 500, Tax: 3762 -> Total: 24162
    // Cost: 17000 + 500 = 17500 -> Profit: (20900 - 500) - 17500 = 2900
    expect(res.subtotal).toBe(20900)
    expect(res.discount).toBe(500)
    expect(res.taxAmount).toBe(3762)
    expect(res.totalAmount).toBe(24162)
    expect(res.totalCost).toBe(17500)
    expect(res.estimatedProfit).toBe(2900)
  })
})

describe('Weekend Backup Schedule (Sat 10 PM – Sun 11 AM IST)', () => {
  it('detects Saturday 10:00 PM through Sunday 10:59 AM IST window and hides once completed', () => {
    const satBefore10pm = new Date('2026-12-12T21:59:00+05:30')
    const satAt10pm = new Date('2026-12-12T22:00:00+05:30')
    const sunMorning = new Date('2026-12-13T10:59:00+05:30')
    const sunAt11am = new Date('2026-12-13T11:00:00+05:30')
    const tuesday = new Date('2026-12-08T16:15:00+05:30')

    expect(isWeekendBackupWindow(satBefore10pm)).toBe(false)
    expect(isWeekendBackupWindow(satAt10pm)).toBe(true)
    expect(isWeekendBackupWindow(sunMorning)).toBe(true)
    expect(isWeekendBackupWindow(sunAt11am)).toBe(false)
    expect(isWeekendBackupWindow(tuesday)).toBe(false)

    // Both Saturday night and Sunday morning share the same weekend cycle key
    expect(getWeekendCycleKey(satAt10pm)).toBe('2026-12-12')
    expect(getWeekendCycleKey(sunMorning)).toBe('2026-12-12')

    expect(shouldShowWeekendBackupModal(DEFAULT_WEEKLY_BACKUP, satAt10pm)).toBe(true)
    expect(
      shouldShowWeekendBackupModal(
        { ...DEFAULT_WEEKLY_BACKUP, last_backup_weekend_key: '2026-12-12' },
        sunMorning
      )
    ).toBe(false)

    // Automatic Google Sheet weekly sync at Sunday 11:30 PM IST (23:30+)
    const sunBefore1130pm = new Date('2026-12-13T23:29:00+05:30')
    const sunAt1130pm = new Date('2026-12-13T23:30:00+05:30')
    const monMorning = new Date('2026-12-14T09:00:00+05:30')

    expect(isSundayNightAutoSyncDue(DEFAULT_WEEKLY_BACKUP, sunBefore1130pm)).toBe(false)
    expect(isSundayNightAutoSyncDue(DEFAULT_WEEKLY_BACKUP, sunAt1130pm)).toBe(true)
    expect(isSundayNightAutoSyncDue(DEFAULT_WEEKLY_BACKUP, monMorning)).toBe(true)
    expect(getSundayAutoSyncKey(sunAt1130pm)).toBe('2026-12-13')
    expect(getSundayAutoSyncKey(monMorning)).toBe('2026-12-13')
    expect(
      isSundayNightAutoSyncDue(
        { ...DEFAULT_WEEKLY_BACKUP, last_auto_sync_week_key: '2026-12-13' },
        sunAt1130pm
      )
    ).toBe(false)
  })
})
