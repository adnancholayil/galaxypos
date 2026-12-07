import { getServerConfig } from './env.mjs'
import { getSingleShop, getSingleShopId, getSupabaseAdmin } from './supabaseAdmin.mjs'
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

    if (cfg.ownerEmail && (userData.user.email || '').toLowerCase() !== cfg.ownerEmail) {
      return sendJson(res, 403, { error: 'Access restricted to the Galaxy Mobiles owner account.' })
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
        const { data: settings } = await db
          .from('app_settings')
          .select('*')
          .eq('shop_id', shop.id)
        return sendJson(res, 200, { shop, settings: settings || [] })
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
        const { data: updated, error } = await db
          .from('shops')
          .update(allowedShop)
          .eq('id', shopId)
          .select()
          .single()
        if (error) throw error

        if (settingsUpdates && typeof settingsUpdates === 'object') {
          for (const [key, val] of Object.entries(settingsUpdates)) {
            await db
              .from('app_settings')
              .upsert({ shop_id: shopId, key, value: val }, { onConflict: 'shop_id,key' })
          }
        }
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
        const { data, error } = await query
        if (error) throw error
        let rows = data || []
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
            purchase_price: roundMoney(b.purchase_price),
            selling_price: roundMoney(b.selling_price),
            quantity: qty,
            min_stock_level: Math.max(Math.floor(Number(b.min_stock_level ?? 3)), 0),
            warranty_months: Math.max(Math.floor(Number(b.warranty_months ?? 0)), 0),
            warranty_notes: String(b.warranty_notes || '').trim(),
            tax_rate: roundMoney(b.tax_rate),
            description: String(b.description || '').trim(),
            image_url: String(b.image_url || '').trim(),
          })
          .select()
          .single()
        if (error) throw error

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
        if (b.category_id !== undefined) patch.category_id = b.category_id || null
        if (b.supplier_id !== undefined) patch.supplier_id = b.supplier_id || null
        if (b.default_location_id !== undefined) patch.default_location_id = b.default_location_id || null
        if (b.has_variants !== undefined) patch.has_variants = Boolean(b.has_variants)
        if (b.barcode !== undefined) patch.barcode = String(b.barcode || '').trim() || null
        if (b.purchase_price !== undefined) patch.purchase_price = roundMoney(b.purchase_price)
        if (b.selling_price !== undefined) patch.selling_price = roundMoney(b.selling_price)
        if (b.min_stock_level !== undefined) patch.min_stock_level = Math.max(Math.floor(Number(b.min_stock_level)), 0)
        if (b.warranty_months !== undefined) patch.warranty_months = Math.max(Math.floor(Number(b.warranty_months)), 0)
        if (b.tax_rate !== undefined) patch.tax_rate = roundMoney(b.tax_rate)
        if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active)

        const { data, error } = await db
          .from('products')
          .update(patch)
          .eq('id', prodId)
          .eq('shop_id', shopId)
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 200, { product: data })
      }
      if (method === 'DELETE') {
        const { error } = await db.from('products').delete().eq('id', prodId).eq('shop_id', shopId)
        if (error) {
          // Preserve financial history if linked to sales/purchases by archiving
          const { error: archErr } = await db
            .from('products')
            .update({ is_active: false })
            .eq('id', prodId)
            .eq('shop_id', shopId)
          if (archErr) throw archErr
          return sendJson(res, 200, { archived: true })
        }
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
      const { data, error } = await db.rpc('pos_adjust_stock', {
        p_shop_id: shopId,
        p_product_id: b.product_id,
        p_adjustment_type: b.adjustment_type,
        p_quantity: Math.floor(Number(b.quantity || 0)),
        p_reason: String(b.reason || '').trim(),
      })
      if (error) throw error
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
        if (!sRes.data) return sendJson(res, 404, { error: 'Invoice not found' })
        return sendJson(res, 200, {
          sale: sRes.data,
          items: iRes.data || [],
          payments: pRes.data || [],
        })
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
      if (sErr || !sale) return sendJson(res, 404, { error: 'Sale not found' })
      if (sale.status !== 'completed') return sendJson(res, 400, { error: `Sale is already ${sale.status}` })

      const { data: items } = await db.from('sale_items').select('*').eq('sale_id', saleId)
      for (const item of items || []) {
        const { data: prod } = await db.from('products').select('*').eq('id', item.product_id).single()
        if (prod) {
          const newQty = prod.quantity + item.quantity
          await db.from('products').update({ quantity: newQty }).eq('id', prod.id)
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
      }

      const { data: updated, error: uErr } = await db
        .from('sales')
        .update({
          status: targetStatus,
          payment_status: targetStatus,
          reversal_reason: reason,
          reversed_at: new Date().toISOString(),
        })
        .eq('id', saleId)
        .select()
        .single()
      if (uErr) throw uErr

      if (Number(sale.paid_amount || sale.total_amount) > 0) {
        await db.from('payments').insert({
          shop_id: shopId,
          reference_type: 'sale_reversal',
          reference_id: saleId,
          amount: Number(sale.paid_amount || sale.total_amount),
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
        .single()
      if (sErr || !sale) return sendJson(res, 404, { error: 'Sale not found' })

      const nextPaid = roundMoney(Math.min(Number(sale.paid_amount || 0) + amount, Number(sale.total_amount)))
      const nextBalance = roundMoney(Math.max(Number(sale.total_amount) - nextPaid, 0))
      const nextStatus = nextBalance === 0 ? 'paid' : 'partial'

      const { data: updated, error: uErr } = await db
        .from('sales')
        .update({ paid_amount: nextPaid, balance_due: nextBalance, payment_status: nextStatus })
        .eq('id', saleId)
        .select()
        .single()
      if (uErr) throw uErr

      await db.from('payments').insert({
        shop_id: shopId,
        reference_type: 'sale',
        reference_id: saleId,
        amount,
        payment_method: b.payment_method || 'cash',
        payment_status: nextStatus,
        direction: 'in',
        notes: b.notes || `Balance collection for ${sale.invoice_number}`,
      })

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
    if (purchaseMatch && method === 'DELETE') {
      const purId = purchaseMatch[1]
      const { data: items } = await db.from('purchase_items').select('*').eq('purchase_id', purId)
      for (const item of items || []) {
        const { data: prod } = await db.from('products').select('*').eq('id', item.product_id).single()
        if (prod && prod.quantity >= item.quantity) {
          const nextQty = prod.quantity - item.quantity
          await db.from('products').update({ quantity: nextQty }).eq('id', prod.id)
          await db.from('stock_movements').insert({
            shop_id: shopId,
            product_id: prod.id,
            movement_type: 'adjustment_out',
            quantity_change: -item.quantity,
            quantity_before: prod.quantity,
            quantity_after: nextQty,
            reference_type: 'purchase_delete',
            reference_id: purId,
            reason: 'Deleted purchase order',
          })
        }
      }
      const { error } = await db.from('purchases').delete().eq('id', purId).eq('shop_id', shopId)
      if (error) throw error
      return sendJson(res, 200, { deleted: true })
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
        const { data, error } = await db
          .from('customers')
          .insert({
            shop_id: shopId,
            name: String(b.name || '').trim(),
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
        const { data, error } = await db
          .from('customers')
          .update({
            ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
            ...(b.phone !== undefined ? { phone: String(b.phone).trim() } : {}),
            ...(b.email !== undefined ? { email: String(b.email).trim() } : {}),
            ...(b.address !== undefined ? { address: String(b.address).trim() } : {}),
            ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
          })
          .eq('id', custId)
          .eq('shop_id', shopId)
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 200, { customer: data })
      }
      if (method === 'DELETE') {
        const { error } = await db.from('customers').delete().eq('id', custId).eq('shop_id', shopId)
        if (error) throw error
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
        const { data, error } = await db
          .from('suppliers')
          .insert({
            shop_id: shopId,
            name: String(b.name || '').trim(),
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
        const { data, error } = await db
          .from('suppliers')
          .update({
            ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
            ...(b.company_name !== undefined ? { company_name: String(b.company_name).trim() } : {}),
            ...(b.gstin !== undefined ? { gstin: String(b.gstin).trim() } : {}),
            ...(b.contact_number !== undefined ? { contact_number: String(b.contact_number).trim() } : {}),
            ...(b.email !== undefined ? { email: String(b.email).trim() } : {}),
            ...(b.address !== undefined ? { address: String(b.address).trim() } : {}),
            ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
          })
          .eq('id', supId)
          .eq('shop_id', shopId)
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 200, { supplier: data })
      }
      if (method === 'DELETE') {
        const { error } = await db.from('suppliers').delete().eq('id', supId).eq('shop_id', shopId)
        if (error) throw error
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
        const { data, error } = await db
          .from('services')
          .insert({
            shop_id: shopId,
            name: String(b.name || '').trim(),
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
        const { data, error } = await db
          .from('services')
          .update({
            ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
            ...(b.category !== undefined ? { category: String(b.category).trim() } : {}),
            ...(b.service_type !== undefined ? { service_type: String(b.service_type).trim() } : {}),
            ...(b.quality_variant !== undefined ? { quality_variant: String(b.quality_variant).trim() } : {}),
            ...(b.parts_cost !== undefined ? { parts_cost: roundMoney(b.parts_cost) } : {}),
            ...(b.labour_cost !== undefined ? { labour_cost: roundMoney(b.labour_cost) } : {}),
            ...(b.estimated_minutes !== undefined ? { estimated_minutes: Math.max(Math.floor(Number(b.estimated_minutes)), 0) } : {}),
            ...(b.warranty_months !== undefined ? { warranty_months: Math.max(Math.floor(Number(b.warranty_months)), 0) } : {}),
            ...(b.service_charge !== undefined ? { service_charge: roundMoney(b.service_charge) } : {}),
            ...(b.estimated_cost !== undefined ? { estimated_cost: roundMoney(b.estimated_cost) } : {}),
            ...(b.description !== undefined ? { description: String(b.description).trim() } : {}),
            ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
          })
          .eq('id', svcId)
          .eq('shop_id', shopId)
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 200, { service: data })
      }
      if (method === 'DELETE') {
        const { error } = await db.from('services').delete().eq('id', svcId).eq('shop_id', shopId)
        if (error) throw error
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
        const charge = roundMoney(b.service_charge)
        const paid = b.payment_status === 'paid' ? charge : b.payment_status === 'pending' ? 0 : roundMoney(b.paid_amount)
        const jobNumber =
          String(b.job_number || '').trim() ||
          `JOB-${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`

        const { data, error } = await db
          .from('service_records')
          .insert({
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
          })
          .select()
          .single()
        if (error) throw error

        if ((data.status === 'completed' || data.status === 'delivered') && Array.isArray(b.parts_used) && b.parts_used.some((p) => p.product_id)) {
          try {
            await db.rpc('pos_deduct_repair_parts', { p_shop_id: shopId, p_job_id: data.id })
          } catch {
            // non-blocking parts deduction
          }
        }

        if (paid > 0) {
          await db.from('payments').insert({
            shop_id: shopId,
            reference_type: 'service',
            reference_id: data.id,
            amount: paid,
            payment_method: b.payment_method || 'cash',
            payment_status: b.payment_status || 'paid',
            direction: 'in',
            notes: `Service ${jobNumber}: ${data.service_name} (${data.mobile_model})`,
          })
        }
        return sendJson(res, 201, { job: data })
      }
    }

    const jobMatch = pathname.match(/^\/api\/services\/jobs\/([0-9a-f-]+)$/i)
    if (jobMatch) {
      const jobId = jobMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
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
        if (b.delivery_status === 'delivered' || b.status === 'delivered') patch.delivered_at = new Date().toISOString()

        const { data, error } = await db
          .from('service_records')
          .update(patch)
          .eq('id', jobId)
          .eq('shop_id', shopId)
          .select()
          .single()
        if (error) throw error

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
        const amt = roundMoney(b.amount)
        const { data, error } = await db
          .from('expenses')
          .insert({
            shop_id: shopId,
            category: String(b.category || 'General').trim(),
            title: String(b.title || '').trim(),
            amount: amt,
            payment_method: b.payment_method || 'cash',
            expense_date: b.expense_date || new Date().toISOString(),
            notes: String(b.notes || '').trim(),
          })
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 201, { expense: data })
      }
    }

    const expenseMatch = pathname.match(/^\/api\/expenses\/([0-9a-f-]+)$/i)
    if (expenseMatch) {
      const expId = expenseMatch[1]
      if (method === 'PATCH') {
        const b = await readJsonBody(req)
        const { data, error } = await db
          .from('expenses')
          .update({
            ...(b.category !== undefined ? { category: String(b.category).trim() } : {}),
            ...(b.title !== undefined ? { title: String(b.title).trim() } : {}),
            ...(b.amount !== undefined ? { amount: roundMoney(b.amount) } : {}),
            ...(b.payment_method !== undefined ? { payment_method: b.payment_method } : {}),
            ...(b.expense_date !== undefined ? { expense_date: b.expense_date } : {}),
            ...(b.notes !== undefined ? { notes: String(b.notes).trim() } : {}),
          })
          .eq('id', expId)
          .eq('shop_id', shopId)
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 200, { expense: data })
      }
      if (method === 'DELETE') {
        const { error } = await db.from('expenses').delete().eq('id', expId).eq('shop_id', shopId)
        if (error) throw error
        return sendJson(res, 200, { deleted: true })
      }
    }

    // ------------------------------------------------------------------
    // Payments
    // ------------------------------------------------------------------
    if (pathname === '/api/payments') {
      if (method === 'GET') {
        const { data, error } = await db
          .from('payments')
          .select('*')
          .eq('shop_id', shopId)
          .order('paid_at', { ascending: false })
          .limit(200)
        if (error) throw error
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
          .eq('status', 'completed')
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

      const completedSales = salesRes.data || []
      let unitsSold = 0
      if (completedSales.length > 0) {
        const { data: itemsData } = await db
          .from('sale_items')
          .select('quantity')
          .in('sale_id', completedSales.map((s) => s.id))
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

    return sendJson(res, 404, { error: `API endpoint not found: ${method} ${pathname}` })
  } catch (err) {
    console.error(`[Galaxy POS API Error] ${method} ${pathname}:`, err?.code || '', extractErrorMessage(err, 'Internal server error'))
    let status = err?.statusCode || 500
    if (status === 500 && err && typeof err === 'object') {
      if (err.code === '23505') status = 409
      else if (err.code === '23503' || err.code === '22P02' || err.code === '23514') status = 400
    }
    return sendJson(res, status, {
      error: extractErrorMessage(err, 'Internal server error'),
    })
  }
}
