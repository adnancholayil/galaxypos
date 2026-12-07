import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { handleApiRequest } from './router.mjs'
import vercelHandler, { normalizeVercelRequestUrl } from '../api/[...path].mjs'
import { parseCsvText, parseXlsxBuffer, rowsToCsvText, rowsToXlsxBuffer } from './lib/xlsx.mjs'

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
})
