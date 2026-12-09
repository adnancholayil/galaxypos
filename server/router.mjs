import { getServerConfig } from './env.mjs'
import { getSingleShop, getSingleShopId, getSupabaseAdmin, invalidateShopCache } from './supabaseAdmin.mjs'
import { sheetsToXlsxBuffer } from './lib/xlsx.mjs'
import { handleInventoryRoutes } from './routes/inventory.mjs'
import { handleOperationsRoutes } from './routes/operations.mjs'

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) {
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    const err = new Error('Invalid JSON request body')
    err.statusCode = 400
    throw err
  }
}

function istRangeUtc(startDate, endDate) {
  const start = startDate || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const end = endDate || start
  return {
    startUtc: new Date(`${start}T00:00:00+05:30`).toISOString(),
    endUtc: new Date(`${end}T23:59:59.999+05:30`).toISOString(),
  }
}

function roundMoney(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100
}

function extractErrorMessage(err, fallback) {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object') {
    const msg = typeof err.message === 'string' && err.message.trim() ? err.message.trim() : ''
    const details = typeof err.details === 'string' && err.details.trim() ? err.details.trim() : ''
    const hint = typeof err.hint === 'string' && err.hint.trim() ? err.hint.trim() : ''
    const code = typeof err.code === 'string' && err.code.trim() ? `[${err.code}] ` : ''
    if (msg) {
      return `${code}${msg}${details ? ` (${details})` : ''}${hint ? ` — ${hint}` : ''}`
    }
  }
  return fallback
}

function resolveActorName(req, user, bodyName) {
  const rawHeader = req.headers?.['x-user-name']
  let headerName = ''
  if (typeof rawHeader === 'string' && rawHeader.trim()) {
    try {
      headerName = decodeURIComponent(rawHeader.trim())
    } catch {
      headerName = rawHeader.trim()
    }
  }
  const metaName =
    typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : ''
  return (
    String(bodyName || '').trim() ||
    headerName ||
    metaName ||
    (user?.email ? String(user.email).split('@')[0] : '') ||
    'Owner'
  )
}

function isMissingCreatorColumnErr(err) {
  return Boolean(
    err &&
    (err.code === '42703' ||
      err.code === 'PGRST204' ||
      /created_by_name/i.test(String(err.message || '')))
  )
}

async function insertSingleWithCreatorFallback(db, table, payload, actorName) {
  const first = await db
    .from(table)
    .insert({ ...payload, created_by_name: actorName })
    .select()
    .single()
  if (!first.error) return first
  if (!isMissingCreatorColumnErr(first.error)) return first
  return db.from(table).insert(payload).select().single()
}

async function attachCreatorName(db, table, id, shopId, actorName) {
  if (!id || !actorName) return null
  try {
    const { data, error } = await db
      .from(table)
      .update({ created_by_name: actorName })
      .eq('id', id)
      .eq('shop_id', shopId)
      .select('created_by_name')
      .maybeSingle()
    if (error) return null
    return data?.created_by_name || actorName
  } catch {
    return null
  }
}

function getSundayAutoSyncKeyIST(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(date)
  const get = (t) => parts.find((p) => p.type === t)?.value || ''
  const isoDate = `${get('year')}-${get('month')}-${get('day')}`
  if (get('weekday') === 'Mon') {
    const prevSun = new Date(new Date(`${isoDate}T12:00:00+05:30`).getTime() - 24 * 60 * 60 * 1000)
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(prevSun)
  }
  return isoDate
}

const DEFAULT_WEEKLY_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbx3ny59HtDUcSGxh8hiqcD4eORc_GQDcpU3dXROeflIPEbjKGS372L1h65AgOyQ/exec'

function formatPartitionedSingleSheet(shop, periodStart, periodEnd, summary, datasetSet, data) {
  const {
    salesRows,
    ordersRows,
    productsRows,
    catNameById,
    purchasesRows,
    expensesRows,
    paymentsRows,
    repairsRows,
    customersRows,
    suppliersRows,
  } = data

  const grid = []
  const flatRows = []
  const sections = [
    {
      title: '1. WEEKLY SUMMARY',
      headers: ['Shop', 'Period Start', 'Period End', 'Sales Count', 'Sales Total', 'Gross Profit', 'Purchases Total', 'Expenses Total', 'Repairs Total', 'Orders Count', 'Products Count', 'Stock Value'],
      rows: [
        [
          summary.shop_name,
          summary.period_start,
          summary.period_end,
          summary.weekly_sales_count,
          summary.weekly_sales_total,
          summary.weekly_gross_profit,
          summary.weekly_purchases_total,
          summary.weekly_expenses_total,
          summary.weekly_repairs_total,
          summary.weekly_orders_count,
          summary.products_count,
          summary.stock_value,
        ],
      ],
    },
  ]

  if (datasetSet.has('sales')) {
    sections.push({
      title: `2. WEEKLY SALES & BILLS (${salesRows.length})`,
      headers: ['Invoice #', 'Date', 'Customer', 'Phone', 'Subtotal', 'Discount', 'Tax', 'Total', 'Paid', 'Balance Due', 'Method', 'Status', 'Created By'],
      rows: salesRows.map((s) => [
        s.invoice_number,
        s.sale_date,
        s.customer_name || 'Walk-in',
        s.customer_phone || '',
        roundMoney(s.subtotal),
        roundMoney(s.discount),
        roundMoney(s.tax_amount),
        roundMoney(s.total_amount),
        roundMoney(s.paid_amount),
        roundMoney(s.balance_due),
        s.payment_method,
        s.status,
        s.created_by_name || '',
      ]),
    })
  }

  if (datasetSet.has('orders')) {
    sections.push({
      title: `3. WEEKLY ORDERS & TO-DO (${ordersRows.length})`,
      headers: ['Item Name', 'Qty', 'Customer', 'Phone', 'Status', 'Notes', 'Ordered At', 'Created At', 'Created By'],
      rows: ordersRows.map((o) => [
        o.item_name,
        o.quantity,
        o.customer_name || '',
        o.customer_phone || '',
        o.status,
        o.notes || '',
        o.ordered_at || '',
        o.created_at,
        o.created_by_name || '',
      ]),
    })
  }

  if (datasetSet.has('products')) {
    sections.push({
      title: `4. PRODUCTS & STOCK (${productsRows.length})`,
      headers: ['Product Name', 'Type', 'Category', 'Brand', 'Model', 'SKU', 'Barcode', 'Purchase Price', 'Selling Price', 'Stock Qty', 'Min Stock'],
      rows: productsRows.map((p) => [
        p.name,
        p.product_type,
        p.category_id ? catNameById[p.category_id] || '' : '',
        p.brand || '',
        p.model || '',
        p.sku,
        p.barcode || '',
        roundMoney(p.purchase_price),
        roundMoney(p.selling_price),
        p.quantity,
        p.min_stock_level,
      ]),
    })
  }

  if (datasetSet.has('purchases')) {
    sections.push({
      title: `5. WEEKLY PURCHASES (${purchasesRows.length})`,
      headers: ['Invoice #', 'Date', 'Supplier', 'Total', 'Paid', 'Status', 'Method', 'Notes', 'Created By'],
      rows: purchasesRows.map((p) => [
        p.invoice_number,
        p.purchase_date,
        p.supplier_name || 'Direct',
        roundMoney(p.total_amount),
        roundMoney(p.paid_amount),
        p.payment_status,
        p.payment_method,
        p.notes || '',
        p.created_by_name || '',
      ]),
    })
  }

  if (datasetSet.has('expenses')) {
    sections.push({
      title: `6. WEEKLY EXPENSES (${expensesRows.length})`,
      headers: ['Date', 'Title', 'Category', 'Amount', 'Method', 'Notes', 'Created By'],
      rows: expensesRows.map((e) => [
        e.expense_date,
        e.title,
        e.category,
        roundMoney(e.amount),
        e.payment_method,
        e.notes || '',
        e.created_by_name || '',
      ]),
    })
  }

  if (datasetSet.has('payments')) {
    sections.push({
      title: `7. WEEKLY PAYMENTS (${paymentsRows.length})`,
      headers: ['Paid At', 'Reference Type', 'Direction', 'Method', 'Amount', 'Status', 'Notes', 'Created By'],
      rows: paymentsRows.map((p) => [
        p.paid_at,
        p.reference_type,
        p.direction,
        p.payment_method,
        roundMoney(p.amount),
        p.payment_status,
        p.notes || '',
        p.created_by_name || '',
      ]),
    })
  }

  if (datasetSet.has('repair_jobs')) {
    sections.push({
      title: `8. WEEKLY REPAIR JOBS (${repairsRows.length})`,
      headers: ['Job #', 'Date', 'Customer', 'Phone', 'Brand', 'Model', 'Service', 'Charge', 'Status', 'Delivery', 'Created By'],
      rows: repairsRows.map((r) => [
        r.job_number,
        r.service_date,
        r.customer_name || '',
        r.customer_phone || '',
        r.device_brand || '',
        r.mobile_model || '',
        r.service_name || '',
        roundMoney(r.service_charge),
        r.status,
        r.delivery_status || '',
        r.created_by_name || '',
      ]),
    })
  }

  if (datasetSet.has('customers')) {
    sections.push({
      title: `9. CUSTOMERS (${customersRows.length})`,
      headers: ['Name', 'Phone', 'Email', 'Address', 'Notes'],
      rows: customersRows.map((c) => [c.name, c.phone || '', c.email || '', c.address || '', c.notes || '']),
    })
  }

  if (datasetSet.has('suppliers')) {
    sections.push({
      title: `10. SUPPLIERS (${suppliersRows.length})`,
      headers: ['Name', 'Company', 'Phone', 'GSTIN', 'Email', 'Address'],
      rows: suppliersRows.map((s) => [s.name, s.company_name || '', s.contact_number || '', s.gstin || '', s.email || '', s.address || '']),
    })
  }

  const maxDataCols = Math.max(12, ...sections.map((s) => s.headers.length))

  grid.push([`${shop.name} - WEEKLY BACKUP (${periodStart} to ${periodEnd})`])
  grid.push([])

  const pushFlatRow = (sectionTag, cols) => {
    const obj = { Section: sectionTag }
    for (let i = 0; i < maxDataCols; i++) {
      obj[`Col_${i + 1}`] = cols[i] !== undefined ? cols[i] : ''
    }
    flatRows.push(obj)
  }

  pushFlatRow('BACKUP INFO', [`${shop.name} (${periodStart} to ${periodEnd})`, `Exported: ${summary.exported_at}`])
  pushFlatRow('', [])

  for (const sec of sections) {
    grid.push([`=== ${sec.title} ===`])
    grid.push(sec.headers)
    pushFlatRow(`=== ${sec.title} ===`, [])
    pushFlatRow('COLUMNS', sec.headers)
    if (sec.rows.length === 0) {
      grid.push(['No records for this period'])
      pushFlatRow('EMPTY', ['No records for this period'])
    } else {
      for (const r of sec.rows) {
        grid.push(r)
        pushFlatRow(sec.title.split(' ')[1] || 'DATA', r)
      }
    }
    grid.push([])
    pushFlatRow('', [])
  }

  return [{ name: 'Weekly_Backup', partitioned: true, grid, rows: flatRows }]
}

