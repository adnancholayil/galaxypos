import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  UNSAFE_DataRouterContext,
  UNSAFE_NavigationContext,
  useBlocker,
} from 'react-router-dom'
import { useConfirm } from './ConfirmContext'

export interface UnsavedWarningOptions {
  title?: string
  message?: string
}

interface UnsavedChangesRegistry {
  setEntry: (id: string, isDirty: boolean, options?: UnsavedWarningOptions) => void
  allowNavigation: () => void
  getActivePrompt: () => { title: string; message: string } | null
  shouldBlock: () => boolean
}

const DEFAULT_TITLE = 'Leave Without Saving?'
const DEFAULT_MESSAGE =
  'You have unsaved changes or entered details on this page. Leaving or going back now will discard them.'

const UnsavedChangesContext = createContext<UnsavedChangesRegistry | null>(null)

function DataRouterBlocker({ registry }: { registry: UnsavedChangesRegistry }) {
  const confirm = useConfirm()
  const promptingRef = useRef(false)

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const currentKey = `${currentLocation.pathname}${currentLocation.search}`
    const nextKey = `${nextLocation.pathname}${nextLocation.search}`
    if (currentKey === nextKey) return false
    return registry.shouldBlock()
  })

  useEffect(() => {
    if (blocker.state !== 'blocked' || promptingRef.current) return
    const promptOpts = registry.getActivePrompt()
    if (!promptOpts) {
      blocker.proceed()
      return
    }
    promptingRef.current = true
    confirm({
      title: promptOpts.title,
      message: promptOpts.message,
      confirmLabel: 'Leave Page',
      cancelLabel: 'Stay Here',
      tone: 'warning',
    })
      .then((ok) => {
        if (ok) {
          registry.allowNavigation()
          blocker.proceed()
        } else {
          blocker.reset()
        }
      })
      .finally(() => {
        promptingRef.current = false
      })
  }, [blocker, confirm, registry])

  return null
}

function MemoryRouterNavigatorGuard({
  registry,
  children,
}: {
  registry: UnsavedChangesRegistry
  children: React.ReactNode
}) {
  const navCtx = useContext(UNSAFE_NavigationContext)
  const confirm = useConfirm()
  const promptingRef = useRef(false)

  const wrappedNavContext = useMemo(() => {
    if (!navCtx || !navCtx.navigator) return navCtx
    const orig = navCtx.navigator

    const confirmLeave = async () => {
      if (!registry.shouldBlock()) return true
      const promptOpts = registry.getActivePrompt()
      if (!promptOpts) return true
      if (promptingRef.current) return false
      promptingRef.current = true
      try {
        const ok = await confirm({
          title: promptOpts.title,
          message: promptOpts.message,
          confirmLabel: 'Leave Page',
          cancelLabel: 'Stay Here',
          tone: 'warning',
        })
        if (ok) {
          registry.allowNavigation()
        }
        return ok
      } finally {
        promptingRef.current = false
      }
    }

    return {
      ...navCtx,
      navigator: {
        ...orig,
        push: (...args: Parameters<typeof orig.push>) => {
          void confirmLeave().then((ok) => {
            if (ok) orig.push(...args)
          })
        },
        replace: (...args: Parameters<typeof orig.replace>) => {
          void confirmLeave().then((ok) => {
            if (ok) orig.replace(...args)
          })
        },
        go: (delta: number) => {
          void confirmLeave().then((ok) => {
            if (ok) orig.go(delta)
          })
        },
      },
    }
  }, [navCtx, confirm, registry])

  if (!wrappedNavContext) return <>{children}</>

  return (
    <UNSAFE_NavigationContext.Provider value={wrappedNavContext}>
      {children}
    </UNSAFE_NavigationContext.Provider>
  )
}

export function UnsavedChangesProvider({ children }: { children: React.ReactNode }) {
  const entriesRef = useRef<Map<string, { title: string; message: string }>>(new Map())
  const bypassUntilRef = useRef(0)
  const [hasDirty, setHasDirty] = useState(false)
  const inDataRouter = Boolean(useContext(UNSAFE_DataRouterContext))

  const setEntry = useCallback(
    (id: string, isDirty: boolean, options?: UnsavedWarningOptions) => {
      if (isDirty) {
        entriesRef.current.set(id, {
          title: options?.title || DEFAULT_TITLE,
          message: options?.message || DEFAULT_MESSAGE,
        })
      } else {
        entriesRef.current.delete(id)
      }
      setHasDirty(entriesRef.current.size > 0)
    },
    []
  )

  const allowNavigation = useCallback(() => {
    bypassUntilRef.current = Date.now() + 2500
  }, [])

  const getActivePrompt = useCallback(() => {
    const first = entriesRef.current.values().next().value
    return first || null
  }, [])

  const shouldBlock = useCallback(() => {
    if (Date.now() < bypassUntilRef.current) return false
    return entriesRef.current.size > 0
  }, [])

  const registry = useMemo<UnsavedChangesRegistry>(
    () => ({
      setEntry,
      allowNavigation,
      getActivePrompt,
      shouldBlock,
    }),
    [setEntry, allowNavigation, getActivePrompt, shouldBlock]
  )

  // Warn before browser refresh / tab close while unsaved form edits exist
  useEffect(() => {
    if (!hasDirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (Date.now() < bypassUntilRef.current || entriesRef.current.size === 0) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasDirty])

  return (
    <UnsavedChangesContext.Provider value={registry}>
      {inDataRouter ? (
        <>
          <DataRouterBlocker registry={registry} />
          {children}
        </>
      ) : (
        <MemoryRouterNavigatorGuard registry={registry}>{children}</MemoryRouterNavigatorGuard>
      )}
    </UnsavedChangesContext.Provider>
  )
}

/**
 * Registers an active form/page as having unsaved changes so navigating away,
 * going back, or closing the browser triggers a confirmation modal.
 * Call `allowNavigation()` immediately before programmatic redirects after saving.
 */
export function useUnsavedChangesWarning(
  isDirty: boolean,
  options?: UnsavedWarningOptions
): { allowNavigation: () => void } {
  const ctx = useContext(UnsavedChangesContext)
  const id = useId()
  const title = options?.title
  const message = options?.message

  useEffect(() => {
    if (!ctx) return
    ctx.setEntry(id, isDirty, { title, message })
    return () => {
      ctx.setEntry(id, false)
    }
  }, [ctx, id, isDirty, title, message])

  const allowNavigation = useCallback(() => {
    ctx?.allowNavigation()
  }, [ctx])

  return { allowNavigation }
}
