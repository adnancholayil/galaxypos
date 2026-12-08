import React, { createContext, useCallback, useContext, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

type ToastType = 'success' | 'error' | 'info' | 'warning'

interface ToastItem {
  id: string
  message: string
  type: ToastType
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const showToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-3), { id, message, type }])
      setTimeout(() => removeToast(id), 4000)
    },
    [removeToast]
  )

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed bottom-20 right-4 z-50 flex flex-col gap-2 pb-[env(safe-area-inset-bottom,0px)] sm:bottom-5 sm:right-5 max-w-sm w-[calc(100vw-2rem)]"
      >
        {toasts.map((t) => {
          const styles: Record<ToastType, string> = {
            success: 'bg-emerald-600 text-white border-emerald-500',
            error: 'bg-rose-600 text-white border-rose-500',
            warning: 'bg-amber-600 text-white border-amber-500',
            info: 'bg-slate-900 text-white border-slate-700 dark:bg-slate-800',
          }
          return (
            <div
              key={t.id}
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-medium shadow-lg transition-all ${styles[t.type]}`}
            >
              {t.type === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
              {t.type === 'error' && <AlertCircle className="h-4 w-4 shrink-0" />}
              {(t.type === 'info' || t.type === 'warning') && <Info className="h-4 w-4 shrink-0" />}
              <span className="flex-1 leading-snug">{t.message}</span>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="rounded-full p-1 hover:bg-white/20"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
