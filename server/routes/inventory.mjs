import { parseCsvText, parseXlsxBuffer, rowsToCsvText, rowsToXlsxBuffer } from '../lib/xlsx.mjs'

function roundMoney(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

function istRangeUtc(startDate, endDate) {
  if (!startDate || !endDate) return null
  return {
    startUtc: new Date(`${startDate}T00:00:00+05:30`).toISOString(),
    endUtc: new Date(`${endDate}T23:59:59.999+05:30`).toISOString(),
  }
}

async function syncParentProductVariantStock(db, shopId, productId) {
  const { data: variants } = await db
    .from('product_variants')
    .select('quantity')
    .eq('shop_id', shopId)
    .eq('product_id', productId)
    .eq('is_active', true)
  if (!variants || variants.length === 0) {
    await db.from('products').update({ has_variants: false }).eq('id', productId).eq('shop_id', shopId)
    return
  }
  const combined = variants.reduce((s, v) => s + Number(v.quantity || 0), 0)
  await db
    .from('products')
    .update({ has_variants: true, quantity: combined })
    .eq('id', productId)
    .eq('shop_id', shopId)
}

export async function handleInventoryRoutes({ db, shopId, pathname, method, url, readJsonBody, res }) {
  // ------------------------------------------------------------------
  // Product Variants CRUD
  // ------------------------------------------------------------------
  const prodVarMatch = pathname.match(/^\/api\/products\/([0-9a-f-]+)\/variants$/i)
  if (prodVarMatch) {
    const productId = prodVarMatch[1]
    if (method === 'GET') {
      const { data, error } = await db
        .from('product_variants')
        .select('*')
        .eq('shop_id', shopId)
        .eq('product_id', productId)
        .eq('is_active', true)
        .order('quality_level')
      if (error) throw error
      return sendJson(res, 200, { variants: data || [] })
    }
    if (method === 'POST') {
      const b = await readJsonBody()
      const variantName = String(b.variant_name || '').trim()
      if (!variantName) return sendJson(res, 400, { error: 'Variant name is required.' })
      const qty = Math.max(Math.floor(Number(b.quantity || 0)), 0)
      const sku =
        String(b.sku || '').trim() ||
        `VAR-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`
      const { data, error } = await db
        .from('product_variants')
        .insert({
          shop_id: shopId,
          product_id: productId,
          variant_name: variantName,
          quality_level: ['basic', 'standard', 'premium'].includes(b.quality_level)
            ? b.quality_level
            : 'standard',
          sku,
          barcode: String(b.barcode || '').trim(),
          purchase_price: roundMoney(b.purchase_price),
          selling_price: roundMoney(b.selling_price),
          quantity: qty,
          min_stock_level: Math.max(Math.floor(Number(b.min_stock_level ?? 3)), 0),
          location_id: b.location_id || null,
          supplier_id: b.supplier_id || null,
          is_active: true,
        })
        .select()
        .single()
      if (error) throw error

      if (b.location_id && qty > 0) {
        await db.from('location_stock').upsert({
          shop_id: shopId,
          location_id: b.location_id,
          product_id: productId,
          variant_id: data.id,
          quantity: qty,
        })
      }
      await syncParentProductVariantStock(db, shopId, productId)
      return sendJson(res, 201, { variant: data })
    }
  }

  const varMatch = pathname.match(/^\/api\/variants\/([0-9a-f-]+)$/i)
  if (varMatch) {
    const varId = varMatch[1]
    if (method === 'PATCH') {
      const b = await readJsonBody()
      const patch = {}
      if (b.variant_name !== undefined) {
        const vName = String(b.variant_name).trim()
        if (!vName) return sendJson(res, 400, { error: 'Variant name is required.' })
        patch.variant_name = vName
      }
      if (b.quality_level !== undefined) {
        patch.quality_level = ['basic', 'standard', 'premium'].includes(b.quality_level)
          ? b.quality_level
          : 'standard'
      }
      if (b.sku !== undefined) {
        const vSku = String(b.sku).trim()
        if (!vSku) return sendJson(res, 400, { error: 'Variant SKU is required.' })
        patch.sku = vSku
      }
      if (b.barcode !== undefined) patch.barcode = String(b.barcode).trim()
      if (b.purchase_price !== undefined) patch.purchase_price = Math.max(roundMoney(b.purchase_price), 0)
      if (b.selling_price !== undefined) patch.selling_price = Math.max(roundMoney(b.selling_price), 0)
      if (b.quantity !== undefined) patch.quantity = Math.max(Math.floor(Number(b.quantity)), 0)
      if (b.min_stock_level !== undefined) patch.min_stock_level = Math.max(Math.floor(Number(b.min_stock_level)), 0)
      if (b.location_id !== undefined) patch.location_id = b.location_id || null
      if (b.supplier_id !== undefined) patch.supplier_id = b.supplier_id || null
      if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active)
      if (Object.keys(patch).length === 0) {
        return sendJson(res, 400, { error: 'No variant fields provided to update.' })
      }

      const { data, error } = await db
        .from('product_variants')
        .update(patch)
        .eq('id', varId)
        .eq('shop_id', shopId)
        .select()
        .maybeSingle()
      if (error) {
        if (error.code === '23505') return sendJson(res, 409, { error: 'Variant SKU or barcode already exists.' })
        throw error
      }
      if (!data) return sendJson(res, 404, { error: 'Variant not found' })
      await syncParentProductVariantStock(db, shopId, data.product_id)
      return sendJson(res, 200, { variant: data })
    }
    if (method === 'DELETE') {
      const { data: existing, error: exErr } = await db
        .from('product_variants')
        .select('id, product_id')
        .eq('id', varId)
        .eq('shop_id', shopId)
        .maybeSingle()
      if (exErr) throw exErr
      if (!existing) return sendJson(res, 404, { error: 'Variant not found' })
      const { error } = await db
        .from('product_variants')
        .update({ is_active: false })
        .eq('id', varId)
        .eq('shop_id', shopId)
      if (error) throw error
      if (existing.product_id) {
        await syncParentProductVariantStock(db, shopId, existing.product_id)
      }
      return sendJson(res, 200, { archived: true })
    }
  }

  // ------------------------------------------------------------------
  // IMEI & Serial Number Tracking Registry
  // ------------------------------------------------------------------
  if (pathname === '/api/imeis') {
    if (method === 'GET') {
      const productId = url.searchParams.get('product_id')
      const status = url.searchParams.get('status')
      let query = db
        .from('product_imeis')
        .select('*, products(name, brand, model, sku), customers(name, phone), stock_locations(name)')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(300)
      if (productId) query = query.eq('product_id', productId)
      if (status && status !== 'all') query = query.eq('status', status)
      const { data, error } = await query
      if (error) throw error
      return sendJson(res, 200, { imeis: data || [] })
    }
    if (method === 'POST') {
      const b = await readJsonBody()
      const imei1 = String(b.imei_1 || '').trim()
      if (!b.product_id) return sendJson(res, 400, { error: 'Product is required for IMEI entry' })
      if (!imei1) return sendJson(res, 400, { error: 'Primary IMEI 1 is required' })

      const { data: dup } = await db
        .from('product_imeis')
        .select('id, imei_1')
        .eq('shop_id', shopId)
        .eq('imei_1', imei1)
        .maybeSingle()
      if (dup) {
        return sendJson(res, 409, { error: `Duplicate IMEI detected: ${imei1} is already registered.` })
      }

      const { data, error } = await db
        .from('product_imeis')
        .insert({
          shop_id: shopId,
          product_id: b.product_id,
          variant_id: b.variant_id || null,
          imei_1: imei1,
          imei_2: String(b.imei_2 || '').trim(),
          serial_number: String(b.serial_number || '').trim(),
          purchase_id: b.purchase_id || null,
          purchase_price: roundMoney(b.purchase_price),
          selling_price: roundMoney(b.selling_price),
          warranty_months: Math.max(Math.floor(Number(b.warranty_months ?? 12)), 0),
          warranty_notes: String(b.warranty_notes || '').trim(),
          status: b.status || 'available',
          location_id: b.location_id || null,
          notes: String(b.notes || '').trim(),
        })
        .select()
        .single()
      if (error) throw error
      return sendJson(res, 201, { imei: data })
    }
  }

  const imeiMatch = pathname.match(/^\/api\/imeis\/([0-9a-f-]+)$/i)
  if (imeiMatch) {
    const imeiId = imeiMatch[1]
    if (method === 'PATCH') {
      const b = await readJsonBody()
      const patch = {}
      if (b.imei_1 !== undefined) {
        const nextImei = String(b.imei_1).trim()
        if (!nextImei) return sendJson(res, 400, { error: 'Primary IMEI 1 is required.' })
        patch.imei_1 = nextImei
      }
      if (b.imei_2 !== undefined) patch.imei_2 = String(b.imei_2).trim()
      if (b.serial_number !== undefined) patch.serial_number = String(b.serial_number).trim()
      if (b.status !== undefined) patch.status = b.status
      if (b.location_id !== undefined) patch.location_id = b.location_id || null
      if (b.purchase_price !== undefined) patch.purchase_price = Math.max(roundMoney(b.purchase_price), 0)
      if (b.selling_price !== undefined) patch.selling_price = Math.max(roundMoney(b.selling_price), 0)
      if (b.warranty_months !== undefined) patch.warranty_months = Math.max(Math.floor(Number(b.warranty_months)), 0)
      if (b.notes !== undefined) patch.notes = String(b.notes).trim()
      if (Object.keys(patch).length === 0) {
        return sendJson(res, 400, { error: 'No IMEI fields provided to update.' })
      }

      const { data, error } = await db
        .from('product_imeis')
        .update(patch)
        .eq('id', imeiId)
        .eq('shop_id', shopId)
        .select()
        .maybeSingle()
      if (error) {
        if (error.code === '23505') return sendJson(res, 409, { error: 'Duplicate IMEI 1 already registered.' })
        throw error
      }
      if (!data) return sendJson(res, 404, { error: 'IMEI record not found' })
      return sendJson(res, 200, { imei: data })
    }
    if (method === 'DELETE') {
      const { data: removed, error } = await db
        .from('product_imeis')
        .delete()
        .eq('id', imeiId)
        .eq('shop_id', shopId)
        .select('id')
        .maybeSingle()
      if (error) {
        if (error.code === '23503') return sendJson(res, 409, { error: 'Cannot delete IMEI linked to a sale or purchase.' })
        throw error
      }
      if (!removed) return sendJson(res, 404, { error: 'IMEI record not found' })
      return sendJson(res, 200, { deleted: true })
    }
  }

  // ------------------------------------------------------------------
  // Stock Locations & Inter-Location Transfers
  // ------------------------------------------------------------------
  if (pathname === '/api/locations') {
    if (method === 'GET') {
      const { data, error } = await db
        .from('stock_locations')
        .select('*')
        .eq('shop_id', shopId)
        .order('name')
      if (error) throw error
      return sendJson(res, 200, { locations: data || [] })
    }
    if (method === 'POST') {
      const b = await readJsonBody()
      const name = String(b.name || '').trim()
      if (!name) return sendJson(res, 400, { error: 'Location name is required' })
      const { data, error } = await db
        .from('stock_locations')
        .insert({
          shop_id: shopId,
          name,
          code: String(b.code || name.slice(0, 4).toUpperCase()).trim(),
          description: String(b.description || '').trim(),
          is_active: true,
        })
        .select()
        .single()
      if (error) throw error
      return sendJson(res, 201, { location: data })
    }
  }

  const locMatch = pathname.match(/^\/api\/locations\/([0-9a-f-]+)$/i)
  if (locMatch && method === 'PATCH') {
    const locId = locMatch[1]
    const b = await readJsonBody()
    const patch = {
      ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
      ...(b.code !== undefined ? { code: String(b.code).trim() } : {}),
      ...(b.description !== undefined ? { description: String(b.description).trim() } : {}),
      ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
    }
    if (patch.name !== undefined && !patch.name) {
      return sendJson(res, 400, { error: 'Location name is required.' })
    }
    if (Object.keys(patch).length === 0) {
      return sendJson(res, 400, { error: 'No location fields provided to update.' })
    }
    const { data, error } = await db
      .from('stock_locations')
      .update(patch)
      .eq('id', locId)
      .eq('shop_id', shopId)
      .select()
      .maybeSingle()
    if (error) {
      if (error.code === '23505') return sendJson(res, 409, { error: 'Location name or code already exists.' })
      throw error
    }
    if (!data) return sendJson(res, 404, { error: 'Location not found' })
    return sendJson(res, 200, { location: data })
  }

  if (pathname === '/api/stock/locations') {
    if (method === 'GET') {
      const { data, error } = await db
        .from('location_stock')
        .select('*, products(name, sku, brand, purchase_price, selling_price), product_variants(variant_name, quality_level, sku), stock_locations(name, code)')
        .eq('shop_id', shopId)
        .order('updated_at', { ascending: false })
      if (error) throw error
      return sendJson(res, 200, { locationStock: data || [] })
    }
    if (method === 'POST') {
      const b = await readJsonBody()
      const qty = Math.max(Math.floor(Number(b.quantity || 0)), 0)
      if (!b.location_id || !b.product_id) {
        return sendJson(res, 400, { error: 'Location and product are required' })
      }
      let existingQuery = db
        .from('location_stock')
        .select('*')
        .eq('shop_id', shopId)
        .eq('location_id', b.location_id)
        .eq('product_id', b.product_id)
      existingQuery = b.variant_id
        ? existingQuery.eq('variant_id', b.variant_id)
        : existingQuery.is('variant_id', null)
      const { data: existing, error: existingErr } = await existingQuery.maybeSingle()
      if (existingErr) throw existingErr

      if (existing) {
        const { data, error } = await db
          .from('location_stock')
          .update({ quantity: qty })
          .eq('id', existing.id)
          .select()
          .single()
        if (error) throw error
        return sendJson(res, 200, { assignment: data })
      }
      const { data, error } = await db
        .from('location_stock')
        .insert({
          shop_id: shopId,
          location_id: b.location_id,
          product_id: b.product_id,
          variant_id: b.variant_id || null,
          quantity: qty,
        })
        .select()
        .single()
      if (error) throw error
      return sendJson(res, 201, { assignment: data })
    }
  }

  if (method === 'GET' && pathname === '/api/stock/transfers') {
    const { data, error } = await db
      .from('stock_transfers')
      .select('*, products(name, sku), from_location:stock_locations!stock_transfers_from_location_id_fkey(name), to_location:stock_locations!stock_transfers_to_location_id_fkey(name)')
      .eq('shop_id', shopId)
      .order('transferred_at', { ascending: false })
      .limit(150)
    if (error) throw error
    return sendJson(res, 200, { transfers: data || [] })
  }

  if (method === 'POST' && pathname === '/api/stock/transfer') {
    const b = await readJsonBody()
    const transferQty = Math.floor(Number(b.quantity || 0))
    if (!b.product_id || !b.from_location_id || !b.to_location_id) {
      return sendJson(res, 400, { error: 'Product, source location, and destination location are required.' })
    }
    if (b.from_location_id === b.to_location_id) {
      return sendJson(res, 400, { error: 'Source and destination locations must be different.' })
    }
    if (transferQty <= 0) {
      return sendJson(res, 400, { error: 'Transfer quantity must be positive.' })
    }
    const { data, error } = await db.rpc('pos_transfer_stock', {
      p_shop_id: shopId,
      p_product_id: b.product_id,
      p_variant_id: b.variant_id || null,
      p_from_location_id: b.from_location_id,
      p_to_location_id: b.to_location_id,
      p_quantity: transferQty,
      p_reason: String(b.reason || '').trim(),
    })
    if (error) throw error
    return sendJson(res, 201, { transfer: data })
  }

  // ------------------------------------------------------------------
  // Excel (XLSX) & CSV Import / Export Center
  // ------------------------------------------------------------------
  if (method === 'POST' && pathname === '/api/import/preview') {
    const b = await readJsonBody()
    const fileName = String(b.fileName || '').toLowerCase()
    let parsed
    if (fileName.endsWith('.xlsx') || b.format === 'xlsx') {
      const buf = Buffer.from(String(b.base64 || ''), 'base64')
      parsed = parseXlsxBuffer(buf)
    } else {
      parsed = parseCsvText(b.text || '')
    }
    return sendJson(res, 200, parsed)
  }

  if (method === 'POST' && pathname === '/api/import/commit') {
    const b = await readJsonBody()
    const rows = Array.isArray(b.rows) ? b.rows : []
    const [prodsRes, catsRes, locsRes, supsRes, imeisRes] = await Promise.all([
      db.from('products').select('id, sku, barcode').eq('shop_id', shopId),
      db.from('product_categories').select('id, name').eq('shop_id', shopId),
      db.from('stock_locations').select('id, name').eq('shop_id', shopId),
      db.from('suppliers').select('id, name').eq('shop_id', shopId),
      db.from('product_imeis').select('id, imei_1').eq('shop_id', shopId),
    ])

    const existingSkus = new Set((prodsRes.data || []).map((p) => String(p.sku || '').toLowerCase()))
    const existingBarcodes = new Set(
      (prodsRes.data || []).map((p) => String(p.barcode || '').toLowerCase()).filter(Boolean)
    )
    const existingImeis = new Set((imeisRes.data || []).map((i) => String(i.imei_1 || '').trim()))
    const catMap = new Map((catsRes.data || []).map((c) => [c.name.toLowerCase(), c.id]))
    const locMap = new Map((locsRes.data || []).map((l) => [l.name.toLowerCase(), l.id]))
    const supMap = new Map((supsRes.data || []).map((s) => [s.name.toLowerCase(), s.id]))

    let imported = 0
    const errors = []

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx]
      const rowNum = idx + 2
      const name = String(r.name || '').trim()
      if (!name) {
        errors.push({ row: rowNum, error: 'Missing required product name' })
        continue
      }
      const sku =
        String(r.sku || '').trim() ||
        `IMP-${Date.now().toString().slice(-4)}-${idx + 1}`
      if (existingSkus.has(sku.toLowerCase())) {
        errors.push({ row: rowNum, error: `Duplicate SKU "${sku}" already exists (skipped to prevent overwrite)` })
        continue
      }
      const barcode = String(r.barcode || '').trim()
      if (barcode && existingBarcodes.has(barcode.toLowerCase())) {
        errors.push({ row: rowNum, error: `Duplicate barcode "${barcode}" already exists` })
        continue
      }
      const imei = String(r.imei || '').trim()
      if (imei && existingImeis.has(imei)) {
        errors.push({ row: rowNum, error: `Duplicate IMEI "${imei}" already exists` })
        continue
      }

      const pPrice = roundMoney(r.purchase_price)
      const sPrice = roundMoney(r.selling_price)
      const qty = Math.max(Math.floor(Number(r.quantity || 0)), 0)
      if (pPrice < 0 || sPrice < 0) {
        errors.push({ row: rowNum, error: 'Prices cannot be negative' })
        continue
      }

      let categoryId = null
      const catName = String(r.category || '').trim()
      if (catName) {
        categoryId = catMap.get(catName.toLowerCase()) || null
        if (!categoryId) {
          const { data: createdCat } = await db
            .from('product_categories')
            .insert({ shop_id: shopId, name: catName })
            .select()
            .single()
          if (createdCat) {
            categoryId = createdCat.id
            catMap.set(catName.toLowerCase(), createdCat.id)
          }
        }
      }

      let locationId = null
      const locName = String(r.location || '').trim()
      if (locName) locationId = locMap.get(locName.toLowerCase()) || null

      let supplierId = null
      const supName = String(r.supplier || '').trim()
      if (supName) supplierId = supMap.get(supName.toLowerCase()) || null

      const prodType = catName.toLowerCase().includes('smart')
        ? 'smartphone'
        : catName.toLowerCase().includes('feature')
          ? 'feature_phone'
          : catName.toLowerCase().includes('spare') || catName.toLowerCase().includes('display') || catName.toLowerCase().includes('batter')
            ? 'spare_part'
            : 'accessory'

      const { data: prod, error: insErr } = await db
        .from('products')
        .insert({
          shop_id: shopId,
          category_id: categoryId,
          supplier_id: supplierId,
          default_location_id: locationId,
          product_type: prodType,
          name,
          brand: String(r.brand || '').trim(),
          model: String(r.model || '').trim(),
          sku,
          barcode: barcode || null,
          imei_number: imei,
          purchase_price: pPrice,
          selling_price: sPrice,
          quantity: qty,
          warranty_months: Math.max(Math.floor(Number(r.warranty || 0)), 0),
        })
        .select()
        .single()

      if (insErr) {
        errors.push({ row: rowNum, error: insErr.message })
        continue
      }

      existingSkus.add(sku.toLowerCase())
      if (barcode) existingBarcodes.add(barcode.toLowerCase())

      if (String(r.variant || '').trim()) {
        await db.from('product_variants').insert({
          shop_id: shopId,
          product_id: prod.id,
          variant_name: String(r.variant).trim(),
          quality_level: 'standard',
          sku: `${sku}-V1`,
          purchase_price: pPrice,
          selling_price: sPrice,
          quantity: qty,
          location_id: locationId,
          supplier_id: supplierId,
        })
        await db.from('products').update({ has_variants: true }).eq('id', prod.id)
      }

      if (imei) {
        await db.from('product_imeis').insert({
          shop_id: shopId,
          product_id: prod.id,
          imei_1: imei,
          purchase_price: pPrice,
          selling_price: sPrice,
          warranty_months: Math.max(Math.floor(Number(r.warranty || 12)), 0),
          location_id: locationId,
          status: 'available',
        })
        existingImeis.add(imei)
      }

      if (qty > 0) {
        if (locationId) {
          await db.from('location_stock').insert({
            shop_id: shopId,
            location_id: locationId,
            product_id: prod.id,
            quantity: qty,
          })
        }
        await db.from('stock_movements').insert({
          shop_id: shopId,
          product_id: prod.id,
          location_id: locationId,
          movement_type: 'initial',
          quantity_change: qty,
          quantity_before: 0,
          quantity_after: qty,
          reference_type: 'bulk_import',
          reference_id: prod.id,
          reason: 'Bulk Excel/CSV Import',
        })
      }

      imported++
    }

    return sendJson(res, 200, { imported, failed: errors.length, errors })
  }

  const expMatch = pathname.match(/^\/api\/export\/([a-z0-9_-]+)$/i)
  if (method === 'GET' && expMatch) {
    const dataset = expMatch[1]
    const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv'
    const start = url.searchParams.get('start')
    const end = url.searchParams.get('end')
    const categoryId = url.searchParams.get('categoryId')
    const effectiveStart = start || end
    const effectiveEnd = end || start
    const range = effectiveStart && effectiveEnd ? istRangeUtc(effectiveStart, effectiveEnd) : null

    const DATASET_MAP = {
      products: { table: 'products', dateCol: 'created_at' },
      variants: { table: 'product_variants', dateCol: 'created_at' },
      inventory: { table: 'products', dateCol: 'updated_at' },
      imeis: { table: 'product_imeis', dateCol: 'created_at' },
      stock_movements: { table: 'stock_movements', dateCol: 'created_at' },
      sales: { table: 'sales', dateCol: 'sale_date' },
      sale_items: { table: 'sale_items', dateCol: 'created_at' },
      purchases: { table: 'purchases', dateCol: 'purchase_date' },
      suppliers: { table: 'suppliers', dateCol: 'created_at' },
      customers: { table: 'customers', dateCol: 'created_at' },
      services: { table: 'services', dateCol: 'created_at' },
      repair_jobs: { table: 'service_records', dateCol: 'service_date' },
      expenses: { table: 'expenses', dateCol: 'expense_date' },
      payments: { table: 'payments', dateCol: 'paid_at' },
      daily_closing: { table: 'daily_cash_closings', dateCol: 'business_date', isDate: true },
    }

    const spec = DATASET_MAP[dataset]
    if (!spec) {
      return sendJson(res, 404, { error: `Unknown export dataset: ${dataset}` })
    }

    let query = db.from(spec.table).select('*').eq('shop_id', shopId).order(spec.dateCol, { ascending: false }).limit(5000)
    if (range) {
      if (spec.isDate) {
        query = query.gte(spec.dateCol, effectiveStart).lte(spec.dateCol, effectiveEnd)
      } else {
        query = query.gte(spec.dateCol, range.startUtc).lte(spec.dateCol, range.endUtc)
      }
    }
    if (categoryId && categoryId !== 'all' && (dataset === 'products' || dataset === 'inventory')) {
      query = query.eq('category_id', categoryId)
    }

    const { data, error } = await query
    if (error) throw error
    const rows = data || []

    if (format === 'xlsx') {
      const buf = rowsToXlsxBuffer(rows, dataset)
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="galaxy-mobiles-${dataset}.xlsx"`,
      })
      return res.end(buf)
    }

    const csv = rowsToCsvText(rows)
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="galaxy-mobiles-${dataset}.csv"`,
    })
    return res.end(csv)
  }

  return false
}