async function buildWeeklyBackupPayload(db, shop, shopId, { startDate, endDate, datasets, categoryIds, sheetLayout }) {
  const effectiveEnd =
    String(endDate || '').trim() ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const startDefault = new Date(new Date(`${effectiveEnd}T12:00:00+05:30`).getTime() - 6 * 24 * 60 * 60 * 1000)
  const effectiveStart =
    String(startDate || '').trim() ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(startDefault)
  const { startUtc, endUtc } = istRangeUtc(effectiveStart, effectiveEnd)

  const datasetList =
    Array.isArray(datasets) && datasets.length > 0
      ? datasets
      : ['sales', 'orders', 'products', 'purchases', 'expenses', 'payments']
  const datasetSet = new Set(datasetList)
  const catFilter = Array.isArray(categoryIds) ? categoryIds.filter(Boolean) : []

  const [
    salesRes,
    ordersRes,
    productsRes,
    purchasesRes,
    expensesRes,
    paymentsRes,
    repairsRes,
    customersRes,
    suppliersRes,
    catsRes,
  ] = await Promise.all([
    datasetSet.has('sales')
      ? db
          .from('sales')
          .select('*')
          .eq('shop_id', shopId)
          .gte('sale_date', startUtc)
          .lte('sale_date', endUtc)
          .order('sale_date', { ascending: false })
      : Promise.resolve({ data: [] }),
    datasetSet.has('orders')
      ? db
          .from('shop_orders')
          .select('*')
          .eq('shop_id', shopId)
          .gte('created_at', startUtc)
          .lte('created_at', endUtc)
          .order('created_at', { ascending: false })
          .then((r) => (r.error ? { data: [] } : r))
      : Promise.resolve({ data: [] }),
    datasetSet.has('products')
      ? db
          .from('products')
          .select('*')
          .eq('shop_id', shopId)
          .eq('is_active', true)
          .order('name')
      : Promise.resolve({ data: [] }),
    datasetSet.has('purchases')
      ? db
          .from('purchases')
          .select('*')
          .eq('shop_id', shopId)
          .gte('purchase_date', startUtc)
          .lte('purchase_date', endUtc)
          .order('purchase_date', { ascending: false })
      : Promise.resolve({ data: [] }),
    datasetSet.has('expenses')
      ? db
          .from('expenses')
          .select('*')
          .eq('shop_id', shopId)
          .gte('expense_date', startUtc)
          .lte('expense_date', endUtc)
          .order('expense_date', { ascending: false })
      : Promise.resolve({ data: [] }),
    datasetSet.has('payments')
      ? db
          .from('payments')
          .select('*')
          .eq('shop_id', shopId)
          .gte('paid_at', startUtc)
          .lte('paid_at', endUtc)
          .order('paid_at', { ascending: false })
      : Promise.resolve({ data: [] }),
    datasetSet.has('repair_jobs')
      ? db
          .from('service_records')
          .select('*')
          .eq('shop_id', shopId)
          .gte('service_date', startUtc)
          .lte('service_date', endUtc)
          .order('service_date', { ascending: false })
      : Promise.resolve({ data: [] }),
    datasetSet.has('customers')
      ? db.from('customers').select('*').eq('shop_id', shopId).order('name')
      : Promise.resolve({ data: [] }),
    datasetSet.has('suppliers')
      ? db.from('suppliers').select('*').eq('shop_id', shopId).order('name')
      : Promise.resolve({ data: [] }),
    db.from('product_categories').select('id, name').eq('shop_id', shopId),
  ])

  const catNameById = Object.fromEntries((catsRes.data || []).map((c) => [c.id, c.name]))
  const salesRows = salesRes.data || []
  const ordersRows = ordersRes.data || []
  const rawProducts = productsRes.data || []
  const productsRows =
    catFilter.length > 0
      ? rawProducts.filter((p) => p.category_id && catFilter.includes(p.category_id))
      : rawProducts
  const purchasesRows = purchasesRes.data || []
  const expensesRows = expensesRes.data || []
  const paymentsRows = paymentsRes.data || []
  const repairsRows = repairsRes.data || []
  const customersRows = customersRes.data || []
  const suppliersRows = suppliersRes.data || []

  const completedSales = salesRows.filter((s) => s.status === 'completed')
  const summary = {
    shop_name: shop.name,
    period_start: effectiveStart,
    period_end: effectiveEnd,
    weekly_sales_count: completedSales.length,
    weekly_sales_total: roundMoney(completedSales.reduce((s, r) => s + Number(r.total_amount || 0), 0)),
    weekly_gross_profit: roundMoney(completedSales.reduce((s, r) => s + Number(r.gross_profit || 0), 0)),
    weekly_purchases_total: roundMoney(purchasesRows.reduce((s, r) => s + Number(r.total_amount || 0), 0)),
    weekly_expenses_total: roundMoney(expensesRows.reduce((s, r) => s + Number(r.amount || 0), 0)),
    weekly_repairs_total: roundMoney(repairsRows.reduce((s, r) => s + Number(r.service_charge || 0), 0)),
    weekly_orders_count: ordersRows.length,
    products_count: productsRows.length,
    stock_value: roundMoney(
      productsRows.reduce((s, p) => s + Number(p.purchase_price || 0) * Number(p.quantity || 0), 0)
    ),
    exported_at: new Date().toISOString(),
  }

  const useSinglePartitioned = sheetLayout !== 'multiple_tabs'
  if (useSinglePartitioned) {
    const sheets = formatPartitionedSingleSheet(shop, effectiveStart, effectiveEnd, summary, datasetSet, {
      salesRows,
      ordersRows,
      productsRows,
      catNameById,
      purchasesRows,
      expensesRows,
      paymentsRows,
      repairsRows,
      customersRows,
      suppliersRows,
    })
    return { periodStart: effectiveStart, periodEnd: effectiveEnd, summary, sheets, sheetLayout: 'single_partitioned' }
  }

  const sheets = [{ name: 'Summary', rows: [summary] }]
  if (datasetSet.has('sales')) sheets.push({ name: 'Weekly_Sales', rows: salesRows })
  if (datasetSet.has('orders')) sheets.push({ name: 'Weekly_Orders', rows: ordersRows })
  if (datasetSet.has('products')) {
    sheets.push({
      name: 'Products_Stock',
      rows: productsRows.map((p) => ({
        ...p,
        category_name: p.category_id ? catNameById[p.category_id] || '' : '',
      })),
    })
  }
  if (datasetSet.has('purchases')) sheets.push({ name: 'Weekly_Purchases', rows: purchasesRows })
  if (datasetSet.has('expenses')) sheets.push({ name: 'Weekly_Expenses', rows: expensesRows })
  if (datasetSet.has('payments')) sheets.push({ name: 'Weekly_Payments', rows: paymentsRows })
  if (datasetSet.has('repair_jobs')) sheets.push({ name: 'Weekly_Repairs', rows: repairsRows })
  if (datasetSet.has('customers')) sheets.push({ name: 'Customers', rows: customersRows })
  if (datasetSet.has('suppliers')) sheets.push({ name: 'Suppliers', rows: suppliersRows })

  return { periodStart: effectiveStart, periodEnd: effectiveEnd, summary, sheets, sheetLayout: 'multiple_tabs' }
}

async function markWeekendBackupInSettings(db, shopId, { weekendKey, autoSyncWeekKey }) {
  if (!weekendKey && !autoSyncWeekKey) return
  const { data: existingSetting } = await db
    .from('app_settings')
    .select('value')
    .eq('shop_id', shopId)
    .eq('key', 'weekly_backup')
    .maybeSingle()
  const prevVal = existingSetting?.value && typeof existingSetting.value === 'object' ? existingSetting.value : {}
  await db.from('app_settings').upsert(
    {
      shop_id: shopId,
      key: 'weekly_backup',
      value: {
        ...prevVal,
        ...(weekendKey ? { last_backup_weekend_key: String(weekendKey) } : {}),
        ...(autoSyncWeekKey ? { last_auto_sync_week_key: String(autoSyncWeekKey) } : {}),
        last_backup_at: new Date().toISOString(),
      },
    },
    { onConflict: 'shop_id,key' }
  )
}

async function pushWeeklyToGoogleSheet(webhookUrl, { shopName, periodStart, periodEnd, summary, sheets }) {
  const webhook = String(webhookUrl || '').trim()
  if (!webhook.startsWith('https://script.google.com/macros/')) {
    const err = new Error('Google Sheets Webhook URL must start with https://script.google.com/macros/')
    err.statusCode = 400
    throw err
  }
  const pushRes = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopName, periodStart, periodEnd, summary, sheets }),
  })
  const bodyText = await pushRes.text().catch(() => '')
  if (!pushRes.ok) {
    const err = new Error(
      `Google Apps Script returned ${pushRes.status}: ${bodyText.slice(0, 180) || 'Failed to push sheet'}`
    )
    err.statusCode = 502
    throw err
  }
  const trimmed = bodyText.trim()
  if (trimmed.startsWith('<')) {
    const err = new Error(
      'Google Apps Script returned an HTML login/error page. Ensure Web App deployment access is set to "Anyone".'
    )
    err.statusCode = 502
    throw err
  }
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed && parsed.ok === false) {
        const err = new Error(String(parsed.error || 'Google Apps Script reported failure'))
        err.statusCode = 502
        throw err
      }
    } catch (parseErr) {
      if (parseErr && parseErr.statusCode === 502) throw parseErr
    }
  }
}

