# GALAXY MOBILES – INSTALLABLE PWA POS

A fast, Android-installable Progressive Web App (PWA) for **GALAXY MOBILES**, built with single-owner persistent Supabase authentication, server-side database access, offline POS bill queueing, and full retail & service operations.

## Key Capabilities

- **Installable Android PWA**: Web App Manifest (`public/manifest.webmanifest`), PNG app icons (`192x192`, `512x512`, Apple touch icon), Service Worker (`public/sw.js`) caching the app shell & static assets, and one-tap **Install App** prompt.
- **Single-Owner Persistent Login**:
  - One owner account only (no signup, no staff roles, no shop setup wizard).
  - Persistent Supabase session (`persistSession: true`, `autoRefreshToken: true`) — opens straight to the **POS Main Dashboard** on subsequent launches until manual sign-out or session expiration/revocation.
  - All `/api/*` server endpoints verify the owner's Supabase JWT before accessing the database.
- **Fast POS Performance & Offline Resilience**:
  - Route-level code splitting (`React.lazy` + `Suspense`), skeleton loaders, debounced search (`useDebouncedValue`), read-through local cache, and 25-row pagination on large tables.
  - Persistent POS cart across accidental page refreshes (`gm_pos_cart_v1`).
  - Clear offline indicator and safe offline POS bill queue (`gm_offline_bills_v1`) with `idempotency_key` deduplication so offline bills sync automatically without duplicates once connectivity returns.
