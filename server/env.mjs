import fs from 'node:fs'
import path from 'node:path'

let loaded = false

export function loadEnvFile() {
  if (loaded) return
  loaded = true
  const envPath = path.resolve(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return

  const raw = fs.readFileSync(envPath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let val = trimmed.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (!(key in process.env)) {
      process.env[key] = val
    }
  }
}

export function getServerConfig() {
  loadEnvFile()
  const rawUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  const supabaseUrl = rawUrl.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '')
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const ownerEmailRaw = (process.env.OWNER_EMAIL || '').trim().toLowerCase()
  const ownerEmails = ownerEmailRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const ownerEmail = ownerEmails[0] || ''
  const port = Number(process.env.API_PORT || 3001)
  return {
    supabaseUrl,
    serviceRoleKey,
    ownerEmail,
    ownerEmails,
    port,
    isConfigured: Boolean(
      supabaseUrl &&
        serviceRoleKey &&
        !supabaseUrl.includes('your-project-id') &&
        !serviceRoleKey.includes('your-service-role')
    ),
  }
}
