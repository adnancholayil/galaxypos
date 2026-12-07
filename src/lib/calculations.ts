/**
 * Pure business calculation helpers — unit-tested for financial accuracy.
 */
import { roundMoney } from './format'

export interface ProfitCalculationInput {
  purchasePrice: number
  sellingPrice: number
  quantity: number
  discount: number
}

export interface ProfitCalculationResult {
  totalPurchaseCost: number
  grossSellingAmount: number
  netSellingAmount: number
  grossProfit: number
  profitPerUnit: number
  profitPercentage: number
}

export function calculateProfitMetrics(input: ProfitCalculationInput): ProfitCalculationResult {
  const purchasePrice = Math.max(Number(input.purchasePrice) || 0, 0)
  const sellingPrice = Math.max(Number(input.sellingPrice) || 0, 0)
  const quantity = Math.max(Math.floor(Number(input.quantity) || 0), 0)
  const discount = Math.max(Number(input.discount) || 0, 0)

  const totalPurchaseCost = roundMoney(purchasePrice * quantity)
  const grossSellingAmount = roundMoney(sellingPrice * quantity)
  const netSellingAmount = roundMoney(Math.max(grossSellingAmount - discount, 0))
  const grossProfit = roundMoney(netSellingAmount - totalPurchaseCost)
  const profitPerUnit = quantity > 0 ? roundMoney(grossProfit / quantity) : 0
  const profitPercentage =
    totalPurchaseCost > 0
      ? roundMoney((grossProfit / totalPurchaseCost) * 100)
      : netSellingAmount > 0
        ? 100
        : 0

  return {
    totalPurchaseCost,
    grossSellingAmount,
    netSellingAmount,
    grossProfit,
    profitPerUnit,
    profitPercentage,
  }
}

export interface CartLineInput {
  quantity: number
  unitPrice: number
  unitCost: number
  discount?: number
  taxRate?: number
}

export function calculateCartTotals(
  items: CartLineInput[],
  invoiceDiscount: number,
  defaultTaxRate: number = 0
) {
  let subtotal = 0
  let totalTax = 0
  let totalCost = 0

  for (const item of items) {
    const qty = Math.max(Math.floor(item.quantity), 0)
    const lineGross = roundMoney(Math.max(item.unitPrice, 0) * qty)
    const lineDisc = roundMoney(Math.max(item.discount ?? 0, 0))
    const lineBase = roundMoney(Math.max(lineGross - lineDisc, 0))
    const rate = Math.max(item.taxRate ?? defaultTaxRate, 0)
    const lineTax = roundMoney(lineBase * (rate / 100))
    const lineCost = roundMoney(Math.max(item.unitCost, 0) * qty)
    subtotal = roundMoney(subtotal + lineBase)
    totalTax = roundMoney(totalTax + lineTax)
    totalCost = roundMoney(totalCost + lineCost)
  }

  const safeDiscount = roundMoney(Math.min(Math.max(invoiceDiscount, 0), subtotal))
  const totalAmount = roundMoney(Math.max(subtotal - safeDiscount + totalTax, 0))
  const estimatedProfit = roundMoney(subtotal - safeDiscount - totalCost)

  return {
    subtotal,
    discount: safeDiscount,
    taxAmount: totalTax,
    totalAmount,
    totalCost,
    estimatedProfit,
  }
}
