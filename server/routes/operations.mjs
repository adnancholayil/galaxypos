function roundMoney(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

function istToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
}

function istRangeUtc(startDate, endDate) {
  const start = startDate || istToday()
  const end = endDate || start
  return {
    startUtc: new Date(`${start}T00:00:00+05:30`).toISOString(),
    endUtc: new Date(`${end}T23:59:59.999+05:30`).toISOString(),
  }
}

export async function handleOperationsRoutes({ db, shopId, pathname, method, url, readJsonBody, res }) {
  // ------------------------------------------------------------------
  // Customer Full Ledger (Sales, Dues, Service Jobs, Warranty, Payments)
  // ------------------------------------------------------------------
  const custLedgerMatch = pathname.match(/^\/api\/customers\/([0-9a-f-]+)\/ledger$/i)
  if (method === 'GET' && custLedgerMatch) {
    const customerId = custLedgerMatch[1]
    const [custRes, salesRes, svcRes, warRes] = await Promise.all([
      db.from('customers').select('*').eq('id', customerId).eq('shop_id', shopId).maybeSingle(),
      db
        .from('sales')
        .select('*')
        .eq('shop_id', shopId)
        .eq('customer_id', customerId)
        .order('sale_date', { ascending: false }),
      db
        .from('service_records')
        .select('*')
        .eq('shop_id', shopId)
        .eq('customer_id', customerId)
        .order('service_date', { ascending: false }),
      db
        .from('sale_items')
        .select('*, sales!inner(customer_id, invoice_number, sale_date)')
        .eq('shop_id', shopId)
        .eq('sales.customer_id', customerId)
        .gt('warranty_months', 0),
    ])

    if (custRes.error) throw custRes.error
    if (!custRes.data) return sendJson(res, 404, { error: 'Customer not found' })
    const sales = salesRes.data || []
    const saleIds = sales.map((s) => s.id)
    let payments = []
    if (saleIds.length > 0) {
      const { data: payData } = await db
        .from('payments')
        .select('*')
        .eq('shop_id', shopId)
        .in('reference_id', saleIds)
        .order('paid_at', { ascending: false })
      payments = payData || []
    }

    const outstandingDue = roundMoney(
      sales
        .filter((s) => s.status === 'completed')
        .reduce((acc, s) => acc + Number(s.balance_due || 0), 0)
    )

    return sendJson(res, 200, {
      customer: custRes.data,
      sales,
      services: svcRes.data || [],
      warranties: warRes.data || [],
      payments,
      outstandingDue,
    })
  }

  // ------------------------------------------------------------------
  // Supplier Balance Payment (Pay Outstanding Purchase Dues)
  // ------------------------------------------------------------------
  const supPayMatch = pathname.match(/^\/api\/suppliers\/([0-9a-f-]+)\/pay$/i)
  if (method === 'POST' && supPayMatch) {
    const supplierId = supPayMatch[1]
    const b = await readJsonBody()
    let remaining = roundMoney(b.amount)
    if (remaining <= 0) return sendJson(res, 400, { error: 'Payment amount must be positive' })

    const { data: unpaidPurchases, error } = await db
      .from('purchases')
      .select('*')
      .eq('shop_id', shopId)
      .eq('supplier_id', supplierId)
      .in('payment_status', ['unpaid', 'partial'])
      .order('purchase_date', { ascending: true })
    if (error) throw error

    let appliedTotal = 0
    for (const p of unpaidPurchases || []) {
      if (remaining <= 0) break
      const due = roundMoney(Math.max(Number(p.total_amount || 0) - Number(p.paid_amount || 0), 0))
      if (due <= 0) continue

      const payForThis = roundMoney(Math.min(remaining, due))
      const nextPaid = roundMoney(Number(p.paid_amount || 0) + payForThis)
      const nextStatus = nextPaid >= Number(p.total_amount || 0) ? 'paid' : 'partial'

      const { error: uErr } = await db
        .from('purchases')
        .update({ paid_amount: nextPaid, payment_status: nextStatus })
        .eq('id', p.id)
      if (uErr) throw uErr

      const { error: pErr } = await db.from('payments').insert({
        shop_id: shopId,
        reference_type: 'purchase',
        reference_id: p.id,
        amount: payForThis,
        payment_method: b.payment_method || 'cash',
        payment_status: nextStatus,
        direction: 'out',
        notes: b.notes || `Supplier due payment (${p.invoice_number})`,
      })
      if (pErr) throw pErr

      remaining = roundMoney(remaining - payForThis)
      appliedTotal = roundMoney(appliedTotal + payForThis)
    }

    if (appliedTotal === 0) {
      const { error: pErr } = await db.from('payments').insert({
        shop_id: shopId,
        reference_type: 'purchase',
        reference_id: supplierId,
        amount: roundMoney(b.amount),
        payment_method: b.payment_method || 'cash',
        payment_status: 'paid',
        direction: 'out',
        notes: b.notes || 'Supplier advance/account payment',
      })
      if (pErr) throw pErr
      appliedTotal = roundMoney(b.amount)
    }

    return sendJson(res, 200, { paid: appliedTotal })
  }

  // ------------------------------------------------------------------
  // Repair Parts Stock Deduction
  // ------------------------------------------------------------------
  const deductPartsMatch = pathname.match(/^\/api\/services\/jobs\/([0-9a-f-]+)\/deduct-parts$/i)
  if (method === 'POST' && deductPartsMatch) {
    const jobId = deductPartsMatch[1]
    const { data, error } = await db.rpc('pos_deduct_repair_parts', {
      p_shop_id: shopId,
      p_job_id: jobId,
    })
    if (error) throw error
    return sendJson(res, 200, { job: data })
  }

  // ------------------------------------------------------------------
  // Daily Cash Closing Register
  // ------------------------------------------------------------------
  if (pathname === '/api/cash-closing') {
    if (method === 'GET') {
      const date = url.searchParams.get('date') || istToday()
      const { startUtc, endUtc } = istRangeUtc(date, date)

      const [existingRes, historyRes, payRes, expRes] = await Promise.all([
        db
          .from('daily_cash_closings')
          .select('*')
          .eq('shop_id', shopId)
          .eq('business_date', date)
          .maybeSingle(),
        db
          .from('daily_cash_closings')
          .select('*')
          .eq('shop_id', shopId)
          .order('business_date', { ascending: false })
          .limit(30),
        db
          .from('payments')
          .select('*')
          .eq('shop_id', shopId)
          .gte('paid_at', startUtc)
          .lte('paid_at', endUtc),
        db
          .from('expenses')
          .select('*')
          .eq('shop_id', shopId)
          .gte('expense_date', startUtc)
          .lte('expense_date', endUtc),
      ])

      if (existingRes.error) throw existingRes.error
      if (historyRes.error) throw historyRes.error
      if (payRes.error) throw payRes.error
      if (expRes.error) throw expRes.error

      const payments = payRes.data || []
      const expenses = expRes.data || []

      let cash_sales = 0
      let upi_sales = 0
      let card_sales = 0
      let bank_transfer_sales = 0
      let other_sales = 0
      let cash_dues_collected = 0
      let cash_refunds = 0
      let cash_paid_suppliers = 0

      for (const p of payments) {
        const amt = Number(p.amount || 0)
        if (p.direction === 'in') {
          if (p.payment_method === 'cash') {
            if (
              p.reference_type === 'due_collection' ||
              String(p.notes || '').toLowerCase().includes('balance collection')
            ) {
              cash_dues_collected += amt
            } else {
              cash_sales += amt
            }
          } else if (p.payment_method === 'upi') {
            upi_sales += amt
          } else if (p.payment_method === 'card') {
            card_sales += amt
          } else if (p.payment_method === 'bank_transfer') {
            bank_transfer_sales += amt
          } else {
            other_sales += amt
          }
        } else if (p.payment_method === 'cash') {
          if (p.reference_type === 'sale_reversal' || p.reference_type === 'sales_return') cash_refunds += amt
          else if (p.reference_type === 'purchase') cash_paid_suppliers += amt
        }
      }

      const cash_expenses = expenses
        .filter((e) => e.payment_method === 'cash')
        .reduce((s, e) => s + Number(e.amount || 0), 0)

      return sendJson(res, 200, {
        business_date: date,
        closedRecord: existingRes.data || null,
        history: historyRes.data || [],
        preview: {
          cash_sales: roundMoney(cash_sales),
          upi_sales: roundMoney(upi_sales),
          card_sales: roundMoney(card_sales),
          bank_transfer_sales: roundMoney(bank_transfer_sales),
          other_sales: roundMoney(other_sales),
          cash_dues_collected: roundMoney(cash_dues_collected),
          cash_expenses: roundMoney(cash_expenses),
          cash_refunds: roundMoney(cash_refunds),
          cash_paid_suppliers: roundMoney(cash_paid_suppliers),
        },
      })
    }

    if (method === 'POST') {
      const b = await readJsonBody()
      const { data, error } = await db.rpc('pos_close_daily_cash', {
        p_shop_id: shopId,
        p_business_date: b.business_date || istToday(),
        p_opening_cash: roundMoney(b.opening_cash),
        p_actual_cash: roundMoney(b.actual_cash),
        p_notes: String(b.notes || '').trim(),
      })
      if (error) throw error
      return sendJson(res, 201, { closing: data })
    }
  }

  // ------------------------------------------------------------------
  // Extended Analytics (Product-wise, Category-wise, Dead Stock, Locations)
  // ------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/reports/analytics') {
    const start = url.searchParams.get('start') || istToday()
    const end = url.searchParams.get('end') || istToday()
    const { startUtc, endUtc } = istRangeUtc(start, end)

    const [saleItemsRes, prodsRes, catsRes, locStockRes] = await Promise.all([
      db
        .from('sale_items')
        .select('product_id, product_name, quantity, line_total, line_profit, products(category_id), sales!inner(status, sale_date)')
        .eq('shop_id', shopId)
        .eq('sales.status', 'completed')
        .gte('sales.sale_date', startUtc)
        .lte('sales.sale_date', endUtc),
      db.from('products').select('id, name, sku, category_id, quantity, purchase_price, selling_price, updated_at').eq('shop_id', shopId).eq('is_active', true),
      db.from('product_categories').select('id, name').eq('shop_id', shopId),
      db.from('location_stock').select('location_id, quantity, stock_locations(name), products(purchase_price)').eq('shop_id', shopId),
    ])

    if (saleItemsRes.error) throw saleItemsRes.error
    if (prodsRes.error) throw prodsRes.error
    if (catsRes.error) throw catsRes.error
    if (locStockRes.error) throw locStockRes.error

    const catNameById = Object.fromEntries((catsRes.data || []).map((c) => [c.id, c.name]))
    const byProduct = {}
    const byCategory = {}
    const soldProdIds = new Set()

    for (const row of saleItemsRes.data || []) {
      soldProdIds.add(row.product_id)
      const pKey = row.product_id
      if (!byProduct[pKey]) {
        byProduct[pKey] = { product_id: pKey, name: row.product_name, quantity: 0, revenue: 0, profit: 0 }
      }
      byProduct[pKey].quantity += Number(row.quantity || 0)
      byProduct[pKey].revenue = roundMoney(byProduct[pKey].revenue + Number(row.line_total || 0))
      byProduct[pKey].profit = roundMoney(byProduct[pKey].profit + Number(row.line_profit || 0))

      const catId = row.products?.category_id || 'uncategorized'
      const catLabel = catNameById[catId] || 'Uncategorized'
      if (!byCategory[catLabel]) {
        byCategory[catLabel] = { category: catLabel, quantity: 0, revenue: 0, profit: 0 }
      }
      byCategory[catLabel].quantity += Number(row.quantity || 0)
      byCategory[catLabel].revenue = roundMoney(byCategory[catLabel].revenue + Number(row.line_total || 0))
      byCategory[catLabel].profit = roundMoney(byCategory[catLabel].profit + Number(row.line_profit || 0))
    }

    const deadStockCutoff = Date.now() - 60 * 24 * 60 * 60 * 1000
    const deadStock = (prodsRes.data || [])
      .filter((p) => p.quantity > 0 && !soldProdIds.has(p.id) && new Date(p.updated_at).getTime() < deadStockCutoff)
      .slice(0, 25)

    const locationValuationMap = {}
    for (const ls of locStockRes.data || []) {
      const lName = ls.stock_locations?.name || 'Unassigned'
      if (!locationValuationMap[lName]) {
        locationValuationMap[lName] = { location: lName, units: 0, costValue: 0 }
      }
      locationValuationMap[lName].units += Number(ls.quantity || 0)
      locationValuationMap[lName].costValue = roundMoney(
        locationValuationMap[lName].costValue + Number(ls.quantity || 0) * Number(ls.products?.purchase_price || 0)
      )
    }

    return sendJson(res, 200, {
      productSales: Object.values(byProduct).sort((a, b) => b.revenue - a.revenue),
      categorySales: Object.values(byCategory).sort((a, b) => b.revenue - a.revenue),
      deadStock,
      locationValuation: Object.values(locationValuationMap),
    })
  }

  return false
}
