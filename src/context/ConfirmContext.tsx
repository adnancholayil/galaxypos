import React, { createContext, useCallback, useContext, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react'
import { PixelButton, PixelModal } from '../components/ui/PixelComponents'

export type ConfirmTone = 'primary' | 'warning' | 'danger'

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: ConfirmTone
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmFn | null>(null)

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const resolverRef = useRef<((value: boolean) => void) | null>(null)

  const settle = useCallback((result: boolean) => {
    const resolve = resolverRef.current
    resolverRef.current = null
    setOptions(null)
    resolve?.(result)
  }, [])

  const confirm = useCallback<ConfirmFn>((nextOptions) => {
    if (resolverRef.current) {
      resolverRef.current(false)
      resolverRef.current = null
    }
    setOptions(nextOptions)
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve
    })
  }, [])

  const tone: ConfirmTone = options?.tone || 'warning'
  const buttonVariant = tone === 'danger' ? 'danger' : 'primary'

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <PixelModal
        open={Boolean(options)}
        onClose={() => settle(false)}
        title={options?.title || 'Please Confirm'}
        maxWidth="max-w-md"
      >
        {options && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  tone === 'danger'
                    ? 'bg-[#f9dedc] text-[#b3261e] dark:bg-[#8c1d18] dark:text-[#f9dedc]'
                    : tone === 'warning'
                      ? 'bg-[#ffdf99] text-[#7a4b00] dark:bg-[#5c4000] dark:text-[#ffdf99]'
                      : 'bg-[#d3e3fd] text-[#0b57d0] dark:bg-[#0842a0] dark:text-[#d3e3fd]'
                }`}
              >
                {tone === 'danger' ? (
                  <Trash2 className="h-5 w-5" />
                ) : tone === 'warning' ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
              </div>
              <p className="text-sm leading-relaxed text-[var(--pixel-text)]">
                {options.message}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--pixel-border)]">
              <PixelButton type="button" variant="secondary" onClick={() => settle(false)}>
                {options.cancelLabel || 'Cancel'}
              </PixelButton>
              <PixelButton type="button" variant={buttonVariant} onClick={() => settle(true)} autoFocus>
                {options.confirmLabel || (tone === 'danger' ? 'Confirm Delete' : 'Confirm')}
              </PixelButton>
            </div>
          </div>
        )}
      </PixelModal>
    </ConfirmContext.Provider>
  )
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext)
  return useCallback<ConfirmFn>(
    async (opts) => {
      if (!ctx) return true
      return ctx(opts)
    },
    [ctx]
  )
}