export async function handleApiRequest(req, res) {
  const url = new URL(req.url || '/', 'http://localhost')
  const pathname = url.pathname
  const method = req.method || 'GET'

  try {
    // Health check (does not throw on missing service_role key)
    if (method === 'GET' && pathname === '/api/health') {
      const cfg = getServerConfig()
      if (!cfg.isConfigured) {
        return sendJson(res, 200, {
          ok: false,
          configured: false,
          message:
            'Missing SUPABASE_SERVICE_ROLE_KEY in .env (server-only). Add it to connect Galaxy POS to Supabase.',
        })
      }
      if (cfg.serviceRoleKey.startsWith('sb_publishable_')) {
        return sendJson(res, 200, {
          ok: false,
          configured: false,
          message:
            'SUPABASE_SERVICE_ROLE_KEY is set to a publishable key (sb_publishable_...). Set your Supabase secret / service_role key instead.',
        })
      }
      try {
        const shop = await getSingleShop()
        return sendJson(res, 200, { ok: true, configured: true, shopName: shop.name, shopId: shop.id })
      } catch (err) {
        return sendJson(res, 200, {
          ok: false,
          configured: true,
          message: extractErrorMessage(err, 'Database connection check failed'),
        })
      }
    }

    const db = getSupabaseAdmin()
    const cfg = getServerConfig()

    // Scheduled Vercel Cron weekly Google Sheets sync (authorized via CRON_SECRET or x-vercel-cron)
    if (method === 'GET' && pathname === '/api/cron/weekly-backup') {
      const cronSecret = (process.env.CRON_SECRET || '').trim()
      const authHdr = req.headers?.authorization || ''
      const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : ''
      const isVercelCron = String(req.headers?.['x-vercel-cron'] || '') === '1'
      if (cronSecret ? bearer !== cronSecret : !isVercelCron) {
        return sendJson(res, 401, { error: 'Unauthorized cron invocation.' })
      }

      const shop = await getSingleShop()
      const { data: settingRow } = await db
        .from('app_settings')
        .select('value')
        .eq('shop_id', shop.id)
        .eq('key', 'weekly_backup')
        .maybeSingle()
      const weeklyCfg = settingRow?.value && typeof settingRow.value === 'object' ? settingRow.value : {}
      const webhookUrl = String(weeklyCfg.apps_script_webhook_url || DEFAULT_WEEKLY_WEBHOOK_URL).trim()

      if (weeklyCfg.auto_sync_google_sheet === false) {
        return sendJson(res, 200, { ok: true, skipped: true, reason: 'Automatic weekly sync disabled in Settings' })
      }
      if (!webhookUrl) {
        return sendJson(res, 200, { ok: true, skipped: true, reason: 'No Google Apps Script Webhook URL configured' })
      }

      const autoSyncWeekKey = getSundayAutoSyncKeyIST()
      if (weeklyCfg.last_auto_sync_week_key === autoSyncWeekKey) {
        return sendJson(res, 200, { ok: true, skipped: true, reason: 'Weekly backup already synced for this Sunday night', autoSyncWeekKey })
      }

      const payload = await buildWeeklyBackupPayload(db, shop, shop.id, {
        datasets: weeklyCfg.datasets,
        categoryIds: weeklyCfg.category_ids,
        sheetLayout: weeklyCfg.sheet_layout || 'single_partitioned',
      })
      await pushWeeklyToGoogleSheet(webhookUrl, {
        shopName: shop.name,
        ...payload,
      })
      await markWeekendBackupInSettings(db, shop.id, { autoSyncWeekKey })
      return sendJson(res, 200, {
        ok: true,
        pushed: true,
        autoSyncWeekKey,
        periodStart: payload.periodStart,
        periodEnd: payload.periodEnd,
      })
    }

    // Require verified Supabase Auth JWT on all data API routes
    const authHeader = req.headers?.authorization || ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!token) {
      return sendJson(res, 401, { error: 'Authentication required. Please sign in.' })
    }

    const { data: userData, error: authErr } = await db.auth.getUser(token)
    if (authErr || !userData?.user) {
      return sendJson(res, 401, { error: 'Session expired or invalid. Please sign in again.' })
    }

    const allowedEmails = Array.isArray(cfg.ownerEmails)
      ? cfg.ownerEmails
      : cfg.ownerEmail
        ? [cfg.ownerEmail]
        : []
    const signedEmail = (userData.user.email || '').trim().toLowerCase()
    if (allowedEmails.length > 0 && !allowedEmails.includes(signedEmail)) {
      return sendJson(res, 403, {
        error: `Access restricted for "${userData.user.email || 'unknown'}": update OWNER_EMAIL in Vercel Environment Variables to match your signed-in account, or sign in with the configured owner email.`,
      })
    }

    const shopId = await getSingleShopId()

    // Modular Inventory (Variants, IMEIs, Locations, Transfers, Import/Export) & Operations (Cash Closing, Analytics, Ledgers)
    if (await handleInventoryRoutes({ db, shopId, pathname, method, url, readJsonBody: () => readJsonBody(req), res }) !== false) {
      return
    }
    if (await handleOperationsRoutes({ db, shopId, pathname, method, url, readJsonBody: () => readJsonBody(req), res }) !== false) {
      return
    }

    // ------------------------------------------------------------------
    // Shop & Settings
    // ------------------------------------------------------------------
    if (pathname === '/api/shop') {
      if (method === 'GET') {
        const shop = await getSingleShop()
        const [settingsRes, notifRes] = await Promise.all([
          db.from('app_settings').select('*').eq('shop_id', shop.id),
          db
            .from('notifications')
            .select('*')
            .eq('shop_id', shop.id)
            .order('created_at', { ascending: false })
            .limit(40),
        ])
        return sendJson(res, 200, {
          shop,
          settings: settingsRes.data || [],
          notifications: notifRes.data || [],
        })
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req)
        const { settingsUpdates, ...shopFields } = body
        const allowedShop = {
          ...(shopFields.name !== undefined ? { name: String(shopFields.name).trim() || 'GALAXY MOBILES' } : {}),
          ...(shopFields.address !== undefined ? { address: String(shopFields.address).trim() } : {}),
          ...(shopFields.phone !== undefined ? { phone: String(shopFields.phone).trim() } : {}),
          ...(shopFields.email !== undefined ? { email: String(shopFields.email).trim() } : {}),
          ...(shopFields.gstin !== undefined ? { gstin: String(shopFields.gstin).trim() } : {}),
          ...(shopFields.logo_url !== undefined ? { logo_url: String(shopFields.logo_url).trim() } : {}),
          ...(shopFields.date_format !== undefined ? { date_format: String(shopFields.date_format) } : {}),
          ...(shopFields.invoice_prefix !== undefined ? { invoice_prefix: String(shopFields.invoice_prefix).trim() || 'GM' } : {}),
          ...(shopFields.invoice_footer !== undefined ? { invoice_footer: String(shopFields.invoice_footer).trim() } : {}),
        }

        let updated = null
        if (Object.keys(allowedShop).length > 0) {
          const { data: shopUpdated, error } = await db
            .from('shops')
            .update(allowedShop)
            .eq('id', shopId)
            .select()
            .maybeSingle()
          if (error) throw error
          if (!shopUpdated) return sendJson(res, 404, { error: 'Shop not found' })
          updated = shopUpdated
        } else {
          const { data: currentShop, error } = await db
            .from('shops')
            .select('*')
            .eq('id', shopId)
            .maybeSingle()
          if (error) throw error
          if (!currentShop) return sendJson(res, 404, { error: 'Shop not found' })
          updated = currentShop
        }

        if (settingsUpdates && typeof settingsUpdates === 'object') {
          for (const [key, val] of Object.entries(settingsUpdates)) {
            const { error: upsertErr } = await db
              .from('app_settings')
              .upsert({ shop_id: shopId, key, value: val }, { onConflict: 'shop_id,key' })
            if (upsertErr) throw upsertErr
          }
        }
        invalidateShopCache()
        return sendJson(res, 200, { shop: updated })
      }
    }

    // ------------------------------------------------------------------
    // Dashboard Metrics & Live Overview
    // ------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/dashboard') {
      const todayIST =
        url.searchParams.get('date') ||
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

      const [metricsRes, salesRes, purchasesRes, productsRes, repairsRes] = await Promise.all([
        db.rpc('pos_dashboard_metrics', { p_shop_id: shopId, p_ist_date: todayIST }),
        db
          .from('sales')
          .select('*')
          .eq('shop_id', shopId)
          .order('sale_date', { ascending: false })
          .limit(8),
        db
          .from('purchases')
          .select('*')
          .eq('shop_id', shopId)
          .order('purchase_date', { ascending: false })
          .limit(6),
        db
          .from('products')
          .select('*')
          .eq('shop_id', shopId)
          .eq('is_active', true)
          .order('quantity', { ascending: true })
          .limit(40),
        db
          .from('service_records')
          .select('*')
          .eq('shop_id', shopId)
          .in('status', ['pending', 'diagnosing', 'waiting_for_parts', 'in_progress'])
          .order('service_date', { ascending: false })
          .limit(6),
      ])

      let metrics = metricsRes.data
      if (metricsRes.error) {
        // Fallback aggregation if migration RPC is not yet run
        const allProds = productsRes.data || []
        metrics = {
          today_sales: 0,
          today_product_sales: 0,
          today_service_income: 0,
          today_profit: 0,
          today_expenses: 0,
          total_products: allProds.length,
          total_stock_value: allProds.reduce((s, p) => s + Number(p.purchase_price || 0) * Number(p.quantity || 0), 0),
          low_stock_count: allProds.filter((p) => p.quantity <= p.min_stock_level).length,
          pending_repairs: (repairsRes.data || []).length,
          today_transactions: 0,
          cash_received: 0,
          upi_received: 0,
          card_bank_received: 0,
          customer_outstanding: 0,
          daily_closed: false,
        }
      }

      const lowStock = (productsRes.data || [])
        .filter((p) => p.quantity <= p.min_stock_level)
        .slice(0, 8)

      return sendJson(res, 200, {
        metrics,
        recentSales: salesRes.data || [],
        recentPurchases: purchasesRes.data || [],
        lowStockProducts: lowStock,
        pendingRepairs: repairsRes.data || [],
      })
    }

    // ------------------------------------------------------------------
    // Global Search
    // ------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/search') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase()
      if (!q) {
        return sendJson(res, 200, { products: [], sales: [], customers: [], services: [] })
      }
      const [pRes, sRes, cRes, svcRes] = await Promise.all([
        db
          .from('products')
          .select('id, name, brand, model, sku, barcode, imei_number, serial_number, selling_price, quantity, ram, storage, color')
          .eq('shop_id', shopId)
          .eq('is_active', true)
          .limit(1000),
        db
          .from('sales')
          .select('id, invoice_number, customer_name, customer_phone, total_amount, sale_date')
          .eq('shop_id', shopId)
          .order('sale_date', { ascending: false })
          .limit(300),
        db
          .from('customers')
          .select('id, name, phone, email')
          .eq('shop_id', shopId)
          .limit(300),
        db
          .from('service_records')
          .select('id, job_number, service_name, mobile_model, customer_name, customer_phone, imei_number, status, service_date')
          .eq('shop_id', shopId)
          .order('service_date', { ascending: false })
          .limit(300),
      ])

      const products = (pRes.data || [])
        .filter((p) =>
          [p.name, p.brand, p.model, p.sku, p.barcode, p.imei_number, p.serial_number, p.ram, p.storage, p.color]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
        )
        .slice(0, 12)
      const sales = (sRes.data || [])
        .filter((s) =>
          [s.invoice_number, s.customer_name, s.customer_phone]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
        )
        .slice(0, 8)
      const customers = (cRes.data || [])
        .filter((c) =>
          [c.name, c.phone, c.email].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
        )
        .slice(0, 8)
      const services = (svcRes.data || [])
        .filter((r) =>
          [r.job_number, r.service_name, r.mobile_model, r.customer_name, r.customer_phone, r.imei_number]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
        )
        .slice(0, 8)

      return sendJson(res, 200, { products, sales, customers, services })
    }

    // ------------------------------------------------------------------
    // Categories
    // ------------------------------------------------------------------
    if (pathname === '/api/categories') {
      if (method === 'GET') {
        const { data, error } = await db
          .from('product_categories')
          .select('*')
          .eq('shop_id', shopId)
          .order('name')
        if (error) throw error
        return sendJson(res, 200, { categories: data || [] })
      }
      if (method === 'POST') {
        const body = await readJsonBody(req)
        const catName = String(body.name || '').trim()
        if (!catName) {
          return sendJson(res, 400, { error: 'Category name is required.' })
        }
        const { data, error } = await db
          .from('product_categories')
          .insert({
            shop_id: shopId,
            name: catName,
            description: String(body.description || '').trim(),
          })
          .select()
          .single()
        if (error) {
          if (error.code === '23505') {
            return sendJson(res, 409, { error: `Category "${catName}" already exists.` })
          }
          throw error
        }
        return sendJson(res, 201, { category: data })
      }
    }

    const catMatch = pathname.match(/^\/api\/categories\/([0-9a-f-]+)$/i)
    if (catMatch) {
      const catId = catMatch[1]
      if (method === 'PATCH') {
        const body = await readJsonBody(req)
        const patch = {}
        if (body.name !== undefined) {
          const catName = String(body.name || '').trim()
          if (!catName) return sendJson(res, 400, { error: 'Category name is required.' })
          patch.name = catName
        }
        if (body.description !== undefined) {
          patch.description = String(body.description || '').trim()
        }
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No category changes provided.' })
        }
        const { data, error } = await db
          .from('product_categories')
          .update(patch)
          .eq('id', catId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) {
          if (error.code === '23505') {
            return sendJson(res, 409, { error: `Category "${patch.name}" already exists.` })
          }
          throw error
        }
        if (!data) return sendJson(res, 404, { error: 'Category not found' })
        return sendJson(res, 200, { category: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('product_categories')
          .delete()
          .eq('id', catId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) {
          if (error.code === '23503') {
            return sendJson(res, 409, { error: 'Cannot delete category linked to existing products.' })
          }
          throw error
        }
        if (!removed) return sendJson(res, 404, { error: 'Category not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Products CRUD
    // ------------------------------------------------------------------
    if (pathname === '/api/products') {
      if (method === 'GET') {
        const includeInactive = url.searchParams.get('includeInactive') === 'true'
        const q = (url.searchParams.get('q') || '').trim().toLowerCase()
        const page = Number(url.searchParams.get('page') || 0)
        const pageSize = Math.min(Math.max(Number(url.searchParams.get('pageSize') || 50), 1), 200)

        let query = db
          .from('products')
          .select('*, product_variants(*)')
          .eq('shop_id', shopId)
          .order('name')
        if (!includeInactive) query = query.eq('is_active', true)
        const [{ data, error }, recentPurchRes] = await Promise.all([
          query,
          db
            .from('purchase_items')
            .select('product_id, created_at')
            .eq('shop_id', shopId)
            .order('created_at', { ascending: false })
            .limit(250),
        ])
        if (error) throw error
        const lastPurchasedMap = {}
        for (const pi of recentPurchRes.data || []) {
          if (pi.product_id && !lastPurchasedMap[pi.product_id]) {
            lastPurchasedMap[pi.product_id] = pi.created_at
          }
        }
        let rows = (data || []).map((p) => ({
          ...p,
          last_purchased_at: lastPurchasedMap[p.id] || p.created_at,
        }))
        if (q) {
          rows = rows.filter((p) =>
            [p.name, p.brand, p.model, p.sku, p.barcode, p.imei_number, p.serial_number, p.subcategory]
              .filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(q))
          )
        }
        if (page > 0) {
          const total = rows.length
          const paged = rows.slice((page - 1) * pageSize, page * pageSize)
          return sendJson(res, 200, { products: paged, total, page, pageSize })
        }
        return sendJson(res, 200, { products: rows })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const prodName = String(b.name || '').trim()
        const prodSku = String(b.sku || '').trim()
        if (!prodName || !prodSku) {
          return sendJson(res, 400, { error: 'Product name and SKU are required.' })
        }

        const qty = Math.max(Math.floor(Number(b.quantity || 0)), 0)
        const { data: product, error } = await db
          .from('products')
          .insert({
            shop_id: shopId,
            category_id: b.category_id || null,
            subcategory: String(b.subcategory || '').trim(),
            supplier_id: b.supplier_id || null,
            default_location_id: b.default_location_id || null,
            product_type: b.product_type || 'smartphone',
            name: prodName,
            brand: String(b.brand || '').trim(),
            model: String(b.model || '').trim(),
            sku: prodSku,
            barcode: String(b.barcode || '').trim() || null,
            imei_number: String(b.imei_number || '').trim(),
            serial_number: String(b.serial_number || '').trim(),
            ram: String(b.ram || '').trim(),
            storage: String(b.storage || '').trim(),
            color: String(b.color || '').trim(),
            purchase_price: Math.max(roundMoney(b.purchase_price), 0),
            selling_price: Math.max(roundMoney(b.selling_price), 0),
            quantity: qty,
            min_stock_level: Math.max(Math.floor(Number(b.min_stock_level ?? 3)), 0),
            warranty_months: Math.max(Math.floor(Number(b.warranty_months ?? 0)), 0),
            warranty_notes: String(b.warranty_notes || '').trim(),
            tax_rate: Math.max(roundMoney(b.tax_rate), 0),
            description: String(b.description || '').trim(),
            image_url: String(b.image_url || '').trim(),
          })
          .select()
          .single()
        if (error) {
          if (error.code === '23505') {
            return sendJson(res, 409, { error: 'A product with this SKU or barcode already exists.' })
          }
          throw error
        }

        if (b.default_location_id && qty > 0) {
          try {
            await db.from('location_stock').insert({
              shop_id: shopId,
              location_id: b.default_location_id,
              product_id: product.id,
              quantity: qty,
            })
          } catch {
            // Non-blocking if optional location stock insert fails
          }
        }

        if (String(b.imei_number || '').trim()) {
          try {
            await db.from('product_imeis').insert({
              shop_id: shopId,
              product_id: product.id,
              imei_1: String(b.imei_number).trim(),
              serial_number: String(b.serial_number || '').trim(),
              purchase_price: roundMoney(b.purchase_price),
              selling_price: roundMoney(b.selling_price),
              warranty_months: Math.max(Math.floor(Number(b.warranty_months ?? 12)), 0),
              location_id: b.default_location_id || null,
              status: qty > 0 ? 'available' : 'sold',
            })
          } catch {
            // Non-blocking if IMEI already registered separately
          }
        }

        if (qty > 0) {
          try {
            await db.from('stock_movements').insert({
              shop_id: shopId,
              product_id: product.id,
              movement_type: 'initial',
              quantity_change: qty,
              quantity_before: 0,
              quantity_after: qty,
              reference_type: 'product',
              reference_id: product.id,
              reason: 'Initial opening stock',
            })
          } catch {
            // Non-blocking stock movement log failure
          }
        }
        return sendJson(res, 201, { product })
      }
    }

    const productMatch = pathname.match(/^\/api\/products\/([0-9a-f-]+)$/i)
    if (productMatch) {
      const prodId = productMatch[1]
      if (method === 'GET') {
        const [pRes, vRes, iRes, lRes, sRes, purRes, mRes] = await Promise.all([
          db.from('products').select('*').eq('id', prodId).eq('shop_id', shopId).maybeSingle(),
          db.from('product_variants').select('*, stock_locations(name)').eq('shop_id', shopId).eq('product_id', prodId).eq('is_active', true).order('quality_level'),
          db.from('product_imeis').select('*, stock_locations(name), customers(name, phone)').eq('shop_id', shopId).eq('product_id', prodId).order('created_at', { ascending: false }),
          db.from('location_stock').select('*, stock_locations(name, code)').eq('shop_id', shopId).eq('product_id', prodId),
          db
            .from('sale_items')
            .select('*, sales(invoice_number, customer_name, sale_date, status)')
            .eq('shop_id', shopId)
            .eq('product_id', prodId)
            .order('created_at', { ascending: false })
            .limit(20),
          db
            .from('purchase_items')
            .select('*, purchases(invoice_number, supplier_name, purchase_date)')
            .eq('shop_id', shopId)
            .eq('product_id', prodId)
            .order('created_at', { ascending: false })
            .limit(20),
          db
            .from('stock_movements')
            .select('*, stock_locations(name)')
            .eq('shop_id', shopId)
            .eq('product_id', prodId)
            .order('created_at', { ascending: false })
            .limit(20),
        ])
        if (pRes.error) throw pRes.error
        if (!pRes.data) return sendJson(res, 404, { error: 'Product not found' })
        return sendJson(res, 200, {
          product: pRes.data,
          variants: vRes.data || [],
          imeis: iRes.data || [],
          locationStock: lRes.data || [],
          salesHistory: sRes.data || [],
          purchaseHistory: purRes.data || [],
          movements: mRes.data || [],
        })
      }
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = {}
        const strFields = [
          'product_type',
          'subcategory',
          'name',
          'brand',
          'model',
          'sku',
          'imei_number',
          'serial_number',
          'ram',
          'storage',
          'color',
          'warranty_notes',
          'description',
          'image_url',
        ]
        for (const f of strFields) {
          if (b[f] !== undefined) patch[f] = String(b[f]).trim()
        }
        if (patch.name !== undefined && !patch.name) {
          return sendJson(res, 400, { error: 'Product name is required.' })
        }
        if (patch.sku !== undefined && !patch.sku) {
          return sendJson(res, 400, { error: 'Product SKU is required.' })
        }
        if (b.category_id !== undefined) patch.category_id = b.category_id || null
        if (b.supplier_id !== undefined) patch.supplier_id = b.supplier_id || null
        if (b.default_location_id !== undefined) patch.default_location_id = b.default_location_id || null
        if (b.has_variants !== undefined) patch.has_variants = Boolean(b.has_variants)
        if (b.barcode !== undefined) patch.barcode = String(b.barcode || '').trim() || null
        if (b.purchase_price !== undefined) patch.purchase_price = Math.max(roundMoney(b.purchase_price), 0)
        if (b.selling_price !== undefined) patch.selling_price = Math.max(roundMoney(b.selling_price), 0)
        if (b.min_stock_level !== undefined) patch.min_stock_level = Math.max(Math.floor(Number(b.min_stock_level)), 0)
        if (b.warranty_months !== undefined) patch.warranty_months = Math.max(Math.floor(Number(b.warranty_months)), 0)
        if (b.tax_rate !== undefined) patch.tax_rate = Math.max(roundMoney(b.tax_rate), 0)
        if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active)
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No product fields provided to update.' })
        }

        const { data, error } = await db
          .from('products')
          .update(patch)
          .eq('id', prodId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) {
          if (error.code === '23505') {
            return sendJson(res, 409, { error: 'Another product already uses this SKU or barcode.' })
          }
          throw error
        }
        if (!data) return sendJson(res, 404, { error: 'Product not found' })
        return sendJson(res, 200, { product: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('products')
          .delete()
          .eq('id', prodId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) {
          // Preserve financial history if linked to sales/purchases by archiving
          const { data: archivedRow, error: archErr } = await db
            .from('products')
            .update({ is_active: false })
            .eq('id', prodId)
            .eq('shop_id', shopId)
            .select('id')
            .maybeSingle()
          if (archErr) throw archErr
          if (!archivedRow) return sendJson(res, 404, { error: 'Product not found' })
          return sendJson(res, 200, { archived: true })
        }
        if (!removed) return sendJson(res, 404, { error: 'Product not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Stock Movements & Adjustments
    // ------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/stock/movements') {
      const { data, error } = await db
        .from('stock_movements')
        .select('*, products(name, sku, brand)')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(150)
      if (error) throw error
      return sendJson(res, 200, { movements: data || [] })
    }

    if (method === 'POST' && pathname === '/api/stock/adjust') {
      const b = await readJsonBody(req)
      const actorName = resolveActorName(req, userData.user, b.created_by_name)
      const { data, error } = await db.rpc('pos_adjust_stock', {
        p_shop_id: shopId,
        p_product_id: b.product_id,
        p_adjustment_type: b.adjustment_type,
        p_quantity: Math.floor(Number(b.quantity || 0)),
        p_reason: String(b.reason || '').trim(),
      })
      if (error) throw error
      try {
        const { data: latestMove } = await db
          .from('stock_movements')
          .select('id')
          .eq('shop_id', shopId)
          .eq('product_id', b.product_id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (latestMove?.id) {
          await attachCreatorName(db, 'stock_movements', latestMove.id, shopId, actorName)
        }
      } catch {
        // non-blocking creator tag
      }
      return sendJson(res, 200, { product: data })
    }

    // ------------------------------------------------------------------
    // Sales & POS Billing
    // ------------------------------------------------------------------
    if (pathname === '/api/sales') {
      if (method === 'GET') {
        const start = url.searchParams.get('start')
        const end = url.searchParams.get('end')
        let query = db
          .from('sales')
          .select('*')
          .eq('shop_id', shopId)
          .order('sale_date', { ascending: false })
          .limit(200)
        if (start && end) {
          const { startUtc, endUtc } = istRangeUtc(start, end)
          query = query.gte('sale_date', startUtc).lte('sale_date', endUtc)
        }
        const { data, error } = await query
        if (error) throw error
        return sendJson(res, 200, { sales: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        if (!Array.isArray(b.items) || b.items.length === 0) {
          return sendJson(res, 400, { error: 'At least one item is required for sale.' })
        }
        const actorName = resolveActorName(req, userData.user, b.created_by_name)
        const { data, error } = await db.rpc('pos_create_sale', {
          p_shop_id: shopId,
          p_customer_id: b.customer_id || null,
          p_customer_name: String(b.customer_name || '').trim(),
          p_customer_phone: String(b.customer_phone || '').trim(),
          p_items: b.items || [],
          p_discount: roundMoney(b.discount),
          p_tax_rate: roundMoney(b.tax_rate),
          p_payment_method: b.payment_method || 'cash',
          p_paid_amount: b.paid_amount !== undefined ? roundMoney(b.paid_amount) : null,
          p_notes: String(b.notes || '').trim(),
          p_idempotency_key: b.idempotency_key || null,
          p_split_payments: Array.isArray(b.split_payments) ? b.split_payments : [],
        })
        if (error) throw error
        if (data?.sale?.id && !data?.duplicate) {
          const savedName = await attachCreatorName(db, 'sales', data.sale.id, shopId, actorName)
          if (savedName) data.sale.created_by_name = savedName
          try {
            await db
              .from('payments')
              .update({ created_by_name: actorName })
              .eq('shop_id', shopId)
              .eq('reference_type', 'sale')
              .eq('reference_id', data.sale.id)
          } catch {
            // non-blocking if column migration not applied yet
          }
        }
        return sendJson(res, 201, data)
      }
    }

    const saleMatch = pathname.match(/^\/api\/sales\/([0-9a-f-]+)$/i)
    if (saleMatch) {
      const saleId = saleMatch[1]
      if (method === 'GET') {
        const [sRes, iRes, pRes] = await Promise.all([
          db.from('sales').select('*').eq('id', saleId).eq('shop_id', shopId).maybeSingle(),
          db.from('sale_items').select('*').eq('sale_id', saleId).eq('shop_id', shopId),
          db
            .from('payments')
            .select('*')
            .eq('shop_id', shopId)
            .eq('reference_type', 'sale')
            .eq('reference_id', saleId)
            .order('paid_at', { ascending: false }),
        ])
        if (sRes.error) throw sRes.error
        if (iRes.error) throw iRes.error
        if (pRes.error) throw pRes.error
        if (!sRes.data) return sendJson(res, 404, { error: 'Invoice not found' })
        return sendJson(res, 200, {
          sale: sRes.data,
          items: iRes.data || [],
          payments: pRes.data || [],
        })
      }
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const { data: existing, error: exErr } = await db
          .from('sales')
          .select('*')
          .eq('id', saleId)
          .eq('shop_id', shopId)
          .maybeSingle()
        if (exErr) throw exErr
        if (!existing) return sendJson(res, 404, { error: 'Invoice not found' })

        const patch = {}
        if (b.customer_id !== undefined) patch.customer_id = b.customer_id || null
        if (b.customer_name !== undefined) patch.customer_name = String(b.customer_name || '').trim()
        if (b.customer_phone !== undefined) patch.customer_phone = String(b.customer_phone || '').trim()
        if (b.notes !== undefined) patch.notes = String(b.notes || '').trim()
        if (b.payment_method !== undefined) patch.payment_method = b.payment_method

        const isCompleted = existing.status === 'completed'
        let nextTotal = roundMoney(existing.total_amount)
        const subtotal = roundMoney(existing.subtotal)
        const taxAmount = roundMoney(existing.tax_amount)
        const prevPaid = roundMoney(existing.paid_amount)
        let nextPaid = prevPaid

        if (isCompleted && (b.discount !== undefined || b.paid_amount !== undefined)) {
          const nextDiscount =
            b.discount !== undefined ? Math.max(roundMoney(b.discount), 0) : roundMoney(existing.discount)
          nextTotal = roundMoney(Math.max(subtotal - nextDiscount + taxAmount, 0))
          const rawPaid =
            b.paid_amount !== undefined ? Math.max(roundMoney(b.paid_amount), 0) : prevPaid
          nextPaid = roundMoney(Math.min(rawPaid, nextTotal))
          const nextBalance = roundMoney(Math.max(nextTotal - nextPaid, 0))
          patch.discount = nextDiscount
          patch.total_amount = nextTotal
          patch.paid_amount = nextPaid
          patch.balance_due = nextBalance
          patch.payment_status = nextBalance === 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid'
        }

        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No sale fields provided to update.' })
        }

        const { data: updated, error: uErr } = await db
          .from('sales')
          .update(patch)
          .eq('id', saleId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (uErr) throw uErr
        if (!updated) return sendJson(res, 404, { error: 'Invoice not found' })

        const deltaPaid = roundMoney(nextPaid - prevPaid)
        if (isCompleted && deltaPaid !== 0) {
          const actorName = resolveActorName(req, userData.user, b.created_by_name)
          await insertSingleWithCreatorFallback(
            db,
            'payments',
            {
              shop_id: shopId,
              reference_type: 'sale',
              reference_id: saleId,
              amount: Math.abs(deltaPaid),
              payment_method: updated.payment_method || 'cash',
              payment_status: updated.payment_status || 'paid',
              direction: deltaPaid > 0 ? 'in' : 'out',
              notes: `Invoice edit adjustment for ${updated.invoice_number}`,
            },
            actorName
          ).catch(() => {})
        }

        return sendJson(res, 200, { sale: updated })
      }
    }

    const saleReverseMatch = pathname.match(/^\/api\/sales\/([0-9a-f-]+)\/reverse$/i)
    if (method === 'POST' && saleReverseMatch) {
      const saleId = saleReverseMatch[1]
      const b = await readJsonBody(req)
      const targetStatus = b.target_status === 'cancelled' ? 'cancelled' : 'refunded'
      const reason = String(b.reason || '').trim()
      if (!reason) return sendJson(res, 400, { error: 'Reversal reason is required' })

      const { data: sale, error: sErr } = await db
        .from('sales')
        .select('*')
        .eq('id', saleId)
        .eq('shop_id', shopId)
        .maybeSingle()
      if (sErr) throw sErr
      if (!sale) return sendJson(res, 404, { error: 'Sale not found' })
      if (sale.status !== 'completed') return sendJson(res, 400, { error: `Sale is already ${sale.status}` })

      // Atomically claim reversal before restocking to prevent double-reversal race conditions
      const { data: updated, error: uErr } = await db
        .from('sales')
        .update({
          status: targetStatus,
          payment_status: targetStatus,
          reversal_reason: reason,
          reversed_at: new Date().toISOString(),
        })
        .eq('id', saleId)
        .eq('shop_id', shopId)
        .eq('status', 'completed')
        .select()
        .maybeSingle()
      if (uErr) throw uErr
      if (!updated) return sendJson(res, 409, { error: 'Sale was already reversed.' })

      const { data: items, error: itemsErr } = await db
        .from('sale_items')
        .select('*')
        .eq('sale_id', saleId)
        .eq('shop_id', shopId)
      if (itemsErr) throw itemsErr

      for (const item of items || []) {
        const { data: prod } = await db
          .from('products')
          .select('*')
          .eq('id', item.product_id)
          .eq('shop_id', shopId)
          .maybeSingle()
        if (prod) {
          const newQty = Number(prod.quantity || 0) + Number(item.quantity || 0)
          await db.from('products').update({ quantity: newQty }).eq('id', prod.id).eq('shop_id', shopId)
          await db.from('stock_movements').insert({
            shop_id: shopId,
            product_id: prod.id,
            movement_type: 'sale_reversal',
            quantity_change: item.quantity,
            quantity_before: prod.quantity,
            quantity_after: newQty,
            reference_type: 'sale',
            reference_id: saleId,
            reason: `Reversal (${targetStatus}) of ${sale.invoice_number}: ${reason}`,
          })
        }
        if (item.variant_id) {
          const { data: variant } = await db
            .from('product_variants')
            .select('id, quantity')
            .eq('id', item.variant_id)
            .eq('shop_id', shopId)
            .maybeSingle()
          if (variant) {
            await db
              .from('product_variants')
              .update({ quantity: Number(variant.quantity || 0) + Number(item.quantity || 0) })
              .eq('id', variant.id)
              .eq('shop_id', shopId)
          }
        }
        if (item.imei) {
          await db
            .from('product_imeis')
            .update({ status: 'available', sale_id: null, sold_at: null })
            .eq('shop_id', shopId)
            .eq('imei_1', item.imei)
            .eq('sale_id', saleId)
        }
      }

      const paidAmt = roundMoney(sale.paid_amount ?? 0)
      if (paidAmt > 0) {
        await db.from('payments').insert({
          shop_id: shopId,
          reference_type: 'sale_reversal',
          reference_id: saleId,
          amount: paidAmt,
          payment_method: sale.payment_method,
          payment_status: targetStatus,
          direction: 'out',
          notes: `Reversal of ${sale.invoice_number}: ${reason}`,
        })
      }

      return sendJson(res, 200, { sale: updated })
    }

    const saleCollectMatch = pathname.match(/^\/api\/sales\/([0-9a-f-]+)\/collect-payment$/i)
    if (method === 'POST' && saleCollectMatch) {
      const saleId = saleCollectMatch[1]
      const b = await readJsonBody(req)
      const amount = roundMoney(b.amount)
      if (amount <= 0) return sendJson(res, 400, { error: 'Payment amount must be positive' })

      const { data: sale, error: sErr } = await db
        .from('sales')
        .select('*')
        .eq('id', saleId)
        .eq('shop_id', shopId)
        .maybeSingle()
      if (sErr) throw sErr
      if (!sale) return sendJson(res, 404, { error: 'Sale not found' })

      const nextPaid = roundMoney(Math.min(Number(sale.paid_amount || 0) + amount, Number(sale.total_amount)))
      const nextBalance = roundMoney(Math.max(Number(sale.total_amount) - nextPaid, 0))
      const nextStatus = nextBalance === 0 ? 'paid' : 'partial'

      const { data: updated, error: uErr } = await db
        .from('sales')
        .update({ paid_amount: nextPaid, balance_due: nextBalance, payment_status: nextStatus })
        .eq('id', saleId)
        .eq('shop_id', shopId)
        .select()
        .maybeSingle()
      if (uErr) throw uErr
      if (!updated) return sendJson(res, 404, { error: 'Sale not found' })

      const actorName = resolveActorName(req, userData.user, b.created_by_name)
      const { error: payErr } = await insertSingleWithCreatorFallback(
        db,
        'payments',
        {
          shop_id: shopId,
          reference_type: 'sale',
          reference_id: saleId,
          amount,
          payment_method: b.payment_method || 'cash',
          payment_status: nextStatus,
          direction: 'in',
          notes: b.notes || `Balance collection for ${sale.invoice_number}`,
        },
        actorName
      )
      if (payErr) throw payErr

      return sendJson(res, 200, { sale: updated })
    }

    // ------------------------------------------------------------------
    // Purchases
    // ------------------------------------------------------------------
    if (pathname === '/api/purchases') {
      if (method === 'GET') {
        const { data, error } = await db
          .from('purchases')
          .select('*, purchase_items(*)')
          .eq('shop_id', shopId)
          .order('purchase_date', { ascending: false })
          .limit(100)
        if (error) throw error
        return sendJson(res, 200, { purchases: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        if (!Array.isArray(b.items) || b.items.length === 0) {
          return sendJson(res, 400, { error: 'At least one product line item is required for purchase.' })
        }
        const { data, error } = await db.rpc('pos_create_purchase', {
          p_shop_id: shopId,
          p_supplier_id: b.supplier_id || null,
          p_invoice_number: String(b.invoice_number || '').trim(),
          p_purchase_date: b.purchase_date || new Date().toISOString(),
          p_items: b.items || [],
          p_discount: roundMoney(b.discount),
          p_additional_charges: roundMoney(b.additional_charges),
          p_paid_amount: roundMoney(b.paid_amount),
          p_payment_status: b.payment_status || 'paid',
          p_payment_method: b.payment_method || 'bank_transfer',
          p_notes: String(b.notes || '').trim(),
          p_idempotency_key: b.idempotency_key || null,
        })
        if (error) throw error

        if (data?.purchase?.id && !data?.duplicate) {
          const actorName = resolveActorName(req, userData.user, b.created_by_name)
          const savedName = await attachCreatorName(db, 'purchases', data.purchase.id, shopId, actorName)
          if (savedName) data.purchase.created_by_name = savedName
        }

        if (data?.purchase?.id && !data?.duplicate && Array.isArray(b.items)) {
          for (const line of b.items) {
            const qty = Math.max(Math.floor(Number(line.quantity || 0)), 0)
            if (line.variant_id && qty > 0) {
              const { data: v } = await db
                .from('product_variants')
                .select('*')
                .eq('id', line.variant_id)
                .eq('shop_id', shopId)
                .maybeSingle()
              if (v) {
                await db
                  .from('product_variants')
                  .update({
                    quantity: v.quantity + qty,
                    purchase_price: roundMoney(line.unit_cost),
                  })
                  .eq('id', v.id)
              }
            }
            if (Array.isArray(line.imeis)) {
              for (const imeiVal of line.imeis) {
                const code = String(imeiVal || '').trim()
                if (!code) continue
                try {
                  await db.from('product_imeis').insert({
                    shop_id: shopId,
                    product_id: line.product_id,
                    variant_id: line.variant_id || null,
                    imei_1: code,
                    purchase_id: data.purchase.id,
                    purchase_price: roundMoney(line.unit_cost),
                    status: 'available',
                    location_id: line.location_id || null,
                  })
                } catch {
                  // ignore duplicate IMEI during purchase restock
                }
              }
            }
          }
        }
        return sendJson(res, 201, data)
      }
    }

    const purchaseMatch = pathname.match(/^\/api\/purchases\/([0-9a-f-]+)$/i)
    if (purchaseMatch) {
      const purId = purchaseMatch[1]
      if (method === 'GET') {
        const [pRes, iRes, payRes] = await Promise.all([
          db.from('purchases').select('*').eq('id', purId).eq('shop_id', shopId).maybeSingle(),
          db.from('purchase_items').select('*').eq('purchase_id', purId).eq('shop_id', shopId),
          db
            .from('payments')
            .select('*')
            .eq('shop_id', shopId)
            .eq('reference_type', 'purchase')
            .eq('reference_id', purId)
            .order('paid_at', { ascending: false }),
        ])
        if (pRes.error) throw pRes.error
        if (iRes.error) throw iRes.error
        if (payRes.error) throw payRes.error
        if (!pRes.data) return sendJson(res, 404, { error: 'Purchase order not found' })
        return sendJson(res, 200, { purchase: pRes.data, items: iRes.data || [], payments: payRes.data || [] })
      }
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const { data: existing, error: exErr } = await db
          .from('purchases')
          .select('*')
          .eq('id', purId)
          .eq('shop_id', shopId)
          .maybeSingle()
        if (exErr) throw exErr
        if (!existing) return sendJson(res, 404, { error: 'Purchase order not found' })

        const subtotal = roundMoney(existing.subtotal ?? 0)
        const discount = b.discount !== undefined ? roundMoney(b.discount) : roundMoney(existing.discount ?? 0)
        const additional =
          b.additional_charges !== undefined
            ? roundMoney(b.additional_charges)
            : roundMoney(existing.additional_charges ?? 0)
        const total = roundMoney(Math.max(subtotal - discount + additional, 0))
        const paid = b.paid_amount !== undefined ? roundMoney(Math.min(Math.max(Number(b.paid_amount), 0), total)) : roundMoney(existing.paid_amount ?? 0)
        const balance = roundMoney(Math.max(total - paid, 0))
        const payStatus =
          b.payment_status !== undefined
            ? String(b.payment_status)
            : balance === 0
              ? 'paid'
              : paid > 0
                ? 'partial'
                : 'unpaid'

        let supplierName = b.supplier_name !== undefined ? String(b.supplier_name).trim() : existing.supplier_name
        if (b.supplier_id !== undefined && b.supplier_id && b.supplier_id !== existing.supplier_id) {
          const { data: sup } = await db
            .from('suppliers')
            .select('name')
            .eq('id', b.supplier_id)
            .eq('shop_id', shopId)
            .maybeSingle()
          if (sup?.name) supplierName = sup.name
        }

        const { data: updated, error: uErr } = await db
          .from('purchases')
          .update({
            ...(b.supplier_id !== undefined ? { supplier_id: b.supplier_id || null } : {}),
            ...(supplierName !== undefined ? { supplier_name: supplierName } : {}),
            ...(b.invoice_number !== undefined ? { invoice_number: String(b.invoice_number).trim() } : {}),
            ...(b.purchase_date !== undefined ? { purchase_date: b.purchase_date } : {}),
            discount,
            additional_charges: additional,
            total_amount: total,
            paid_amount: paid,
            balance_due: balance,
            payment_status: payStatus,
            ...(b.payment_method !== undefined ? { payment_method: b.payment_method } : {}),
            ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
          })
          .eq('id', purId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (uErr) throw uErr
        if (!updated) return sendJson(res, 404, { error: 'Purchase not found' })

        const prevPaid = roundMoney(existing.paid_amount ?? 0)
        const deltaPaid = roundMoney(paid - prevPaid)
        if (deltaPaid > 0) {
          await db.from('payments').insert({
            shop_id: shopId,
            reference_type: 'purchase',
            reference_id: purId,
            amount: deltaPaid,
            payment_method: b.payment_method || existing.payment_method || 'bank_transfer',
            payment_status: payStatus,
            direction: 'out',
            notes: `Updated purchase payment ${updated.invoice_number}`,
          })
        }

        return sendJson(res, 200, { purchase: updated })
      }
      if (method === 'DELETE') {
        const { data: existingPur, error: exErr } = await db
          .from('purchases')
          .select('id')
          .eq('id', purId)
          .eq('shop_id', shopId)
          .maybeSingle()
        if (exErr) throw exErr
        if (!existingPur) return sendJson(res, 404, { error: 'Purchase order not found' })

        const { data: items, error: itemsErr } = await db
          .from('purchase_items')
          .select('*')
          .eq('purchase_id', purId)
          .eq('shop_id', shopId)
        if (itemsErr) throw itemsErr

        for (const item of items || []) {
          const { data: prod } = await db
            .from('products')
            .select('*')
            .eq('id', item.product_id)
            .eq('shop_id', shopId)
            .maybeSingle()
          if (prod) {
            const deductQty = Math.min(Number(item.quantity || 0), Math.max(Number(prod.quantity || 0), 0))
            if (deductQty > 0) {
              const nextQty = prod.quantity - deductQty
              await db.from('products').update({ quantity: nextQty }).eq('id', prod.id).eq('shop_id', shopId)
              await db.from('stock_movements').insert({
                shop_id: shopId,
                product_id: prod.id,
                movement_type: 'adjustment_out',
                quantity_change: -deductQty,
                quantity_before: prod.quantity,
                quantity_after: nextQty,
                reference_type: 'purchase_delete',
                reference_id: purId,
                reason: 'Deleted purchase order',
              })
            }
          }
          if (item.variant_id) {
            const { data: v } = await db
              .from('product_variants')
              .select('id, quantity')
              .eq('id', item.variant_id)
              .eq('shop_id', shopId)
              .maybeSingle()
            if (v) {
              const nextVQty = Math.max(Number(v.quantity || 0) - Number(item.quantity || 0), 0)
              await db.from('product_variants').update({ quantity: nextVQty }).eq('id', v.id).eq('shop_id', shopId)
            }
          }
        }

        await db
          .from('product_imeis')
          .delete()
          .eq('purchase_id', purId)
          .eq('shop_id', shopId)
          .eq('status', 'available')

        await db
          .from('payments')
          .delete()
          .eq('reference_type', 'purchase')
          .eq('reference_id', purId)
          .eq('shop_id', shopId)

        const { error } = await db.from('purchases').delete().eq('id', purId).eq('shop_id', shopId)
        if (error) throw error
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Customers CRUD
    // ------------------------------------------------------------------
    if (pathname === '/api/customers') {
      if (method === 'GET') {
        const [cRes, sRes] = await Promise.all([
          db.from('customers').select('*').eq('shop_id', shopId).order('name'),
          db
            .from('sales')
            .select('*')
            .eq('shop_id', shopId)
            .eq('status', 'completed')
            .order('sale_date', { ascending: false }),
        ])
        if (cRes.error) throw cRes.error
        return sendJson(res, 200, { customers: cRes.data || [], sales: sRes.data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const custName = String(b.name || '').trim()
        if (!custName) return sendJson(res, 400, { error: 'Customer name is required.' })
        const { data, error } = await db
          .from('customers')
          .insert({
            shop_id: shopId,
            name: custName,
            phone: String(b.phone || '').trim(),
            email: String(b.email || '').trim(),
            address: String(b.address || '').trim(),
            notes: String(b.notes || '').trim(),
          })
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 201, { customer: data })
      }
    }

    const custMatch = pathname.match(/^\/api\/customers\/([0-9a-f-]+)$/i)
    if (custMatch) {
      const custId = custMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = {
          ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
          ...(b.phone !== undefined ? { phone: String(b.phone).trim() } : {}),
          ...(b.email !== undefined ? { email: String(b.email).trim() } : {}),
          ...(b.address !== undefined ? { address: String(b.address).trim() } : {}),
          ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
        }
        if (patch.name !== undefined && !patch.name) {
          return sendJson(res, 400, { error: 'Customer name is required.' })
        }
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No customer fields provided to update.' })
        }
        const { data, error } = await db
          .from('customers')
          .update(patch)
          .eq('id', custId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) throw error
        if (!data) return sendJson(res, 404, { error: 'Customer not found' })
        return sendJson(res, 200, { customer: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('customers')
          .delete()
          .eq('id', custId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) {
          if (error.code === '23503') {
            return sendJson(res, 409, { error: 'Cannot delete customer linked to existing invoices or repairs.' })
          }
          throw error
        }
        if (!removed) return sendJson(res, 404, { error: 'Customer not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Suppliers CRUD
    // ------------------------------------------------------------------
    if (pathname === '/api/suppliers') {
      if (method === 'GET') {
        const [sRes, pRes] = await Promise.all([
          db.from('suppliers').select('*').eq('shop_id', shopId).order('name'),
          db.from('purchases').select('*').eq('shop_id', shopId).order('purchase_date', { ascending: false }),
        ])
        if (sRes.error) throw sRes.error
        return sendJson(res, 200, { suppliers: sRes.data || [], purchases: pRes.data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const supName = String(b.name || '').trim()
        if (!supName) return sendJson(res, 400, { error: 'Supplier name is required.' })
        const { data, error } = await db
          .from('suppliers')
          .insert({
            shop_id: shopId,
            name: supName,
            company_name: String(b.company_name || '').trim(),
            gstin: String(b.gstin || '').trim(),
            contact_number: String(b.contact_number || '').trim(),
            email: String(b.email || '').trim(),
            address: String(b.address || '').trim(),
            notes: String(b.notes || '').trim(),
          })
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 201, { supplier: data })
      }
    }

    const supMatch = pathname.match(/^\/api\/suppliers\/([0-9a-f-]+)$/i)
    if (supMatch) {
      const supId = supMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = {
          ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
          ...(b.company_name !== undefined ? { company_name: String(b.company_name).trim() } : {}),
          ...(b.gstin !== undefined ? { gstin: String(b.gstin).trim() } : {}),
          ...(b.contact_number !== undefined ? { contact_number: String(b.contact_number).trim() } : {}),
          ...(b.email !== undefined ? { email: String(b.email).trim() } : {}),
          ...(b.address !== undefined ? { address: String(b.address).trim() } : {}),
          ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
        }
        if (patch.name !== undefined && !patch.name) {
          return sendJson(res, 400, { error: 'Supplier name is required.' })
        }
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No supplier fields provided to update.' })
        }
        const { data, error } = await db
          .from('suppliers')
          .update(patch)
          .eq('id', supId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) throw error
        if (!data) return sendJson(res, 404, { error: 'Supplier not found' })
        if (patch.name) {
          await db
            .from('purchases')
            .update({ supplier_name: patch.name })
            .eq('supplier_id', supId)
            .eq('shop_id', shopId)
        }
        return sendJson(res, 200, { supplier: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('suppliers')
          .delete()
          .eq('id', supId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) {
          if (error.code === '23503') {
            return sendJson(res, 409, { error: 'Cannot delete supplier linked to existing products or purchases.' })
          }
          throw error
        }
        if (!removed) return sendJson(res, 404, { error: 'Supplier not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Services Catalog & Repair Job Tracking
    // ------------------------------------------------------------------
    if (pathname === '/api/services/catalog') {
      if (method === 'GET') {
        const { data, error } = await db.from('services').select('*').eq('shop_id', shopId).order('name')
        if (error) throw error
        return sendJson(res, 200, { services: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const svcName = String(b.name || '').trim()
        if (!svcName) return sendJson(res, 400, { error: 'Service name is required.' })
        const { data, error } = await db
          .from('services')
          .insert({
            shop_id: shopId,
            name: svcName,
            category: String(b.category || 'General Repair').trim(),
            service_type: String(b.service_type || 'repair').trim(),
            quality_variant: String(b.quality_variant || 'Standard').trim(),
            parts_cost: roundMoney(b.parts_cost),
            labour_cost: roundMoney(b.labour_cost),
            estimated_minutes: Math.max(Math.floor(Number(b.estimated_minutes ?? 60)), 0),
            warranty_months: Math.max(Math.floor(Number(b.warranty_months ?? 0)), 0),
            service_charge: roundMoney(b.service_charge),
            estimated_cost: roundMoney(b.estimated_cost ?? b.parts_cost),
            description: String(b.description || '').trim(),
            is_active: b.is_active !== false,
          })
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 201, { service: data })
      }
    }

    const svcCatMatch = pathname.match(/^\/api\/services\/catalog\/([0-9a-f-]+)$/i)
    if (svcCatMatch) {
      const svcId = svcCatMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = {
          ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
          ...(b.category !== undefined ? { category: String(b.category).trim() } : {}),
          ...(b.service_type !== undefined ? { service_type: String(b.service_type).trim() } : {}),
          ...(b.quality_variant !== undefined ? { quality_variant: String(b.quality_variant).trim() } : {}),
          ...(b.parts_cost !== undefined ? { parts_cost: Math.max(roundMoney(b.parts_cost), 0) } : {}),
          ...(b.labour_cost !== undefined ? { labour_cost: Math.max(roundMoney(b.labour_cost), 0) } : {}),
          ...(b.estimated_minutes !== undefined ? { estimated_minutes: Math.max(Math.floor(Number(b.estimated_minutes)), 0) } : {}),
          ...(b.warranty_months !== undefined ? { warranty_months: Math.max(Math.floor(Number(b.warranty_months)), 0) } : {}),
          ...(b.service_charge !== undefined ? { service_charge: Math.max(roundMoney(b.service_charge), 0) } : {}),
          ...(b.estimated_cost !== undefined ? { estimated_cost: Math.max(roundMoney(b.estimated_cost), 0) } : {}),
          ...(b.description !== undefined ? { description: String(b.description).trim() } : {}),
          ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
        }
        if (patch.name !== undefined && !patch.name) {
          return sendJson(res, 400, { error: 'Service name is required.' })
        }
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No service fields provided to update.' })
        }
        const { data, error } = await db
          .from('services')
          .update(patch)
          .eq('id', svcId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) throw error
        if (!data) return sendJson(res, 404, { error: 'Service item not found' })
        return sendJson(res, 200, { service: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('services')
          .delete()
          .eq('id', svcId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) {
          if (error.code === '23503') {
            return sendJson(res, 409, { error: 'Cannot delete service linked to repair jobs.' })
          }
          throw error
        }
        if (!removed) return sendJson(res, 404, { error: 'Service item not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    if (pathname === '/api/services/jobs') {
      if (method === 'GET') {
        const start = url.searchParams.get('start')
        const end = url.searchParams.get('end')
        let query = db
          .from('service_records')
          .select('*')
          .eq('shop_id', shopId)
          .order('service_date', { ascending: false })
          .limit(200)
        if (start && end) {
          const { startUtc, endUtc } = istRangeUtc(start, end)
          query = query.gte('service_date', startUtc).lte('service_date', endUtc)
        }
        const { data, error } = await query
        if (error) throw error
        return sendJson(res, 200, { jobs: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        if (!String(b.service_name || '').trim() && !String(b.mobile_model || '').trim()) {
          return sendJson(res, 400, { error: 'Service name or mobile model is required.' })
        }
        const actorName = resolveActorName(req, userData.user, b.created_by_name)
        const charge = roundMoney(b.service_charge)
        const paid = b.payment_status === 'paid' ? charge : b.payment_status === 'pending' ? 0 : roundMoney(b.paid_amount)
        const jobNumber =
          String(b.job_number || '').trim() ||
          `JOB-${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`

        const { data, error } = await insertSingleWithCreatorFallback(
          db,
          'service_records',
          {
            shop_id: shopId,
            service_id: b.service_id || null,
            customer_id: b.customer_id || null,
            job_number: jobNumber,
            customer_name: String(b.customer_name || '').trim(),
            customer_phone: String(b.customer_phone || '').trim(),
            device_brand: String(b.device_brand || '').trim(),
            mobile_model: String(b.mobile_model || '').trim(),
            imei_number: String(b.imei_number || '').trim(),
            service_name: String(b.service_name || '').trim(),
            problem_description: String(b.problem_description || '').trim(),
            device_condition: String(b.device_condition || '').trim(),
            accessories_received: String(b.accessories_received || '').trim(),
            estimated_delivery_at: b.estimated_delivery_at || null,
            parts_used: Array.isArray(b.parts_used) ? b.parts_used : [],
            technician_notes: String(b.technician_notes || '').trim(),
            service_notes: String(b.service_notes || '').trim(),
            service_charge: charge,
            estimated_cost: roundMoney(b.estimated_cost),
            paid_amount: paid,
            payment_status: b.payment_status || 'paid',
            payment_method: b.payment_method || 'cash',
            status: b.status || 'completed',
            delivery_status: b.delivery_status || (b.status === 'completed' || b.status === 'delivered' ? 'delivered' : 'pending'),
          },
          actorName
        )
        if (error) throw error

        if ((data.status === 'completed' || data.status === 'delivered') && Array.isArray(b.parts_used) && b.parts_used.some((p) => p.product_id)) {
          try {
            await db.rpc('pos_deduct_repair_parts', { p_shop_id: shopId, p_job_id: data.id })
          } catch {
            // non-blocking parts deduction
          }
        }

        if (paid > 0) {
          await insertSingleWithCreatorFallback(
            db,
            'payments',
            {
              shop_id: shopId,
              reference_type: 'service',
              reference_id: data.id,
              amount: paid,
              payment_method: b.payment_method || 'cash',
              payment_status: b.payment_status || 'paid',
              direction: 'in',
              notes: `Service ${jobNumber}: ${data.service_name} (${data.mobile_model})`,
            },
            actorName
          ).catch(() => { })
        }
        return sendJson(res, 201, { job: data })
      }
    }

    const jobMatch = pathname.match(/^\/api\/services\/jobs\/([0-9a-f-]+)$/i)
    if (jobMatch) {
      const jobId = jobMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const { data: prevJob, error: prevErr } = await db
          .from('service_records')
          .select('*')
          .eq('id', jobId)
          .eq('shop_id', shopId)
          .maybeSingle()
        if (prevErr) throw prevErr
        if (!prevJob) return sendJson(res, 404, { error: 'Repair job not found' })

        const patch = {}
        const strFields = [
          'customer_name',
          'customer_phone',
          'device_brand',
          'mobile_model',
          'imei_number',
          'service_name',
          'problem_description',
          'device_condition',
          'accessories_received',
          'technician_notes',
          'service_notes',
          'status',
          'delivery_status',
          'payment_status',
          'payment_method',
        ]
        for (const f of strFields) {
          if (b[f] !== undefined) patch[f] = String(b[f]).trim()
        }
        if (b.service_charge !== undefined) patch.service_charge = roundMoney(b.service_charge)
        if (b.estimated_cost !== undefined) patch.estimated_cost = roundMoney(b.estimated_cost)
        if (b.paid_amount !== undefined) patch.paid_amount = roundMoney(b.paid_amount)
        if (b.parts_used !== undefined) patch.parts_used = b.parts_used
        if (b.estimated_delivery_at !== undefined) patch.estimated_delivery_at = b.estimated_delivery_at || null
        if (b.delivery_status === 'delivered' || b.status === 'delivered') {
          patch.delivered_at = new Date().toISOString()
        } else if (b.delivery_status === 'pending') {
          patch.delivered_at = null
        }
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No repair job fields provided to update.' })
        }

        const { data, error } = await db
          .from('service_records')
          .update(patch)
          .eq('id', jobId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) throw error
        if (!data) return sendJson(res, 404, { error: 'Repair job not found' })

        const prevPaid = roundMoney(prevJob.paid_amount ?? 0)
        const nextPaid = roundMoney(data.paid_amount ?? 0)
        const deltaPaid = roundMoney(nextPaid - prevPaid)
        if (deltaPaid > 0) {
          const actorName = resolveActorName(req, userData.user, b.created_by_name)
          await insertSingleWithCreatorFallback(
            db,
            'payments',
            {
              shop_id: shopId,
              reference_type: 'service',
              reference_id: data.id,
              amount: deltaPaid,
              payment_method: data.payment_method || 'cash',
              payment_status: data.payment_status || 'paid',
              direction: 'in',
              notes: `Service ${data.job_number}: ${data.service_name} (${data.mobile_model})`,
            },
            actorName
          ).catch(() => { })
        }

        if ((data.status === 'completed' || data.status === 'delivered') && !data.parts_deducted) {
          try {
            await db.rpc('pos_deduct_repair_parts', { p_shop_id: shopId, p_job_id: data.id })
          } catch {
            // non-blocking parts deduction
          }
        }
        return sendJson(res, 200, { job: data })
      }
      if (method === 'DELETE') {
        const { data: existingJob, error: exErr } = await db
          .from('service_records')
          .select('id')
          .eq('id', jobId)
          .eq('shop_id', shopId)
          .maybeSingle()
        if (exErr) throw exErr
        if (!existingJob) return sendJson(res, 404, { error: 'Repair job not found' })

        await db
          .from('payments')
          .delete()
          .eq('reference_type', 'service')
          .eq('reference_id', jobId)
          .eq('shop_id', shopId)
        const { error } = await db.from('service_records').delete().eq('id', jobId).eq('shop_id', shopId)
        if (error) throw error
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Expenses CRUD
    // ------------------------------------------------------------------
    if (pathname === '/api/expenses') {
      if (method === 'GET') {
        const { data, error } = await db
          .from('expenses')
          .select('*')
          .eq('shop_id', shopId)
          .order('expense_date', { ascending: false })
          .limit(200)
        if (error) throw error
        return sendJson(res, 200, { expenses: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const title = String(b.title || '').trim()
        if (!title) return sendJson(res, 400, { error: 'Expense title is required.' })
        const amt = roundMoney(b.amount)
        if (amt <= 0) return sendJson(res, 400, { error: 'Expense amount must be positive.' })
        const actorName = resolveActorName(req, userData.user, b.created_by_name)
        const { data, error } = await insertSingleWithCreatorFallback(
          db,
          'expenses',
          {
            shop_id: shopId,
            category: String(b.category || 'General').trim(),
            title,
            amount: amt,
            payment_method: b.payment_method || 'cash',
            expense_date: b.expense_date || new Date().toISOString(),
            notes: String(b.notes || '').trim(),
          },
          actorName
        )
        if (error) throw error
        return sendJson(res, 201, { expense: data })
      }
    }

    const expenseMatch = pathname.match(/^\/api\/expenses\/([0-9a-f-]+)$/i)
    if (expenseMatch) {
      const expId = expenseMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = {
          ...(b.category !== undefined ? { category: String(b.category).trim() } : {}),
          ...(b.title !== undefined ? { title: String(b.title).trim() } : {}),
          ...(b.amount !== undefined ? { amount: roundMoney(b.amount) } : {}),
          ...(b.payment_method !== undefined ? { payment_method: b.payment_method } : {}),
          ...(b.expense_date !== undefined ? { expense_date: b.expense_date } : {}),
          ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
        }
        if (patch.title !== undefined && !patch.title) {
          return sendJson(res, 400, { error: 'Expense title is required.' })
        }
        if (patch.amount !== undefined && patch.amount <= 0) {
          return sendJson(res, 400, { error: 'Expense amount must be positive.' })
        }
        if (Object.keys(patch).length === 0) {
          return sendJson(res, 400, { error: 'No expense fields provided to update.' })
        }
        const { data, error } = await db
          .from('expenses')
          .update(patch)
          .eq('id', expId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) throw error
        if (!data) return sendJson(res, 404, { error: 'Expense not found' })
        return sendJson(res, 200, { expense: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('expenses')
          .delete()
          .eq('id', expId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) throw error
        if (!removed) return sendJson(res, 404, { error: 'Expense not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Payments
    // ------------------------------------------------------------------
    if (pathname === '/api/payments') {
      if (method === 'GET') {
        const start = url.searchParams.get('start')
        const end = url.searchParams.get('end')
        const refType = url.searchParams.get('reference_type')
        const includeDues = url.searchParams.get('includeDues') === 'true'
        let query = db
          .from('payments')
          .select('*')
          .eq('shop_id', shopId)
          .order('paid_at', { ascending: false })
          .limit(500)
        if (start || end) {
          const sDate = start || end
          const eDate = end || start
          const { startUtc, endUtc } = istRangeUtc(sDate, eDate)
          query = query.gte('paid_at', startUtc).lte('paid_at', endUtc)
        }
        if (refType && refType !== 'all') {
          query = query.eq('reference_type', refType)
        }
        const { data, error } = await query
        if (error) throw error
        if (includeDues) {
          const { data: duesData, error: duesErr } = await db
            .from('sales')
            .select('*')
            .eq('shop_id', shopId)
            .eq('status', 'completed')
            .gt('balance_due', 0)
            .order('sale_date', { ascending: false })
            .limit(300)
          if (duesErr) throw duesErr
          return sendJson(res, 200, { payments: data || [], dueSales: duesData || [] })
        }
        return sendJson(res, 200, { payments: data || [] })
      }
    }

    // ------------------------------------------------------------------
    // Sales Returns & Exchanges
    // ------------------------------------------------------------------
    if (pathname === '/api/returns') {
      if (method === 'GET') {
        const { data, error } = await db
          .from('sales_returns')
          .select('*')
          .eq('shop_id', shopId)
          .order('return_date', { ascending: false })
          .limit(100)
        if (error) throw error
        return sendJson(res, 200, { returns: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        if (!Array.isArray(b.items) || b.items.length === 0) {
          return sendJson(res, 400, { error: 'At least one returned item is required.' })
        }
        const actorName = resolveActorName(req, userData.user, b.created_by_name)
        const { data, error } = await db.rpc('pos_create_return', {
          p_shop_id: shopId,
          p_sale_id: b.sale_id || null,
          p_items: b.items || [],
          p_reason: String(b.reason || '').trim(),
          p_refund_method: b.refund_method || 'cash',
          p_restock: b.restock_items !== false,
          p_notes: String(b.notes || '').trim(),
          p_condition_status: b.condition_status === 'damaged' ? 'damaged' : 'sellable',
        })
        if (error) throw error
        if (data?.id) {
          const savedName = await attachCreatorName(db, 'sales_returns', data.id, shopId, actorName)
          if (savedName) data.created_by_name = savedName
        }
        return sendJson(res, 201, { salesReturn: data })
      }
    }

    if (pathname === '/api/exchanges') {
      if (method === 'GET') {
        const { data, error } = await db
          .from('exchanges')
          .select('*')
          .eq('shop_id', shopId)
          .order('exchange_date', { ascending: false })
          .limit(100)
        if (error) throw error
        return sendJson(res, 200, { exchanges: data || [] })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        if (
          !Array.isArray(b.returned_items) ||
          b.returned_items.length === 0 ||
          !Array.isArray(b.replacement_items) ||
          b.replacement_items.length === 0
        ) {
          return sendJson(res, 400, { error: 'Both returned and replacement items are required for exchange.' })
        }
        const actorName = resolveActorName(req, userData.user, b.created_by_name)
        const { data, error } = await db.rpc('pos_create_exchange', {
          p_shop_id: shopId,
          p_original_sale_id: b.original_sale_id || null,
          p_customer_name: String(b.customer_name || '').trim(),
          p_customer_phone: String(b.customer_phone || '').trim(),
          p_returned_items: b.returned_items || [],
          p_replacement_items: b.replacement_items || [],
          p_payment_method: b.payment_method || 'cash',
          p_restock_returned: b.restock_returned !== false,
          p_notes: String(b.notes || '').trim(),
        })
        if (error) throw error
        if (data?.id) {
          const savedName = await attachCreatorName(db, 'exchanges', data.id, shopId, actorName)
          if (savedName) data.created_by_name = savedName
        }
        return sendJson(res, 201, { exchange: data })
      }
    }

    // ------------------------------------------------------------------
    // Warranty Tracking
    // ------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/warranty') {
      const { data, error } = await db
        .from('sale_items')
        .select('*, sales(invoice_number, customer_name, customer_phone, sale_date, status)')
        .eq('shop_id', shopId)
        .gt('warranty_months', 0)
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      return sendJson(res, 200, { warrantyItems: data || [] })
    }

    // ------------------------------------------------------------------
    // Comprehensive Financial Reports (Sales, P&L, Daily Cash Summary)
    // ------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/reports/summary') {
      const start = url.searchParams.get('start')
      const end = url.searchParams.get('end')
      const { startUtc, endUtc } = istRangeUtc(start, end)

      const [salesRes, servicesRes, expensesRes, returnsRes, paymentsRes] = await Promise.all([
        db
          .from('sales')
          .select('*')
          .eq('shop_id', shopId)
          .eq('status', 'completed')
          .gte('sale_date', startUtc)
          .lte('sale_date', endUtc)
          .order('sale_date', { ascending: false }),
        db
          .from('service_records')
          .select('*')
          .eq('shop_id', shopId)
          .in('status', ['completed', 'delivered'])
          .gte('service_date', startUtc)
          .lte('service_date', endUtc),
        db
          .from('expenses')
          .select('*')
          .eq('shop_id', shopId)
          .gte('expense_date', startUtc)
          .lte('expense_date', endUtc),
        db
          .from('sales_returns')
          .select('*')
          .eq('shop_id', shopId)
          .gte('return_date', startUtc)
          .lte('return_date', endUtc),
        db
          .from('payments')
          .select('*')
          .eq('shop_id', shopId)
          .gte('paid_at', startUtc)
          .lte('paid_at', endUtc),
      ])

      if (salesRes.error) throw salesRes.error
      if (servicesRes.error) throw servicesRes.error
      if (expensesRes.error) throw expensesRes.error
      if (returnsRes.error) throw returnsRes.error
      if (paymentsRes.error) throw paymentsRes.error

      const completedSales = salesRes.data || []
      let unitsSold = 0
      if (completedSales.length > 0) {
        const { data: itemsData, error: itemsErr } = await db
          .from('sale_items')
          .select('quantity')
          .eq('shop_id', shopId)
          .in('sale_id', completedSales.map((s) => s.id))
        if (itemsErr) throw itemsErr
        unitsSold = (itemsData || []).reduce((s, r) => s + Number(r.quantity || 0), 0)
      }

      return sendJson(res, 200, {
        sales: completedSales,
        unitsSold,
        services: servicesRes.data || [],
        expenses: expensesRes.data || [],
        returns: returnsRes.data || [],
        payments: paymentsRes.data || [],
      })
    }

    // ------------------------------------------------------------------
    // Notifications
    // ------------------------------------------------------------------
    if (method === 'GET' && pathname === '/api/notifications') {
      const { data, error } = await db
        .from('notifications')
        .select('*')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(30)
      if (error) throw error
      return sendJson(res, 200, { notifications: data || [] })
    }

    if (method === 'POST' && pathname === '/api/notifications/read-all') {
      await db.from('notifications').update({ is_read: true }).eq('shop_id', shopId).eq('is_read', false)
      return sendJson(res, 200, { ok: true })
    }

    const notifReadMatch = pathname.match(/^\/api\/notifications\/([0-9a-f-]+)\/read$/i)
    if (method === 'PATCH' && notifReadMatch) {
      await db.from('notifications').update({ is_read: true }).eq('id', notifReadMatch[1]).eq('shop_id', shopId)
      return sendJson(res, 200, { ok: true })
    }

    // ------------------------------------------------------------------
    // Complete Structured Backup & Safe Restore (21 Tables)
    // ------------------------------------------------------------------
    if (pathname === '/api/backup/weekly' && (method === 'GET' || method === 'POST')) {
      const body = method === 'POST' ? await readJsonBody(req) : {}
      const shop = await getSingleShop()
      const rawDatasets = body.datasets ?? url.searchParams.get('datasets')
      const datasetList = Array.isArray(rawDatasets)
        ? rawDatasets
        : typeof rawDatasets === 'string' && rawDatasets.trim()
          ? rawDatasets.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined
      const rawCatIds = body.categoryIds ?? url.searchParams.get('categoryIds')
      const categoryIds = Array.isArray(rawCatIds)
        ? rawCatIds.filter(Boolean)
        : typeof rawCatIds === 'string' && rawCatIds.trim()
          ? rawCatIds.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined

      const payload = await buildWeeklyBackupPayload(db, shop, shopId, {
        startDate: body.start || url.searchParams.get('start'),
        endDate: body.end || url.searchParams.get('end'),
        datasets: datasetList,
        categoryIds,
        sheetLayout: body.sheetLayout || url.searchParams.get('sheetLayout') || 'single_partitioned',
      })

      const markSyncedIfRequested = async () => {
        if (body.weekendKey || body.autoSyncWeekKey) {
          await markWeekendBackupInSettings(db, shopId, {
            weekendKey: body.weekendKey,
            autoSyncWeekKey: body.autoSyncWeekKey,
          })
        }
      }

      const format = String(body.format || url.searchParams.get('format') || 'json').toLowerCase()
      if (format === 'xlsx') {
        const buf = sheetsToXlsxBuffer(payload.sheets)
        await markSyncedIfRequested()
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="galaxy-mobiles-weekly-backup-${payload.periodStart}-to-${payload.periodEnd}.xlsx"`,
        })
        return res.end(buf)
      }

      if (body.action === 'google_sheet_push') {
        const targetWebhook = String(body.webhookUrl || DEFAULT_WEEKLY_WEBHOOK_URL).trim()
        await pushWeeklyToGoogleSheet(targetWebhook, {
          shopName: shop.name,
          ...payload,
        })
        await markSyncedIfRequested()
        return sendJson(res, 200, { pushed: true, ...payload })
      }

      await markSyncedIfRequested()
      return sendJson(res, 200, payload)
    }

    if (method === 'GET' && pathname === '/api/backup/export') {
      const shop = await getSingleShop()
      const [
        cats, prods, vars, locs, locStock, transfers, imeis,
        custs, sups, svcs, svRecs, sales, sItems, purs, pItems,
        moves, exps, pays, rets, excs, closings, settingsRes,
      ] = await Promise.all([
        db.from('product_categories').select('*').eq('shop_id', shopId),
        db.from('products').select('*').eq('shop_id', shopId),
        db.from('product_variants').select('*').eq('shop_id', shopId),
        db.from('stock_locations').select('*').eq('shop_id', shopId),
        db.from('location_stock').select('*').eq('shop_id', shopId),
        db.from('stock_transfers').select('*').eq('shop_id', shopId),
        db.from('product_imeis').select('*').eq('shop_id', shopId),
        db.from('customers').select('*').eq('shop_id', shopId),
        db.from('suppliers').select('*').eq('shop_id', shopId),
        db.from('services').select('*').eq('shop_id', shopId),
        db.from('service_records').select('*').eq('shop_id', shopId),
        db.from('sales').select('*').eq('shop_id', shopId),
        db.from('sale_items').select('*').eq('shop_id', shopId),
        db.from('purchases').select('*').eq('shop_id', shopId),
        db.from('purchase_items').select('*').eq('shop_id', shopId),
        db.from('stock_movements').select('*').eq('shop_id', shopId),
        db.from('expenses').select('*').eq('shop_id', shopId),
        db.from('payments').select('*').eq('shop_id', shopId),
        db.from('sales_returns').select('*').eq('shop_id', shopId),
        db.from('exchanges').select('*').eq('shop_id', shopId),
        db.from('daily_cash_closings').select('*').eq('shop_id', shopId),
        db.from('app_settings').select('*').eq('shop_id', shopId),
      ])

      return sendJson(res, 200, {
        schema_version: 'galaxy-mobiles-v2',
        exported_at: new Date().toISOString(),
        shop_id: shop.id,
        shop_name: shop.name,
        product_categories: cats.data || [],
        stock_locations: locs.data || [],
        products: prods.data || [],
        product_variants: vars.data || [],
        location_stock: locStock.data || [],
        stock_transfers: transfers.data || [],
        product_imeis: imeis.data || [],
        customers: custs.data || [],
        suppliers: sups.data || [],
        services: svcs.data || [],
        service_records: svRecs.data || [],
        sales: sales.data || [],
        sale_items: sItems.data || [],
        purchases: purs.data || [],
        purchase_items: pItems.data || [],
        stock_movements: moves.data || [],
        expenses: exps.data || [],
        payments: pays.data || [],
        sales_returns: rets.data || [],
        exchanges: excs.data || [],
        daily_cash_closings: closings.data || [],
        app_settings: settingsRes.data || [],
      })
    }

    if (method === 'POST' && pathname === '/api/backup/restore') {
      const b = await readJsonBody(req)
      if (!b || !['galaxy-mobiles-v1', 'galaxy-mobiles-v2'].includes(b.schema_version) || !Array.isArray(b.products)) {
        return sendJson(res, 400, { error: 'Invalid backup payload (expected galaxy-mobiles-v1 or galaxy-mobiles-v2)' })
      }

      if (b.dryRun) {
        const [{ data: exProds }, { data: exCusts }, { data: exSups }] = await Promise.all([
          db.from('products').select('sku').eq('shop_id', shopId),
          db.from('customers').select('id').eq('shop_id', shopId),
          db.from('suppliers').select('id').eq('shop_id', shopId),
        ])
        const skuSet = new Set((exProds || []).map((p) => p.sku))
        const prodConflicts = (b.products || []).filter((p) => skuSet.has(p.sku)).length
        return sendJson(res, 200, {
          dryRun: true,
          summary: {
            categories: (b.product_categories || []).length,
            locations: (b.stock_locations || []).length,
            products: (b.products || []).length,
            variants: (b.product_variants || []).length,
            imeis: (b.product_imeis || []).length,
            customers: (b.customers || []).length,
            suppliers: (b.suppliers || []).length,
            services: (b.services || []).length,
            existingProductsCount: (exProds || []).length,
            existingCustomersCount: (exCusts || []).length,
            existingSuppliersCount: (exSups || []).length,
            duplicateSkuConflicts: prodConflicts,
          },
        })
      }

      let catsRestored = 0
      let locsRestored = 0
      let prodsRestored = 0
      let varsRestored = 0
      let imeisRestored = 0
      let custsRestored = 0
      let supsRestored = 0
      let svcsRestored = 0

      for (const c of b.product_categories || []) {
        await db
          .from('product_categories')
          .upsert({ id: c.id, shop_id: shopId, name: c.name, description: c.description || '' }, { onConflict: 'shop_id,name' })
        catsRestored++
      }
      for (const l of b.stock_locations || []) {
        await db
          .from('stock_locations')
          .upsert({ id: l.id, shop_id: shopId, name: l.name, code: l.code || '', description: l.description || '', is_active: l.is_active !== false }, { onConflict: 'shop_id,name' })
        locsRestored++
      }
      for (const s of b.suppliers || []) {
        await db
          .from('suppliers')
          .upsert({
            id: s.id,
            shop_id: shopId,
            name: s.name,
            company_name: s.company_name || '',
            gstin: s.gstin || '',
            contact_number: s.contact_number || '',
            email: s.email || '',
            address: s.address || '',
            notes: s.notes || '',
          })
        supsRestored++
      }
      for (const c of b.customers || []) {
        await db
          .from('customers')
          .upsert({
            id: c.id,
            shop_id: shopId,
            name: c.name,
            phone: c.phone || '',
            email: c.email || '',
            address: c.address || '',
            notes: c.notes || '',
          })
        custsRestored++
      }
      for (const p of b.products || []) {
        await db
          .from('products')
          .upsert(
            {
              id: p.id,
              shop_id: shopId,
              category_id: p.category_id || null,
              subcategory: p.subcategory || '',
              supplier_id: p.supplier_id || null,
              default_location_id: p.default_location_id || null,
              has_variants: Boolean(p.has_variants),
              product_type: p.product_type || 'smartphone',
              name: p.name,
              brand: p.brand || '',
              model: p.model || '',
              sku: p.sku,
              barcode: p.barcode || null,
              imei_number: p.imei_number || '',
              serial_number: p.serial_number || '',
              ram: p.ram || '',
              storage: p.storage || '',
              color: p.color || '',
              purchase_price: roundMoney(p.purchase_price),
              selling_price: roundMoney(p.selling_price),
              quantity: Math.max(Math.floor(Number(p.quantity || 0)), 0),
              min_stock_level: Math.max(Math.floor(Number(p.min_stock_level ?? 3)), 0),
              warranty_months: Math.max(Math.floor(Number(p.warranty_months ?? 0)), 0),
              warranty_notes: p.warranty_notes || '',
              tax_rate: roundMoney(p.tax_rate),
              description: p.description || '',
              image_url: p.image_url || '',
              is_active: p.is_active !== false,
            },
            { onConflict: 'shop_id,sku' }
          )
        prodsRestored++
      }
      for (const v of b.product_variants || []) {
        await db
          .from('product_variants')
          .upsert(
            {
              id: v.id,
              shop_id: shopId,
              product_id: v.product_id,
              variant_name: v.variant_name,
              quality_level: v.quality_level || 'standard',
              sku: v.sku,
              barcode: v.barcode || '',
              purchase_price: roundMoney(v.purchase_price),
              selling_price: roundMoney(v.selling_price),
              quantity: Math.max(Math.floor(Number(v.quantity || 0)), 0),
              min_stock_level: Math.max(Math.floor(Number(v.min_stock_level ?? 3)), 0),
              location_id: v.location_id || null,
              supplier_id: v.supplier_id || null,
              is_active: v.is_active !== false,
            },
            { onConflict: 'shop_id,sku' }
          )
        varsRestored++
      }
      for (const im of b.product_imeis || []) {
        await db
          .from('product_imeis')
          .upsert(
            {
              id: im.id,
              shop_id: shopId,
              product_id: im.product_id,
              variant_id: im.variant_id || null,
              imei_1: im.imei_1,
              imei_2: im.imei_2 || '',
              serial_number: im.serial_number || '',
              purchase_price: roundMoney(im.purchase_price),
              selling_price: roundMoney(im.selling_price),
              warranty_months: Math.max(Math.floor(Number(im.warranty_months ?? 12)), 0),
              status: im.status || 'available',
              location_id: im.location_id || null,
              notes: im.notes || '',
            },
            { onConflict: 'shop_id,imei_1' }
          )
        imeisRestored++
      }
      for (const sv of b.services || []) {
        await db.from('services').upsert({
          id: sv.id,
          shop_id: shopId,
          name: sv.name,
          category: sv.category || 'General Repair',
          service_type: sv.service_type || 'repair',
          quality_variant: sv.quality_variant || 'Standard',
          parts_cost: roundMoney(sv.parts_cost),
          labour_cost: roundMoney(sv.labour_cost),
          service_charge: roundMoney(sv.service_charge),
          estimated_cost: roundMoney(sv.estimated_cost),
          estimated_minutes: Math.max(Math.floor(Number(sv.estimated_minutes ?? 60)), 0),
          warranty_months: Math.max(Math.floor(Number(sv.warranty_months ?? 0)), 0),
          description: sv.description || '',
          is_active: sv.is_active !== false,
        })
        svcsRestored++
      }
      for (const st of b.app_settings || []) {
        await db
          .from('app_settings')
          .upsert({ shop_id: shopId, key: st.key, value: st.value || {} }, { onConflict: 'shop_id,key' })
      }

      return sendJson(res, 200, {
        categories: catsRestored,
        locations: locsRestored,
        products: prodsRestored,
        variants: varsRestored,
        imeis: imeisRestored,
        customers: custsRestored,
        suppliers: supsRestored,
        services: svcsRestored,
      })
    }

    // ------------------------------------------------------------------
    // Home Page Orders / To-Do Management (with 7-day history cleanup)
    // ------------------------------------------------------------------
    if (pathname === '/api/orders') {
      const missingOrdersTable = (err) =>
        err && (err.code === '42P01' || err.code === 'PGRST205' || String(err.message || '').includes('shop_orders'))

      if (method === 'GET') {
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        const [selectRes] = await Promise.allSettled([
          db
            .from('shop_orders')
            .select('*')
            .eq('shop_id', shopId)
            .order('created_at', { ascending: false })
            .limit(200),
          db
            .from('shop_orders')
            .delete()
            .eq('shop_id', shopId)
            .eq('status', 'ordered')
            .lt('ordered_at', sevenDaysAgo),
        ])
        if (selectRes.status === 'rejected') throw selectRes.reason
        const { data, error } = selectRes.value
        if (error) {
          if (missingOrdersTable(error)) {
            return sendJson(res, 200, { orders: [], history: [], migrationRequired: true })
          }
          throw error
        }
        const rows = data || []
        const pending = rows.filter((r) => r.status === 'pending')
        const history = rows
          .filter((r) => r.status === 'ordered' && (!r.ordered_at || r.ordered_at >= sevenDaysAgo))
          .sort((a, b) => new Date(b.ordered_at || b.updated_at).getTime() - new Date(a.ordered_at || a.updated_at).getTime())
        return sendJson(res, 200, { orders: pending, history, migrationRequired: false })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const actorName = resolveActorName(req, userData.user, b.created_by_name)
        const itemName = String(b.item_name || '').trim()
        if (!itemName) return sendJson(res, 400, { error: 'Product / item name is required.' })
        const qty = Math.max(Math.floor(Number(b.quantity || 1)), 1)
        const { data, error } = await insertSingleWithCreatorFallback(
          db,
          'shop_orders',
          {
            shop_id: shopId,
            item_name: itemName,
            customer_name: String(b.customer_name || '').trim(),
            customer_phone: String(b.customer_phone || '').trim(),
            quantity: qty,
            notes: String(b.notes || '').trim(),
            status: 'pending',
          },
          actorName
        )
        if (error) {
          if (missingOrdersTable(error)) {
            return sendJson(res, 503, { error: 'Run migration 0007_audit_fixes_and_orders.sql in Supabase SQL Editor to enable Orders.' })
          }
          throw error
        }
        return sendJson(res, 201, { order: data })
      }
    }

    const orderMatch = pathname.match(/^\/api\/orders\/([0-9a-f-]+)$/i)
    if (orderMatch) {
      const orderId = orderMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = { updated_at: new Date().toISOString() }
        if (b.item_name !== undefined) {
          const itemName = String(b.item_name || '').trim()
          if (!itemName) return sendJson(res, 400, { error: 'Product / item name is required.' })
          patch.item_name = itemName
        }
        if (b.customer_name !== undefined) patch.customer_name = String(b.customer_name || '').trim()
        if (b.customer_phone !== undefined) patch.customer_phone = String(b.customer_phone || '').trim()
        if (b.quantity !== undefined) patch.quantity = Math.max(Math.floor(Number(b.quantity || 1)), 1)
        if (b.notes !== undefined) patch.notes = String(b.notes || '').trim()
        if (b.status !== undefined) {
          if (b.status === 'ordered') {
            patch.status = 'ordered'
            patch.ordered_at = new Date().toISOString()
          } else {
            patch.status = 'pending'
            patch.ordered_at = null
          }
        }
        const { data, error } = await db
          .from('shop_orders')
          .update(patch)
          .eq('id', orderId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) throw error
        if (!data) return sendJson(res, 404, { error: 'Order not found' })
        return sendJson(res, 200, { order: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('shop_orders')
          .delete()
          .eq('id', orderId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) throw error
        if (!removed) return sendJson(res, 404, { error: 'Order not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Dynamic Catalog Options (Brands, Models, Accessory Types)
    // ------------------------------------------------------------------
    if (pathname === '/api/catalog-options') {
      const missingOptionsTable = (err) =>
        err && (err.code === '42P01' || err.code === 'PGRST205' || String(err.message || '').includes('catalog_options'))

      if (method === 'GET') {
        const optionType = url.searchParams.get('type')
        let query = db
          .from('catalog_options')
          .select('*')
          .eq('shop_id', shopId)
          .order('name')
        if (optionType && optionType !== 'all') {
          query = query.eq('option_type', optionType)
        }
        const { data, error } = await query
        if (error) {
          if (missingOptionsTable(error)) {
            let prodRows = []
            const subRes = await db
              .from('products')
              .select('brand, model, subcategory')
              .eq('shop_id', shopId)
            if (subRes.error) {
              const basicRes = await db.from('products').select('brand, model').eq('shop_id', shopId)
              prodRows = basicRes.data || []
            } else {
              prodRows = subRes.data || []
            }
            const fallback = []
            const seen = new Set()
            for (const p of prodRows) {
              const addOpt = (t, n, pb = '') => {
                const name = String(n || '').trim()
                if (!name || seen.has(`${t}:${name.toLowerCase()}`)) return
                seen.add(`${t}:${name.toLowerCase()}`)
                fallback.push({ id: `${t}-${name}`, option_type: t, name, parent_brand: pb, is_active: true })
              }
              addOpt('brand', p.brand)
              addOpt('model', p.model, p.brand || '')
              if (p.subcategory) addOpt('accessory_type', p.subcategory)
            }
            return sendJson(res, 200, { options: fallback, migrationRequired: true })
          }
          throw error
        }
        return sendJson(res, 200, { options: data || [], migrationRequired: false })
      }
      if (method === 'POST') {
        const b = await readJsonBody(req)
        const optionType = ['brand', 'model', 'accessory_type'].includes(b.option_type) ? b.option_type : 'model'
        const name = String(b.name || '').trim()
        if (!name) return sendJson(res, 400, { error: 'Option name is required.' })
        const { data, error } = await db
          .from('catalog_options')
          .insert({
            shop_id: shopId,
            option_type: optionType,
            name,
            parent_brand: String(b.parent_brand || '').trim(),
            is_active: b.is_active !== false,
          })
          .select()
          .single()
        if (error) {
          if (missingOptionsTable(error)) {
            return sendJson(res, 503, { error: 'Run migration 0007_audit_fixes_and_orders.sql in Supabase SQL Editor to manage Brands & Models.' })
          }
          if (error.code === '23505') return sendJson(res, 409, { error: `"${name}" already exists.` })
          throw error
        }
        return sendJson(res, 201, { option: data })
      }
    }

    const optMatch = pathname.match(/^\/api\/catalog-options\/([0-9a-f-]+)$/i)
    if (optMatch) {
      const optId = optMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const patch = { updated_at: new Date().toISOString() }
        if (b.name !== undefined) {
          const n = String(b.name || '').trim()
          if (!n) return sendJson(res, 400, { error: 'Name is required.' })
          patch.name = n
        }
        if (b.parent_brand !== undefined) patch.parent_brand = String(b.parent_brand || '').trim()
        if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active)
        if (Object.keys(patch).length <= 1) {
          return sendJson(res, 400, { error: 'No option fields provided to update.' })
        }
        const { data, error } = await db
          .from('catalog_options')
          .update(patch)
          .eq('id', optId)
          .eq('shop_id', shopId)
          .select()
          .maybeSingle()
        if (error) {
          if (error.code === '23505') return sendJson(res, 409, { error: `"${patch.name}" already exists.` })
          throw error
        }
        if (!data) return sendJson(res, 404, { error: 'Option not found' })
        return sendJson(res, 200, { option: data })
      }
      if (method === 'DELETE') {
        const { data: removed, error } = await db
          .from('catalog_options')
          .delete()
          .eq('id', optId)
          .eq('shop_id', shopId)
          .select('id')
          .maybeSingle()
        if (error) throw error
        if (!removed) return sendJson(res, 404, { error: 'Option not found' })
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Clear Shop Data / Database Reset (Preserves Shop Profile, Settings & Auth)
    // ------------------------------------------------------------------
    if (method === 'POST' && pathname === '/api/shop/clear-data') {
      const b = await readJsonBody(req)
      const scope = b.scope === 'all' ? 'all' : 'transactions'
      const deletedTables = []

      const safeDeleteByShop = async (table, optional = false) => {
        const { error } = await db.from(table).delete().eq('shop_id', shopId)
        if (error) {
          const isMissing = error.code === '42P01' || error.code === 'PGRST205' || String(error.message || '').includes(table)
          if (optional && isMissing) return
          throw error
        }
        deletedTables.push(table)
      }

      // 1. Detach or delete IMEIs referencing sales/purchases first
      if (scope === 'transactions') {
        await db
          .from('product_imeis')
          .update({ sale_id: null, purchase_id: null, sold_at: null, status: 'available' })
          .eq('shop_id', shopId)
      }

      // 2. Delete transactional records in FK dependency order
      await safeDeleteByShop('payments')
      await safeDeleteByShop('sales_returns')
      await safeDeleteByShop('exchanges')
      await safeDeleteByShop('sale_items')
      await safeDeleteByShop('sales')
      await safeDeleteByShop('purchase_items')
      await safeDeleteByShop('purchases')
      await safeDeleteByShop('service_records')
      await safeDeleteByShop('stock_transfers')
      await safeDeleteByShop('stock_movements')
      await safeDeleteByShop('expenses')
      await safeDeleteByShop('daily_cash_closings')
      await safeDeleteByShop('notifications')
      await safeDeleteByShop('shop_orders', true)

      // 3. For full shop reset, clear master catalog & directory tables
      if (scope === 'all') {
        await safeDeleteByShop('product_imeis')
        await safeDeleteByShop('location_stock')
        await safeDeleteByShop('product_variants')
        await safeDeleteByShop('products')
        await safeDeleteByShop('stock_locations')
        await safeDeleteByShop('product_categories')
        await safeDeleteByShop('customers')
        await safeDeleteByShop('suppliers')
        await safeDeleteByShop('services')
        await safeDeleteByShop('catalog_options', true)
      }

      return sendJson(res, 200, { cleared: true, scope, deletedTables })
    }

    return sendJson(res, 404, { error: `API endpoint not found: ${method} ${pathname}` })
  } catch (err) {
    console.error(`[Galaxy POS API Error] ${method} ${pathname}:`, err?.code || '', extractErrorMessage(err, 'Internal server error'))
    let status = err?.statusCode || 500
    if (status === 500 && err && typeof err === 'object') {
      if (err.code === '23505') status = 409
      else if (err.code === 'PGRST116') status = 404
      else if (err.code === '23503' || err.code === '22P02' || err.code === '23514' || err.code === 'P0001') status = 400
    }
    return sendJson(res, status, {
      error: extractErrorMessage(err, 'Internal server error'),
    })
  }
}
