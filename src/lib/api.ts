import { getValidAccessToken } from './supabaseAuth'
import { readCache, writeCache } from './offlineQueue'

let unauthorizedHandler: (() => void) | null = null
let forbiddenHandler: ((message: string) => void) | null = null
const ACTIVE_USER_NAME_KEY = 'gm_active_user_name'
const inflightGets = new Map<string, Promise<unknown>>()

export function setUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler
}

export function setForbiddenHandler(handler: (message: string) => void) {
  forbiddenHandler = handler
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

export function getActiveUserName(): string {
  try {
    return (localStorage.getItem(ACTIVE_USER_NAME_KEY) || '').trim()
  } catch {
    return ''
  }
}

export function setActiveUserName(name: string) {
  try {
    const clean = name.trim()
    if (clean) {
      localStorage.setItem(ACTIVE_USER_NAME_KEY, clean)
    } else {
      localStorage.removeItem(ACTIVE_USER_NAME_KEY)
    }
  } catch {
    // ignore storage quota errors
  }
}

export class OfflineError extends Error {
  constructor(message = 'You are offline. Connect to the internet to complete this action.') {
    super(message)
    this.name = 'OfflineError'
  }
}

/**
 * Authenticated API client communicating with the /api/* server data access layer.
 */
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  const isMutation = method !== 'GET'

  if (isMutation && typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new OfflineError('You are offline. Connect to the internet to save changes.')
  }

  const token = await getValidAccessToken()
  const activeName = getActiveUserName()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (activeName) {
    headers['X-User-Name'] = encodeURIComponent(activeName)
  }

  let res: Response
  try {
    res = await fetch(path, { ...options, headers })
  } catch {
    throw new OfflineError('Network unreachable. Check your internet connection.')
  }

  if (res.status === 401 && path !== '/api/health') {
    unauthorizedHandler?.()
  }

  const text = await res.text()
  let parsed: unknown = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { error: text }
    }
  }

  if (!res.ok) {
    const errMsg =
      (parsed as { error?: string; message?: string })?.error ||
      (parsed as { message?: string })?.message ||
      `Request failed with status ${res.status}`
    if (res.status === 403 && path !== '/api/health') {
      forbiddenHandler?.(errMsg)
    }
    throw new HttpError(res.status, errMsg)
  }

  return parsed as T
}

export const apiGet = <T>(path: string): Promise<T> => {
  const existing = inflightGets.get(path)
  if (existing) return existing as Promise<T>
  const promise = apiRequest<T>(path, { method: 'GET' }).finally(() => {
    inflightGets.delete(path)
  })
  inflightGets.set(path, promise)
  return promise
}
export const apiPost = <T>(path: string, body?: unknown) =>
  apiRequest<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined })
export const apiPatch = <T>(path: string, body?: unknown) =>
  apiRequest<T>(path, { method: 'PATCH', body: body !== undefined ? JSON.stringify(body) : undefined })
export const apiDelete = <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' })

/**
 * Fetches GET endpoint and updates local read cache; falls back safely to cached data only for
 * network/transient errors (never hiding 401/403 authentication or authorization failures).
 */
export async function apiGetWithCache<T>(cacheKey: string, path: string): Promise<{ data: T; fromCache: boolean }> {
  try {
    const fresh = await apiGet<T>(path)
    writeCache(cacheKey, fresh)
    return { data: fresh, fromCache: false }
  } catch (err) {
    if (err instanceof HttpError && (err.status === 401 || err.status === 403)) {
      throw err
    }
    const cached = readCache<T>(cacheKey)
    if (cached !== null) {
      return { data: cached, fromCache: true }
    }
    throw err
  }
}

export async function apiDownload(path: string, filename: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new OfflineError('You are offline. Connect to the internet to export data.')
  }

  const token = await getValidAccessToken()
  let res: Response
  try {
    res = await fetch(path, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  } catch {
    throw new OfflineError('Network unreachable. Export failed.')
  }

  if (res.status === 401) {
    unauthorizedHandler?.()
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    let message = `Export failed (${res.status})`
    if (errText) {
      try {
        const parsed = JSON.parse(errText) as { error?: string; message?: string }
        message = parsed.error || parsed.message || message
      } catch {
        message = errText
      }
    }
    if (res.status === 403) {
      forbiddenHandler?.(message)
    }
    throw new HttpError(res.status, message)
  }

  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  window.setTimeout(() => {
    a.remove()
    URL.revokeObjectURL(url)
  }, 1500)
}
