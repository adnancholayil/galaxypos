import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseAuthConfigured, supabaseAuth } from '../lib/supabaseAuth'
import { setUnauthorizedHandler } from '../lib/api'

interface AuthContextValue {
  session: Session | null
  user: User | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  updateAccount: (updates: { email?: string; password?: string }) => Promise<{ emailConfirmationPending: boolean }>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isSupabaseAuthConfigured) {
      setLoading(false)
      return
    }

    let mounted = true

    supabaseAuth.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setLoading(false)
    })

    const { data: subscription } = supabaseAuth.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return
      setSession(nextSession)
      setLoading(false)
    })

    // Trigger login prompt if server rejects an expired or revoked token
    setUnauthorizedHandler(() => {
      supabaseAuth.auth.signOut().catch(() => {})
      if (mounted) setSession(null)
    })

    return () => {
      mounted = false
      subscription.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabaseAuth.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    if (error) throw error
    setSession(data.session)
  }, [])

  const signOut = useCallback(async () => {
    await supabaseAuth.auth.signOut()
    setSession(null)
  }, [])

  const updateAccount = useCallback(
    async (updates: { email?: string; password?: string }) => {
      if (!isSupabaseAuthConfigured) {
        throw new Error('Supabase Auth is not configured.')
      }
      const payload: { email?: string; password?: string } = {}
      const trimmedEmail = updates.email?.trim()
      if (trimmedEmail && trimmedEmail.toLowerCase() !== (session?.user?.email || '').toLowerCase()) {
        payload.email = trimmedEmail
      }
      if (updates.password && updates.password.trim()) {
        payload.password = updates.password.trim()
      }
      if (!payload.email && !payload.password) {
        throw new Error('Provide a new email or password to update.')
      }
      const { data, error } = await supabaseAuth.auth.updateUser(payload)
      if (error) throw error
      if (data.user && session) {
        setSession({ ...session, user: data.user })
      }
      return { emailConfirmationPending: Boolean(payload.email) }
    },
    [session]
  )

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        signIn,
        signOut,
        updateAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
