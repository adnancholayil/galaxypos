import { describe, expect, it } from 'vitest'
import { calculateCartTotals, calculateProfitMetrics } from '../lib/calculations'
import { formatINR, istDateRangeToUTC, toCSV, toISTDateString } from '../lib/format'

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
