import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { getServerConfig } from './env.mjs'
import { handleApiRequest } from './router.mjs'

const cfg = getServerConfig()
const distDir = path.resolve(process.cwd(), 'dist')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

function serveStatic(req, res) {
  if (!fs.existsSync(distDir)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Frontend build not found. Run npm run dev for development or npm run build first.')
    return
  }

  const urlPath = new URL(req.url || '/', 'http://localhost').pathname
  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '')
  let filePath = path.join(distDir, safePath === '/' ? 'index.html' : safePath)

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html')
  }

  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' })
  fs.createReadStream(filePath).pipe(res)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')
  if (url.pathname.startsWith('/api/')) {
    await handleApiRequest(req, res)
    return
  }
  serveStatic(req, res)
})

const host = process.env.HOST || '127.0.0.1'
server.listen(cfg.port, host, () => {
  console.log(`Galaxy POS API server listening on http://${host}:${cfg.port}`)
})
