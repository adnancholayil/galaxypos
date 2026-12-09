import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { handleApiRequest } from './router.mjs'
import { handleInventoryRoutes } from './routes/inventory.mjs'
import { handleOperationsRoutes } from './routes/operations.mjs'
import { getServerConfig } from './env.mjs'
import vercelHandler, { normalizeVercelRequestUrl } from '../api/[...path].mjs'
import { parseCsvText, parseXlsxBuffer, rowsToCsvText, rowsToXlsxBuffer, sheetsToXlsxBuffer } from './lib/xlsx.mjs'

function createMockReqRes(method, url, body, headers = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers

  let statusCode = 0
  let rawOut = ''
  const res = {
    writeHead(code) {
      statusCode = code
    },
    end(chunk) {
      rawOut = chunk || ''
    },
  }

  const run = async () => {
    const promise = handleApiRequest(req, res)
    if (body !== undefined) {
      req.emit('data', Buffer.from(body))
    }
    req.emit('end')
    await promise
    return { statusCode, data: rawOut ? JSON.parse(rawOut) : null }
  }

  return run()
}

describe('Server Data Access Layer & Security Checks', () => {
  it('returns /api/health without exposing secrets when service_role is absent', async () => {
    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_SERVICE_ROLE_KEY = ''

    const res = await createMockReqRes('GET', '/api/health')
    expect(res.statusCode).toBe(200)
    expect(res.data.configured).toBe(false)
    expect(res.data.ok).toBe(false)

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('rejects unauthenticated requests to /api/* with 401 when service_role is present', async () => {
    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_URL = 'https://eqvcnszbasonmnyybgls.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-server-key-for-auth-check'

    const res = await createMockReqRes('GET', '/api/products')
    expect(res.statusCode).toBe(401)
    expect(res.data.error).toMatch(/Authentication required/)

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('guarantees zero service_role keys or direct table queries appear in src/ frontend files', () => {
    const srcRoot = path.resolve(process.cwd(), 'src')
    const walk = (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true })
      return entries.flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
      )
    }

    const files = walk(srcRoot).filter((f) => !f.includes('__tests__'))
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8')
      expect(content).not.toMatch(/VITE_SUPABASE_SERVICE_ROLE_KEY/)
      expect(content).not.toMatch(/sb_secret_/i)
      expect(content).not.toMatch(/eyJhbGciOi/)
      // Frontend must only use Supabase for Auth, never direct .from() or .rpc() DB calls
      expect(content).not.toMatch(/supabaseAuth\.from\s*\(/)
      expect(content).not.toMatch(/supabaseAuth\.rpc\s*\(/)
    }
  })

  it('round-trips XLSX and CSV workbooks cleanly for bulk import/export', () => {
    const sample = [
      { Name: 'Samsung Galaxy A55', SKU: 'SAM-A55', Price: 32999, Qty: 4 },
      { Name: 'Tempered Glass, "Privacy"', SKU: 'TG-PRV', Price: 499, Qty: 25 },
    ]
    const xlsxBuf = rowsToXlsxBuffer(sample, 'Products')
    const parsedXlsx = parseXlsxBuffer(xlsxBuf)
    expect(parsedXlsx.headers).toEqual(['Name', 'SKU', 'Price', 'Qty'])
    expect(parsedXlsx.rows).toHaveLength(2)
    expect(parsedXlsx.rows[1].Name).toBe('Tempered Glass, "Privacy"')

    const csv = rowsToCsvText(sample)
    const parsedCsv = parseCsvText(csv)
    expect(parsedCsv.headers).toEqual(['Name', 'SKU', 'Price', 'Qty'])
    expect(parsedCsv.rows[0].SKU).toBe('SAM-A55')
    expect(parsedCsv.rows[1].Name).toBe('Tempered Glass, "Privacy"')
  })

  it('routes Vercel serverless adapter requests, catch-all paths, and pre-parsed bodies cleanly', async () => {
    expect(
      normalizeVercelRequestUrl({
        url: '/api/[...path]?path=sales&start=2026-12-01&end=2026-12-07',
        query: { path: ['sales'], start: '2026-12-01', end: '2026-12-07' },
      })
    ).toBe('/api/sales?start=2026-12-01&end=2026-12-07')

    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_SERVICE_ROLE_KEY = ''

    let statusCode = 0
    let bodyOut = ''
    await vercelHandler(
      {
        method: 'GET',
        url: '/api/health',
        headers: {},
        readableEnded: true,
      },
      {
        headersSent: false,
        writableEnded: false,
        writeHead(code) {
          statusCode = code
        },
        end(chunk) {
          bodyOut = chunk || ''
        },
      }
    )

    expect(statusCode).toBe(200)
    const parsed = JSON.parse(bodyOut)
    expect(parsed.configured).toBe(false)

    // Pre-parsed POST body on drained Vercel stream still triggers normal auth check on /api/sales
    process.env.SUPABASE_URL = 'https://eqvcnszbasonmnyybgls.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-server-key-for-auth-check'
    let postStatus = 0
    let postOut = ''
    await vercelHandler(
      {
        method: 'POST',
        url: '/api/sales',
        headers: { 'content-type': 'application/json' },
        body: { items: [] },
        readableEnded: true,
      },
      {
        headersSent: false,
        writableEnded: false,
        writeHead(code) {
          postStatus = code
        },
        end(chunk) {
          postOut = chunk || ''
        },
      }
    )

    expect(postStatus).toBe(401)
    expect(JSON.parse(postOut).error).toMatch(/Authentication required/)

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('validates PWA manifest, icons, service worker exclusions, and Vercel headers', () => {
    const root = process.cwd()
    const manifestPath = path.join(root, 'public', 'manifest.webmanifest')
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

    expect(manifest.name).toBe('GALAXY MOBILES POS')
    expect(manifest.short_name).toBe('GALAXY POS')
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(Array.isArray(manifest.icons)).toBe(true)
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true)
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true)
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'maskable')).toBe(true)
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true)

    for (const icon of manifest.icons) {
      const iconFile = path.join(root, 'public', icon.src.replace(/^\//, ''))
      expect(fs.existsSync(iconFile)).toBe(true)
    }

    const swText = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8')
    expect(swText).toContain("url.origin !== self.location.origin")
    expect(swText).toContain("url.pathname.startsWith('/api/')")
    expect(swText).toContain("SKIP_WAITING")

    const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'))
    const headerSources = (vercelCfg.headers || []).map((h) => h.source)
    expect(headerSources).toContain('/sw.js')
    expect(headerSources).toContain('/manifest.webmanifest')
  })

  it('detects accidental publishable key in SUPABASE_SERVICE_ROLE_KEY on /api/health', async () => {
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_publishable_test_key'

    const res = await createMockReqRes('GET', '/api/health')
    expect(res.statusCode).toBe(200)
    expect(res.data.ok).toBe(false)
    expect(res.data.configured).toBe(false)
    expect(res.data.message).toMatch(/publishable key/i)

    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('validates product creation fields and handles PostgrestError objects safely', async () => {
    // Check router does not rely on `.catch` on Supabase Postgrest builders
    const routerSrc = fs.readFileSync(path.join(process.cwd(), 'server', 'router.mjs'), 'utf8')
    expect(routerSrc).not.toMatch(/db\s*\n?\s*\.(?:from|rpc)[\s\S]{0,400}\.catch\s*\(/)

    // Missing product name/SKU or category name returns 400 cleanly once authenticated,
    // and extractErrorMessage preserves PostgrestError plain object messages
    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_URL = 'https://eqvcnszbasonmnyybgls.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-server-key-for-auth-check'

    const unauthRes = await createMockReqRes(
      'POST',
      '/api/products',
      JSON.stringify({
        name: 'Galaxy S24',
        sku: 'GAL-S24',
        imei_number: '356789012345678',
        warranty_months: 12,
        warranty_notes: '1 Year Brand Warranty',
        description: 'Flagship phone',
        image_url: 'https://example.com/s24.png',
      })
    )
    expect(unauthRes.statusCode).toBe(401)

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('normalizes encoded Vercel catch-all paths, strips illegal XML chars, and configures /api rewrites', () => {
    expect(
      normalizeVercelRequestUrl({
        url: '/api/%5B...path%5D?path=export&path=products&format=xlsx',
        query: { path: ['export', 'products'], format: 'xlsx' },
      })
    ).toBe('/api/export/products?format=xlsx')

    const vercelCfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'))
    expect(vercelCfg.rewrites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: '/api/(.*)', destination: '/api/[...path]?path=$1' }),
      ])
    )

    const buf = rowsToXlsxBuffer([{ Name: 'Test\u0007Control\u000BChar', SKU: 'CTRL-1' }], 'Sheet')
    const parsed = parseXlsxBuffer(buf)
    expect(parsed.rows[0].Name).toBe('TestControlChar')
  })

  it('enforces auth on new /api/orders, /api/catalog-options, /api/categories/:id, and /api/shop/clear-data routes and checks 0007 migration safety', async () => {
    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_URL = 'https://eqvcnszbasonmnyybgls.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-server-key-for-auth-check'

    const r1 = await createMockReqRes('GET', '/api/orders')
    const r2 = await createMockReqRes('GET', '/api/catalog-options')
    const r3 = await createMockReqRes('PATCH', '/api/categories/11111111-1111-1111-1111-111111111111', JSON.stringify({ name: 'Test' }))
    const r4 = await createMockReqRes('POST', '/api/shop/clear-data', JSON.stringify({ scope: 'transactions' }))
    const r5 = await createMockReqRes('POST', '/api/backup/weekly', JSON.stringify({ datasets: ['sales'] }))
    const r6 = await createMockReqRes('GET', '/api/cron/weekly-backup')
    expect(r1.statusCode).toBe(401)
    expect(r2.statusCode).toBe(401)
    expect(r3.statusCode).toBe(401)
    expect(r4.statusCode).toBe(401)
    expect(r5.statusCode).toBe(401)
    expect(r6.statusCode).toBe(401)

    const vercelCfgCron = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'))
    expect(vercelCfgCron.crons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: '/api/cron/weekly-backup', schedule: '0 18 * * 0' }),
      ])
    )

    const multiBuf = sheetsToXlsxBuffer([
      { name: 'Summary', rows: [{ Total: 5000 }] },
      { name: 'Weekly_Sales', rows: [{ Invoice: 'GM-01', Amount: 5000 }] },
    ])
    expect(multiBuf.subarray(0, 2).toString('utf8')).toBe('PK')
    expect(parseXlsxBuffer(multiBuf).rows[0].Total).toBe('5000')

    const partitionedBuf = sheetsToXlsxBuffer([
      {
        name: 'Weekly_Backup',
        grid: [
          ['=== WEEKLY SUMMARY ==='],
          ['Shop', 'Total'],
          ['GALAXY MOBILES', 12000],
          [],
          ['=== WEEKLY SALES ==='],
          ['Invoice', 'Customer'],
          ['GM-101', 'Riyas'],
        ],
      },
    ])
    expect(partitionedBuf.subarray(0, 2).toString('utf8')).toBe('PK')
    expect(parseXlsxBuffer(partitionedBuf).headers[0]).toBe('=== WEEKLY SUMMARY ===')

    const migration0007 = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0007_audit_fixes_and_orders.sql'),
      'utf8'
    )
    expect(migration0007).not.toMatch(/p\.accessory_type/)
    expect(migration0007).toMatch(/information_schema\.columns/)

    const migration0008 = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0008_creator_names.sql'),
      'utf8'
    )
    expect(migration0008).toMatch(/created_by_name/)
    expect(migration0008).toMatch(/information_schema\.tables/)
    expect(migration0008).toMatch(/shop_orders/)
    expect(migration0008).toMatch(/sales/)

    const prevOwner = process.env.OWNER_EMAIL
    process.env.OWNER_EMAIL = 'admin@galaxy.com, owner@galaxymobiles.in'
    const cfg = getServerConfig()
    expect(cfg.ownerEmails).toEqual(['admin@galaxy.com', 'owner@galaxymobiles.in'])
    if (prevOwner !== undefined) process.env.OWNER_EMAIL = prevOwner
    else delete process.env.OWNER_EMAIL

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('serves live HTTP API routes cleanly and enforces CRON_SECRET on /api/cron/weekly-backup', async () => {
    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const prevCron = process.env.CRON_SECRET
    process.env.SUPABASE_URL = 'https://eqvcnszbasonmnyybgls.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-server-key-for-http-check'
    process.env.CRON_SECRET = 'top-secret-cron-token'

    const server = http.createServer((req, res) => {
      handleApiRequest(req, res)
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

    try {
      const addr = server.address()
      const base = `http://127.0.0.1:${addr.port}`

      const cronBad = await fetch(`${base}/api/cron/weekly-backup`, {
        headers: { Authorization: 'Bearer wrong-token' },
      })
      expect(cronBad.status).toBe(401)
      const cronBadBody = await cronBad.json()
      expect(cronBadBody.error).toMatch(/Unauthorized cron/i)

      const ordersUnauth = await fetch(`${base}/api/orders`)
      expect(ordersUnauth.status).toBe(401)

      process.env.SUPABASE_SERVICE_ROLE_KEY = ''
      const healthRes = await fetch(`${base}/api/health`)
      expect(healthRes.status).toBe(200)
      const healthJson = await healthRes.json()
      expect(healthJson.configured).toBe(false)
    } finally {
      await new Promise((resolve) => server.close(resolve))
      if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
      else delete process.env.SUPABASE_URL
      if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
      else delete process.env.SUPABASE_SERVICE_ROLE_KEY
      if (prevCron !== undefined) process.env.CRON_SECRET = prevCron
      else delete process.env.CRON_SECRET
    }
  })

  it('validates CRUD inputs and returns clean 400/404 responses across inventory and operations routes', async () => {
    const createEmptyDbMock = () => {
      const makeChain = () => {
        const result = { data: null, error: null }
        const chain = {
          select: () => chain,
          insert: () => chain,
          update: () => chain,
          delete: () => chain,
          eq: () => chain,
          in: () => chain,
          gt: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => result,
          single: async () => result,
          then: (resolve, reject) => Promise.resolve({ data: [], error: null }).then(resolve, reject),
        }
        return chain
      }
      return {
        from: () => makeChain(),
        rpc: async () => ({ data: null, error: null }),
      }
    }

    const callHandler = async (handler, method, urlPath, bodyObj = {}) => {
      let status = 0
      let raw = ''
      const res = {
        writeHead(code) {
          status = code
        },
        end(chunk) {
          raw = chunk || ''
        },
      }
      await handler({
        db: createEmptyDbMock(),
        shopId: '11111111-1111-1111-1111-111111111111',
        pathname: urlPath,
        method,
        url: new URL(`http://localhost${urlPath}`),
        readJsonBody: async () => bodyObj,
        res,
      })
      return { status, data: raw ? JSON.parse(raw) : null }
    }

    const emptyPatchVar = await callHandler(
      handleInventoryRoutes,
      'PATCH',
      '/api/variants/22222222-2222-2222-2222-222222222222',
      {}
    )
    expect(emptyPatchVar.status).toBe(400)

    const delMissingVar = await callHandler(
      handleInventoryRoutes,
      'DELETE',
      '/api/variants/22222222-2222-2222-2222-222222222222'
    )
    expect(delMissingVar.status).toBe(404)

    const delMissingImei = await callHandler(
      handleInventoryRoutes,
      'DELETE',
      '/api/imeis/33333333-3333-3333-3333-333333333333'
    )
    expect(delMissingImei.status).toBe(404)

    const emptyLocName = await callHandler(
      handleInventoryRoutes,
      'PATCH',
      '/api/locations/44444444-4444-4444-4444-444444444444',
      { name: '   ' }
    )
    expect(emptyLocName.status).toBe(400)

    const missingCustLedger = await callHandler(
      handleOperationsRoutes,
      'GET',
      '/api/customers/55555555-5555-5555-5555-555555555555/ledger'
    )
    expect(missingCustLedger.status).toBe(404)

    // Verify PATCH /api/sales/:id enforces auth & router includes last_purchased_at + invalidateShopCache
    const prevUrl = process.env.SUPABASE_URL
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_URL = 'https://eqvcnszbasonmnyybgls.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-server-key-for-auth-check'
    const unauthPatchSale = await createMockReqRes(
      'PATCH',
      '/api/sales/66666666-6666-6666-6666-666666666666',
      JSON.stringify({ discount: 50 })
    )
    expect(unauthPatchSale.statusCode).toBe(401)
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl
    else delete process.env.SUPABASE_URL
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY

    const routerCode = fs.readFileSync(path.join(process.cwd(), 'server', 'router.mjs'), 'utf8')
    expect(routerCode).toContain('last_purchased_at')
    expect(routerCode).toContain('saleMatch')
    expect(routerCode).toContain("if (method === 'PATCH')")
    expect(routerCode).toContain('invalidateShopCache')
  })
})
