import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ThemeProvider } from '../context/ThemeContext'
import { ToastProvider } from '../context/ToastContext'
import {
  clearSavedCart,
  enqueueOfflineBill,
  getQueuedOfflineBills,
  readSavedCart,
  removeQueuedOfflineBill,
  writeSavedCart,
} from '../lib/offlineQueue'

const mockProducts = [
  {
    id: 'prod-1',
    shop_id: 'shop-1',
    category_id: null,
    product_type: 'smartphone',
    name: 'Samsung Galaxy A55 5G',
    brand: 'Samsung',
    model: 'SM-A556E',
    sku: 'SAM-A55',
    barcode: '8806095512345',
    imei_number: '356789012345678',
    serial_number: 'R5CX12345',
    ram: '8GB',
    storage: '256GB',
    color: 'Navy',
    purchase_price: 31000,
    selling_price: 36999,
    quantity: 5,
    min_stock_level: 2,
    warranty_months: 12,
    warranty_notes: '1 Year Brand Warranty',
    tax_rate: 18,
    description: '',
    image_url: '',
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'prod-2',
    shop_id: 'shop-1',
    category_id: null,
    product_type: 'accessory',
    name: 'Apple 20W USB-C Adapter',
    brand: 'Apple',
    model: 'MHJE3HN',
    sku: 'APL-20W',
    barcode: '194252157008',
    imei_number: '',
    serial_number: '',
    ram: '',
    storage: '',
    color: 'White',
    purchase_price: 1200,
    selling_price: 1900,
    quantity: 1,
    min_stock_level: 3,
    warranty_months: 6,
    warranty_notes: '',
    tax_rate: 18,
    description: '',
    image_url: '',
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
]

vi.mock('../lib/api', () => ({
  OfflineError: class extends Error {},
  setUnauthorizedHandler: vi.fn(),
  apiGet: vi.fn(async () => ({})),
  apiGetWithCache: vi.fn(async (_k: string, path: string) => {
    if (path === '/api/products') return { data: { products: mockProducts }, fromCache: false }
    if (path === '/api/customers') return { data: { customers: [] }, fromCache: false }
    if (path === '/api/dashboard') {
      return {
        data: {
          metrics: {
            today_sales: 36999,
            today_product_sales: 36999,
            today_service_income: 0,
            today_profit: 5999,
            today_expenses: 0,
            total_products: 2,
            total_stock_value: 156200,
            low_stock_count: 1,
            pending_repairs: 0,
            today_transactions: 1,
          },
          recentSales: [],
          lowStockProducts: [mockProducts[1]],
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
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    session: { access_token: 'test-jwt', user: { id: 'owner-1', email: 'owner@galaxymobiles.in' } },
    user: { id: 'owner-1', email: 'owner@galaxymobiles.in' },
    loading: false,
    signIn: vi.fn(),
    signOut: vi.fn(),
  }),
}))

vi.mock('../context/ShopContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/ShopContext')>()
  return {
    ...actual,
    useShop: () => ({
      shop: {
        id: 'shop-1',
        name: 'GALAXY MOBILES',
        address: 'MG Road',
        phone: '9876543210',
        email: 'info@galaxymobiles.in',
        invoice_prefix: 'GM',
        invoice_footer: 'Thanks',
      },
      settings: [],
      health: { ok: true, configured: true },
      notifications: [],
      unreadCount: 0,
      loading: false,
      isOnline: true,
      queuedBills: [],
      syncingOffline: false,
      syncTick: 0,
      features: actual.DEFAULT_FEATURE_SETTINGS,
      dashboardWidgets: actual.DEFAULT_DASHBOARD_WIDGETS,
      isFeatureEnabled: () => true,
      refreshShop: async () => {},
      refreshNotifications: async () => {},
      markNotificationRead: async () => {},
      markAllNotificationsRead: async () => {},
      triggerSyncRefresh: () => {},
      syncQueuedBills: async () => {},
      refreshQueueState: () => {},
      getSettingValue: (_k: string, f: Record<string, unknown>) => f,
    }),
  }
})

import { ProductSearchPage } from '../pages/ProductSearchPage'
import { ProfitCalculatorPage } from '../pages/ProfitCalculatorPage'
import { DashboardPage } from '../pages/DashboardPage'
import { LoginPage } from '../pages/LoginPage'
import { MenuPage } from '../pages/MenuPage'

function wrap(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </ToastProvider>
    </ThemeProvider>
  )
}

describe('Single-Owner PWA POS Pages & Offline Queue', () => {
  it('auto-focuses ProductSearchPage bar and filters by IMEI and barcode (debounced)', async () => {
    wrap(<ProductSearchPage />)

    const searchInput = screen.getByPlaceholderText(/Search iPhone 15/i)
    await waitFor(() => expect(searchInput).toHaveFocus(), { timeout: 500 })

    expect(await screen.findByText('Samsung Galaxy A55 5G')).toBeInTheDocument()
    expect(screen.getByText('Apple 20W USB-C Adapter')).toBeInTheDocument()

    fireEvent.change(searchInput, { target: { value: '356789012345678' } })
    await waitFor(() => {
      expect(screen.getByText('Samsung Galaxy A55 5G')).toBeInTheDocument()
      expect(screen.queryByText('Apple 20W USB-C Adapter')).not.toBeInTheDocument()
    })

    fireEvent.change(searchInput, { target: { value: '194252157008' } })
    await waitFor(() => {
      expect(screen.queryByText('Samsung Galaxy A55 5G')).not.toBeInTheDocument()
      expect(screen.getByText('Apple 20W USB-C Adapter')).toBeInTheDocument()
    })
  })

  it('computes live profit breakdown in ProfitCalculatorPage', () => {
    wrap(<ProfitCalculatorPage />)

    fireEvent.change(screen.getByLabelText(/Purchase Price per Unit/i), { target: { value: '10000' } })
    fireEvent.change(screen.getByLabelText(/Selling Price per Unit/i), { target: { value: '12500' } })
    fireEvent.change(screen.getByLabelText(/Quantity/i), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(/Total Discount/i), { target: { value: '500' } })

    expect(screen.getByText('₹20,000.00')).toBeInTheDocument()
    expect(screen.getByText('₹24,500.00')).toBeInTheDocument()
    expect(screen.getByText('₹4,500.00')).toBeInTheDocument()
    expect(screen.getByText('₹2,250.00')).toBeInTheDocument()
    expect(screen.getByText('22.50%')).toBeInTheDocument()
  })

  it('renders POS Main Dashboard with live KPIs and all modules', async () => {
    wrap(<DashboardPage />)

    expect(screen.getByText('POS Main Dashboard')).toBeInTheDocument()
    expect(await screen.findByText('₹36,999.00')).toBeInTheDocument()
    expect(screen.getAllByText('New Bill / POS').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Sales Returns')).toBeInTheDocument()
    expect(screen.getByText('Warranty Tracking')).toBeInTheDocument()
  })

  it('renders owner-only LoginPage without signup, roles, or shop creation', () => {
    wrap(<LoginPage />)
    expect(screen.getByText('GALAXY MOBILES POS')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sign In to Galaxy POS/i })).toBeInTheDocument()
    expect(screen.queryByText(/Sign Up/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Create First Admin/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Staff/i)).not.toBeInTheDocument()

    const pw = screen.getByPlaceholderText(/Enter owner password/i) as HTMLInputElement
    expect(pw.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: /Show password/i }))
    expect(pw.type).toBe('text')
  })

  it('persists cart across refresh and deduplicates offline queued bills by idempotency_key', () => {
    clearSavedCart()
    writeSavedCart({ cart: [{ product: mockProducts[0], quantity: 2 }], invoiceDiscount: '100' })
    const restored = readSavedCart<{ cart: Array<{ quantity: number }>; invoiceDiscount: string }>()
    expect(restored?.cart[0].quantity).toBe(2)
    expect(restored?.invoiceDiscount).toBe('100')
    clearSavedCart()
    expect(readSavedCart()).toBeNull()

    const bill = {
      idempotency_key: 'idem-123',
      created_at: '2026-12-06T08:00:00Z',
      customer_name: 'Arun',
      customer_phone: '9999999999',
      total_amount: 1900,
      item_count: 1,
      payload: { items: [] },
    }
    enqueueOfflineBill(bill)
    enqueueOfflineBill(bill) // duplicate check
    expect(getQueuedOfflineBills().length).toBe(1)
    removeQueuedOfflineBill('idem-123')
    expect(getQueuedOfflineBills().length).toBe(0)
  })

  it('renders 7 main categories on MenuPage and expands category features on click', () => {
    wrap(<MenuPage />)

    expect(screen.getByRole('region', { name: /Galaxy POS Categories/i })).toBeInTheDocument()
    expect(screen.getByText('Sales & Billing')).toBeInTheDocument()
    expect(screen.getByText('Products & Inventory')).toBeInTheDocument()
    expect(screen.getByText('Purchase Management')).toBeInTheDocument()
    expect(screen.getByText('Customers')).toBeInTheDocument()
    expect(screen.getByText('Service & Repairs')).toBeInTheDocument()
    expect(screen.getByText('Finance & Reports')).toBeInTheDocument()
    expect(screen.getByText('System & Settings')).toBeInTheDocument()

    // Individual cards are not shown initially until clicking a category
    expect(screen.queryByText('New Bill / POS')).not.toBeInTheDocument()

    // Click Sales & Billing category to view its sub-features
    fireEvent.click(screen.getByText('Sales & Billing'))
    expect(screen.getByText('New Bill / POS')).toBeInTheDocument()
    expect(screen.getByText('Sales History')).toBeInTheDocument()
    expect(screen.getByText('Payments')).toBeInTheDocument()
  })
})
