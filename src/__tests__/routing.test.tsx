import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from '../context/ThemeContext'
import { ToastProvider } from '../context/ToastContext'
import { PageHeader } from '../components/ui/PixelComponents'
import App from '../App'

let mockSession: { access_token: string; user: { id: string; email: string } } | null = {
  access_token: 'valid-token',
  user: { id: 'owner-1', email: 'owner@galaxymobiles.in' },
}

vi.mock('../lib/supabaseAuth', () => ({
  isSupabaseAuthConfigured: true,
  getValidAccessToken: async () => mockSession?.access_token ?? null,
  supabaseAuth: {
    auth: {
      getSession: async () => ({ data: { session: mockSession } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(async () => {
        mockSession = null
      }),
    },
  },
}))

vi.mock('../lib/api', () => ({
  OfflineError: class extends Error {},
  setUnauthorizedHandler: vi.fn(),
  apiGet: vi.fn(async (path: string) => {
    if (path === '/api/health') return { ok: true, configured: true, shopName: 'GALAXY MOBILES' }
    return {}
  }),
  apiGetWithCache: vi.fn(async (_k: string, path: string) => {
    if (path === '/api/shop') {
      return { data: { shop: { id: '1', name: 'GALAXY MOBILES', address: '', phone: '', email: '' }, settings: [] }, fromCache: false }
    }
    if (path === '/api/notifications') return { data: { notifications: [] }, fromCache: false }
    if (path === '/api/dashboard') {
      return {
        data: {
          metrics: {
            today_sales: 0,
            today_product_sales: 0,
            today_service_income: 0,
            today_profit: 0,
            today_expenses: 0,
            total_products: 0,
            total_stock_value: 0,
            low_stock_count: 0,
            pending_repairs: 0,
            today_transactions: 0,
          },
          recentSales: [],
          lowStockProducts: [],
          pendingRepairs: [],
        },
        fromCache: false,
      }
    }
    return { data: {}, fromCache: false }
  }),
  apiPost: vi.fn(),
  apiPatch: vi.fn(),
  apiDelete: vi.fn(),
  getActiveUserName: vi.fn(() => 'Adnan'),
  setActiveUserName: vi.fn(),
  setForbiddenHandler: vi.fn(),
  HttpError: class HttpError extends Error {
    status: number
    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  },
}))

function wrap(ui: React.ReactElement, initialEntries = ['/']) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </ToastProvider>
    </ThemeProvider>
  )
}

describe('Persistent Owner Login & Direct Dashboard Routing', () => {
  it('renders PageHeader breadcrumbs and navigates back cleanly', () => {
    wrap(
      <Routes>
        <Route path="/" element={<div>Dashboard Home</div>} />
        <Route
          path="/stock"
          element={
            <PageHeader
              title="Stock Management"
              breadcrumbs={[{ label: 'Stock Management' }]}
              backTo="/"
            />
          }
        />
      </Routes>,
      ['/stock']
    )

    expect(screen.getByText('Stock Management', { selector: 'h1' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(screen.getByText('Dashboard Home')).toBeInTheDocument()
  })

  it('opens directly to 7-category App Menu at launch, supports single-open accordion sidebar, and navigates to Dashboard', async () => {
    window.history.pushState({}, '', '/')
    mockSession = {
      access_token: 'valid-token',
      user: { id: 'owner-1', email: 'owner@galaxymobiles.in' },
    }
    render(<App />)
    expect(await screen.findByRole('region', { name: /Galaxy POS Categories/i })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /Home Product Search/i })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /Last Used Options/i })).toBeInTheDocument()
    expect(screen.queryByText(/Sign In to Galaxy POS/i)).not.toBeInTheDocument()

    // Global search matches app options (e.g. typing "se" finds Settings & Mobile Service)
    const globalSearchInput = screen.getByPlaceholderText(/Search options, products, IMEI/i)
    fireEvent.focus(globalSearchInput)
    fireEvent.change(globalSearchInput, { target: { value: 'se' } })
    expect(await screen.findByText('Settings')).toBeInTheDocument()
    expect(screen.getAllByText('Mobile Service').length).toBeGreaterThanOrEqual(1)
    fireEvent.change(globalSearchInput, { target: { value: '' } })

    // Accordion sidebar shows category buttons collapsed initially until clicked
    const salesAccordions = screen.getAllByRole('button', { name: /Sales & Billing/i })
    expect(salesAccordions[0]).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(salesAccordions[0])
    expect(salesAccordions[0]).toHaveAttribute('aria-expanded', 'true')

    // Expanding another category collapses the previous one (only 1 open at a time)
    const custAccordions = screen.getAllByRole('button', { name: /Customers/i })
    fireEvent.click(custAccordions[0])
    expect(custAccordions[0]).toHaveAttribute('aria-expanded', 'true')
    expect(salesAccordions[0]).toHaveAttribute('aria-expanded', 'false')

    // Sidebar hide/show collapses desktop sidebar to icon-only mode and back
    const hideButtons = screen.getAllByRole('button', { name: 'Hide sidebar' })
    fireEvent.click(hideButtons[0])
    expect(screen.queryByText('Sign Out')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }))
    expect(screen.getByText('Sign Out')).toBeInTheDocument()

    // Navigate from App Menu header button to Main Dashboard
    fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }))
    expect(await screen.findByText('POS Main Dashboard', {}, { timeout: 10000 })).toBeInTheDocument()

    // PWA Install App prompt detection and cleanup on appinstalled
    const promptSpy = vi.fn(async () => {})
    const bipEvent = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: promptSpy,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    })
    window.dispatchEvent(bipEvent)
    const installBtn = await screen.findByRole('button', { name: /Install App/i })
    expect(installBtn).toBeInTheDocument()
    fireEvent.click(installBtn)
    expect(promptSpy).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('appinstalled'))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Install App/i })).not.toBeInTheDocument()
    )
  }, 15000)

  it('prompts for Owner Login when no session exists or after sign out', async () => {
    mockSession = null
    render(<App />)
    expect(await screen.findByRole('button', { name: /Sign In to Galaxy POS/i })).toBeInTheDocument()
  })
})
