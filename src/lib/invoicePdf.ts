import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { Sale, SaleItem, Shop } from '../types/database'
import { formatISTDateTime, PAYMENT_METHOD_LABELS } from './format'

function pdfCurrency(amount: number): string {
  const num = Number(amount || 0)
  return `Rs. ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function buildSaleInvoicePdfDoc(
  shop: Shop,
  sale: Sale,
  items: SaleItem[],
  showCreatorName = true
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()

  // Crisp Top Header Band
  doc.setFillColor(11, 87, 208)
  doc.rect(0, 0, pageWidth, 36, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFontSize(19)
  doc.setFont('helvetica', 'bold')
  doc.text(shop.name || 'GALAXY MOBILES', 14, 14)

  doc.setFontSize(8.8)
  doc.setFont('helvetica', 'normal')
  const contactParts = [
    shop.address,
    shop.phone ? `Ph: ${shop.phone}` : '',
    shop.email,
    shop.gstin ? `GSTIN: ${shop.gstin}` : '',
  ].filter(Boolean)
  const contactText = contactParts.join('  |  ') || 'Mobile Phone Retail & Service Center'
  const wrappedContact = doc.splitTextToSize(contactText, pageWidth - 95)
  doc.text(wrappedContact.slice(0, 2), 14, 22)

  // Right Invoice Header Box
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.text('TAX / RETAIL INVOICE', pageWidth - 14, 12, { align: 'right' })
  doc.setFontSize(13)
  doc.text(sale.invoice_number, pageWidth - 14, 20, { align: 'right' })
  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`Status: ${String(sale.status || 'completed').toUpperCase()}`, pageWidth - 14, 27, {
    align: 'right',
  })

  // Customer & Invoice Details Card
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.roundedRect(14, 42, pageWidth - 28, 29, 2.5, 2.5, 'FD')

  doc.setTextColor(100, 116, 139)
  doc.setFontSize(8)
  doc.setFont('helvetica', 'bold')
  doc.text('BILLED TO', 18, 48.5)
  doc.text('INVOICE DETAILS', pageWidth / 2 + 6, 48.5)

  doc.setTextColor(15, 23, 42)
  doc.setFontSize(10.5)
  doc.setFont('helvetica', 'bold')
  doc.text(sale.customer_name || 'Walk-in Customer', 18, 55)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(71, 85, 105)
  if (sale.customer_phone) {
    doc.text(`Phone: ${sale.customer_phone}`, 18, 61)
  } else {
    doc.text('Walk-in Retail Sale', 18, 61)
  }

  doc.setTextColor(15, 23, 42)
  doc.text(`Date: ${formatISTDateTime(sale.sale_date)}`, pageWidth / 2 + 6, 55)
  doc.text(
    `Payment: ${PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method} (${String(sale.payment_status || 'paid').toUpperCase()})`,
    pageWidth / 2 + 6,
    60.5
  )
  if (showCreatorName && sale.created_by_name) {
    doc.setFontSize(8.2)
    doc.setTextColor(71, 85, 105)
    doc.text(`Billed by: ${sale.created_by_name}`, pageWidth / 2 + 6, 66)
  }

  // Line Items Table
  autoTable(doc, {
    startY: 76,
    margin: { left: 14, right: 14 },
    head: [['#', 'Product / IMEI / Warranty', 'Qty', 'Rate', 'Tax', 'Amount']],
    body: items.map((item, idx) => {
      const extras = [
        item.brand,
        item.model,
        item.imei_number ? `IMEI: ${item.imei_number}` : '',
        item.serial_number ? `S/N: ${item.serial_number}` : '',
        item.warranty_months > 0 ? `${item.warranty_months}m Warranty` : '',
      ]
        .filter(Boolean)
        .join(' • ')
      return [
        String(idx + 1),
        extras ? `${item.product_name}\n${extras}` : item.product_name,
        String(item.quantity),
        pdfCurrency(item.unit_price),
        pdfCurrency(item.tax_amount || 0),
        pdfCurrency(item.line_total),
      ]
    }),
    styles: {
      fontSize: 8.8,
      cellPadding: { top: 3, right: 2.5, bottom: 3, left: 2.5 },
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [239, 246, 255],
      textColor: [11, 87, 208],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 'auto' },
      2: { halign: 'right', cellWidth: 14 },
      3: { halign: 'right', cellWidth: 28 },
      4: { halign: 'right', cellWidth: 24 },
      5: { halign: 'right', cellWidth: 32, fontStyle: 'bold' },
    },
  })

  const tableEndY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 130
  const y = Math.min(tableEndY + 10, pageHeight - 62)

  // Left Notes Box (if present)
  if (sale.notes) {
    doc.setFontSize(8.5)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(71, 85, 105)
    doc.text('Notes:', 14, y)
    doc.setFont('helvetica', 'normal')
    const noteLines = doc.splitTextToSize(sale.notes, 86)
    doc.text(noteLines.slice(0, 4), 14, y + 5)
  }

  // Right Totals Card
  const boxX = pageWidth - 92
  const boxW = 78
  const hasDue = Number(sale.balance_due || 0) > 0
  const hasDiscount = Number(sale.discount || 0) > 0
  const hasTax = Number(sale.tax_amount || 0) > 0
  const boxH = 22 + (hasDiscount ? 6 : 0) + (hasTax ? 6 : 0) + (hasDue ? 13 : 0)

  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(203, 213, 225)
  doc.roundedRect(boxX, y - 4, boxW, boxH, 2.5, 2.5, 'FD')

  let ty = y + 2
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(71, 85, 105)
  doc.text('Subtotal', boxX + 4, ty)
  doc.text(pdfCurrency(sale.subtotal), boxX + boxW - 4, ty, { align: 'right' })

  if (hasDiscount) {
    ty += 6
    doc.text('Discount', boxX + 4, ty)
    doc.text(`- ${pdfCurrency(sale.discount)}`, boxX + boxW - 4, ty, { align: 'right' })
  }

  if (hasTax) {
    ty += 6
    doc.text('Tax', boxX + 4, ty)
    doc.text(`+ ${pdfCurrency(sale.tax_amount)}`, boxX + boxW - 4, ty, { align: 'right' })
  }

  ty += 3
  doc.setDrawColor(203, 213, 225)
  doc.line(boxX + 4, ty, boxX + boxW - 4, ty)

  ty += 6.5
  doc.setFontSize(11.5)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(11, 87, 208)
  doc.text('Grand Total', boxX + 4, ty)
  doc.text(pdfCurrency(sale.total_amount), boxX + boxW - 4, ty, { align: 'right' })

  if (hasDue) {
    ty += 6
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(71, 85, 105)
    doc.text('Paid Amount', boxX + 4, ty)
    doc.text(pdfCurrency(sale.paid_amount), boxX + boxW - 4, ty, { align: 'right' })
    ty += 5.5
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(185, 28, 28)
    doc.text('Balance Due', boxX + 4, ty)
    doc.text(pdfCurrency(sale.balance_due), boxX + boxW - 4, ty, { align: 'right' })
  }

  // Footer
  doc.setDrawColor(226, 232, 240)
  doc.line(14, pageHeight - 20, pageWidth - 14, pageHeight - 20)
  doc.setFontSize(8.8)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(100, 116, 139)
  doc.text(shop.invoice_footer || 'Thank you for shopping at Galaxy Mobiles!', pageWidth / 2, pageHeight - 13, {
    align: 'center',
  })

  return doc
}

export function getSaleInvoicePdfFile(
  shop: Shop,
  sale: Sale,
  items: SaleItem[],
  showCreatorName = true
): File {
  const doc = buildSaleInvoicePdfDoc(shop, sale, items, showCreatorName)
  const blob = doc.output('blob')
  return new File([blob], `${sale.invoice_number}.pdf`, { type: 'application/pdf' })
}

export function downloadSaleInvoicePdf(
  shop: Shop,
  sale: Sale,
  items: SaleItem[],
  showCreatorName = true
) {
  const doc = buildSaleInvoicePdfDoc(shop, sale, items, showCreatorName)
  doc.save(`${sale.invoice_number}.pdf`)
}
