import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { Sale, SaleItem, Shop } from '../types/database'
import { formatISTDateTime, PAYMENT_METHOD_LABELS } from './format'

function pdfCurrency(amount: number): string {
  const num = Number(amount || 0)
  return `Rs. ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function downloadSaleInvoicePdf(shop: Shop, sale: Sale, items: SaleItem[], showCreatorName = true) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()

  // Header band
  doc.setFillColor(26, 115, 232)
  doc.rect(0, 0, pageWidth, 34, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFontSize(20)
  doc.setFont('helvetica', 'bold')
  doc.text(shop.name || 'GALAXY MOBILES', 14, 15)

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  const contactParts = [
    shop.address,
    shop.phone ? `Ph: ${shop.phone}` : '',
    shop.email,
    shop.gstin ? `GSTIN: ${shop.gstin}` : '',
  ].filter(Boolean)
  doc.text(contactParts.join('  |  ') || 'Mobile Phone Retail & Service Center', 14, 24)

  doc.setFontSize(13)
  doc.setFont('helvetica', 'bold')
  doc.text('RETAIL INVOICE', pageWidth - 14, 15, { align: 'right' })
  doc.setFontSize(10)
  doc.setFont('helvetica', 'normal')
  doc.text(sale.invoice_number, pageWidth - 14, 22, { align: 'right' })

  // Meta details
  doc.setTextColor(31, 41, 55)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text('Bill To:', 14, 44)
  doc.setFont('helvetica', 'normal')
  doc.text(sale.customer_name || 'Walk-in Customer', 14, 50)
  if (sale.customer_phone) {
    doc.text(`Phone: ${sale.customer_phone}`, 14, 55)
  }

  doc.setFont('helvetica', 'bold')
  doc.text('Invoice Details:', pageWidth - 78, 44)
  doc.setFont('helvetica', 'normal')
  doc.text(`Date: ${formatISTDateTime(sale.sale_date)}`, pageWidth - 78, 50)
  doc.text(
    `Payment: ${PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method} (${sale.payment_status.toUpperCase()})`,
    pageWidth - 78,
    55
  )
  doc.text(`Status: ${sale.status.toUpperCase()}`, pageWidth - 78, 60)
  if (showCreatorName && sale.created_by_name) {
    doc.setFontSize(8.5)
    doc.text(`Billed by: ${sale.created_by_name}`, pageWidth - 78, 64.5)
    doc.setFontSize(10)
  }

  // Items table
  autoTable(doc, {
    startY: 68,
    head: [['#', 'Product / IMEI / Warranty', 'Qty', 'Price', 'Tax', 'Amount']],
    body: items.map((item, idx) => {
      const extras = [
        item.model,
        item.imei_number ? `IMEI: ${item.imei_number}` : '',
        item.serial_number ? `S/N: ${item.serial_number}` : '',
        item.warranty_months > 0 ? `${item.warranty_months}m Warranty` : '',
      ]
        .filter(Boolean)
        .join(' | ')
      return [
        String(idx + 1),
        extras ? `${item.product_name}\n${extras}` : item.product_name,
        String(item.quantity),
        pdfCurrency(item.unit_price),
        pdfCurrency(item.tax_amount || 0),
        pdfCurrency(item.line_total),
      ]
    }),
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: { fillColor: [232, 240, 254], textColor: [26, 115, 232], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 10 },
      2: { halign: 'right', cellWidth: 14 },
      3: { halign: 'right', cellWidth: 28 },
      4: { halign: 'right', cellWidth: 24 },
      5: { halign: 'right', cellWidth: 30 },
    },
  })

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120

  const summaryX = pageWidth - 82
  let y = finalY + 10
  doc.setFontSize(10)
  doc.text('Subtotal:', summaryX, y)
  doc.text(pdfCurrency(sale.subtotal), pageWidth - 14, y, { align: 'right' })

  if (Number(sale.discount || 0) > 0) {
    y += 6
    doc.text('Discount:', summaryX, y)
    doc.text(`- ${pdfCurrency(sale.discount)}`, pageWidth - 14, y, { align: 'right' })
  }

  if (Number(sale.tax_amount || 0) > 0) {
    y += 6
    doc.text('Tax:', summaryX, y)
    doc.text(pdfCurrency(sale.tax_amount), pageWidth - 14, y, { align: 'right' })
  }

  y += 3
  doc.setDrawColor(209, 213, 219)
  doc.line(summaryX, y, pageWidth - 14, y)

  y += 7
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text('Grand Total:', summaryX, y)
  doc.text(pdfCurrency(sale.total_amount), pageWidth - 14, y, { align: 'right' })

  if (Number(sale.balance_due || 0) > 0) {
    y += 6
    doc.setFontSize(10)
    doc.setFont('helvetica', 'normal')
    doc.text('Paid Amount:', summaryX, y)
    doc.text(pdfCurrency(sale.paid_amount), pageWidth - 14, y, { align: 'right' })
    y += 6
    doc.setFont('helvetica', 'bold')
    doc.text('Balance Due:', summaryX, y)
    doc.text(pdfCurrency(sale.balance_due), pageWidth - 14, y, { align: 'right' })
  }

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(107, 114, 128)
  doc.text(shop.invoice_footer || 'Thank you for shopping at Galaxy Mobiles!', pageWidth / 2, 282, {
    align: 'center',
  })

  doc.save(`${sale.invoice_number}.pdf`)
}
