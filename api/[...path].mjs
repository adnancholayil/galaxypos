import { Readable } from 'node:stream'
import { handleApiRequest } from '../server/router.mjs'

/**
 * Reconstruct the original /api/* pathname + query string when invoked via Vercel
 * catch-all routing while stripping synthetic catch-all query params.
 */
export function normalizeVercelRequestUrl(req) {
  const url = new URL(req.url || '/api', 'http://localhost')
  const rawQueryPath = req.query?.path ?? req.query?.['...path']

  let decodedPathname = url.pathname
  try {
    decodedPathname = decodeURIComponent(url.pathname)
  } catch {
    decodedPathname = url.pathname
  }

  const isPlaceholderPath =
    decodedPathname === '/api/[...path]' ||
    url.pathname === '/api/[...path]' ||
    url.pathname === '/api' ||
    !url.pathname.startsWith('/api/')

  if (isPlaceholderPath && rawQueryPath !== undefined) {
    const segments = (Array.isArray(rawQueryPath) ? rawQueryPath : [rawQueryPath])
      .flatMap((part) => String(part).split('/'))
      .filter(Boolean)

    url.pathname = segments.length > 0 ? `/api/${segments.join('/')}` : '/api'
    url.searchParams.delete('path')
    url.searchParams.delete('...path')
  } else if (!url.pathname.startsWith('/api/') && url.pathname !== '/api') {
    url.pathname = `/api${url.pathname.startsWith('/') ? '' : '/'}${url.pathname}`
  }

  return `${url.pathname}${url.search}`
}

/**
 * Adapt Vercel's Node.js request (which may already have parsed `req.body`
 * and drained the underlying stream) so `handleApiRequest` reads bodies cleanly.
 */
function adaptVercelRequest(req, normalizedUrl) {
  const streamDrained = Boolean(req.readableEnded) || typeof req[Symbol.asyncIterator] !== 'function'
  if (req.body !== undefined && streamDrained) {
    let payload
    if (Buffer.isBuffer(req.body)) {
      payload = req.body
    } else if (typeof req.body === 'string') {
      payload = Buffer.from(req.body, 'utf8')
    } else {
      payload = Buffer.from(JSON.stringify(req.body), 'utf8')
    }

    const adapted = Readable.from(payload.length > 0 ? [payload] : [])
    adapted.method = req.method || 'GET'
    adapted.url = normalizedUrl
    adapted.headers = req.headers || {}
    return adapted
  }

  if (req.url === normalizedUrl) {
    return req
  }

  return Object.create(req, {
    url: { value: normalizedUrl, configurable: true, enumerable: true, writable: true },
  })
}

export default async function handler(req, res) {
  try {
    const normalizedUrl = normalizeVercelRequestUrl(req)
    const adaptedReq = adaptVercelRequest(req, normalizedUrl)
    await handleApiRequest(adaptedReq, res)
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(err?.statusCode || 500, { 'Content-Type': 'application/json; charset=utf-8' })
    }
    if (!res.writableEnded) {
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Internal server error',
        })
      )
    }
  }
}
