import React, { useState } from 'react'
import { Eye, EyeOff, Lock, Mail, ShieldCheck, Smartphone, User } from 'lucide-react'
import { isSupabaseAuthConfigured } from '../lib/supabaseAuth'
import { getActiveUserName } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PixelButton, PixelCard, PixelInput } from '../components/ui/PixelComponents'

export function LoginPage() {
  const { signIn } = useAuth()
  const { showToast } = useToast()

  const [displayName, setDisplayName] = useState(() => getActiveUserName())
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = displayName.trim()
    if (!cleanName) {
      setErrorMsg('Please enter your name before signing in.')
      return
    }
    setErrorMsg(null)
    setSubmitting(true)
    try {
      await signIn(email, password, cleanName)
      showToast(`Signed in to Galaxy POS as ${cleanName}!`, 'success')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid login credentials')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[var(--pixel-bg)] px-4 py-8">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-[28px] bg-[#0b57d0] text-white shadow-lg shadow-[#0b57d0]/25 dark:bg-[#a8c7fa] dark:text-[#062e6f]">
            <Smartphone className="h-10 w-10" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--pixel-text)]">
            GALAXY MOBILES POS
          </h1>
          <p className="mt-1.5 text-base font-medium text-[var(--pixel-text-muted)]">
            Owner Sign-In • Single-Shop Retail &amp; Service
          </p>
        </div>

        <PixelCard className="p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0b57d0] dark:text-[#a8c7fa]">
              <ShieldCheck className="h-4 w-4" />
              <span>Persistent Session — Sign in once per device</span>
            </div>

            {!isSupabaseAuthConfigured && (
              <div className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env</code> to sign in.
              </div>
            )}

            {errorMsg && (
              <div className="rounded-2xl bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <PixelInput
              label="Your Name *"
              type="text"
              autoComplete="name"
              placeholder="Enter your name (e.g. Adnan)"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              leftIcon={<User className="h-4 w-4" />}
              required
            />

            <PixelInput
              label="Owner Email"
              type="email"
              autoComplete="email"
              placeholder="owner@galaxymobiles.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              leftIcon={<Mail className="h-4 w-4" />}
              required
            />

            <PixelInput
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter owner password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftIcon={<Lock className="h-4 w-4" />}
              rightElement={
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="rounded-full p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
              required
            />

            <PixelButton
              type="submit"
              size="lg"
              className="w-full"
              loading={submitting}
              disabled={!isSupabaseAuthConfigured}
            >
              Sign In to Galaxy POS
            </PixelButton>

            <p className="text-center text-[11px] text-slate-500">
              Your authenticated session stays remembered automatically until you manually sign out or the session expires.
            </p>
          </form>
        </PixelCard>
      </div>
    </div>
  )
}
