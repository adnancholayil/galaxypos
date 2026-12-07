import { createClient } from '@supabase/supabase-js'
import { getServerConfig } from './env.mjs'

let cachedClient = null
let cachedShopId = null

export function getSupabaseAdmin() {
  const cfg = getServerConfig()
  if (!cfg.isConfigured) {
    const err = new Error(
      'Server database configuration incomplete: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (server-only, never in browser code).'
    )
    err.statusCode = 503
    throw err
  }

  if (!cachedClient) {
    cachedClient = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  }
  return cachedClient
}

export async function getSingleShop() {
  const db = getSupabaseAdmin()

  // Try RPC from 0004_single_shop_pos.sql first; fall back to querying shops table
  const { data: rpcData, error: rpcError } = await db.rpc('ensure_single_shop_exists')
  const rpcShop = Array.isArray(rpcData) ? rpcData[0] : rpcData
  if (!rpcError && rpcShop?.id) {
    cachedShopId = rpcShop.id
    return rpcShop
  }

  const { data: existing, error: selErr } = await db
    .from('shops')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (selErr) throw selErr
  if (existing) {
    cachedShopId = existing.id
    return existing
  }

  const { data: created, error: insErr } = await db
    .from('shops')
    .insert({
      name: 'GALAXY MOBILES',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      date_format: 'dd/MM/yyyy',
      invoice_prefix: 'GM',
      invoice_footer: 'Thank you for shopping at Galaxy Mobiles!',
    })
    .select()
    .single()

  if (insErr) throw insErr
  cachedShopId = created.id
  return created
}

export async function getSingleShopId() {
  if (cachedShopId) return cachedShopId
  const shop = await getSingleShop()
  return shop.id
}

export function resetShopCache() {
  cachedShopId = null
  cachedClient = null
}
