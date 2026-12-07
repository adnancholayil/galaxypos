# Galaxy POS – Setup, Persistent Login & PWA Deployment Guide

## 1. Database Migrations (Additive & Non-Destructive)

Run only the additive migrations in **Supabase Dashboard → SQL Editor** (preserve all existing data from `0001`–`0004`):
- `supabase/migrations/0004_single_shop_pos.sql` (if not already applied)
- `supabase/migrations/0005_pos_performance_indexes.sql` (adds composite query indexes for products, sales, service jobs, warranty tracking, and unread notifications)

---

## 2. Single-Owner Account & Session Persistence (Up to 60 Days)

1. In **Supabase Dashboard → Authentication → Users → Add User**, create **one** owner account (email + strong password) with **Auto Confirm User** checked.
2. **Refresh Token / Session Duration Note**:
   - The frontend uses `persistSession: true` and `autoRefreshToken: true`, so valid sessions stay remembered across app restarts until manual sign-out or revocation.
   - On **Supabase Pro**, you can explicitly configure the session time-box / inactivity timeout up to 60 days under **Authentication → Settings → User Sessions**. On **Supabase Free Plan**, custom session-length overrides are limited by Supabase's default rotating refresh-token policy (sessions remain active as long as the app refreshes tokens on use and the refresh token is not revoked or expired).
3. Set `.env`:
   ```env
   # Public frontend auth config (safe for browser)
   VITE_SUPABASE_URL=https://eqvcnszbasonmnyybgls.supabase.co
   VITE_SUPABASE_ANON_KEY=sb_publishable_...

   # Server-only privileged config (NEVER prefix with VITE_)
   SUPABASE_URL=https://eqvcnszbasonmnyybgls.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   OWNER_EMAIL=your-owner-email@example.com
   API_PORT=3001
   ```

---

## 3. Running Locally & Installing on Android

1. Build & start the production server (required for Service Worker & PWA installability, or use `npm run dev` for development):
   ```bash
   npm run build
   HOST=0.0.0.0 npm start
   ```
2. Open the app over HTTPS (e.g., via Cloudflare Tunnel / reverse proxy with TLS, or `localhost` during testing) on your Android phone in Chrome.
3. Tap **Install App** in the top bar (or Chrome's **⋮ → Add to Home screen / Install app**).
4. Sign in **once** with your Owner email & password — every future launch from your Android home screen opens straight to the **POS Main Dashboard**.
