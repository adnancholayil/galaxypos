import { createClient } from '@supabase/supabase-js'

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '')
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const isSupabaseAuthConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-id') &&
    !supabaseAnonKey.includes('your-supabase')
)

/**
 * Browser client used ONLY for persistent Owner Supabase Authentication.
 * Database access always goes through the authenticated /api/* server layer.
 */
export const supabaseAuth = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'gm_owner_auth_session',
    },
  }
)

export async function getValidAccessToken(): Promise<string | null> {
  if (!isSupabaseAuthConfigured) return null
  const { data } = await supabaseAuth.auth.getSession()
  return data.session?.access_token ?? null
}
