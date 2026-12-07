import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        const notifyWaiting = (worker: ServiceWorker | null) => {
          if (!worker) return
          window.dispatchEvent(new CustomEvent('galaxy-sw-update', { detail: worker }))
        }

        if (reg.waiting && navigator.serviceWorker.controller) {
          notifyWaiting(reg.waiting)
        }

        reg.addEventListener('updatefound', () => {
          const next = reg.installing
          if (!next) return
          next.addEventListener('statechange', () => {
            if (next.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(next)
            }
          })
        })

        // Periodically check for newly deployed versions when returning to the app
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {})
          }
        })
      })
      .catch(() => {
        // Ignore SW registration failure in unsupported environments
      })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
