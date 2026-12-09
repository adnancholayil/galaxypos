import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from '../context/ThemeContext'
import { ConfirmProvider } from '../context/ConfirmContext'
import { UnsavedChangesProvider } from '../context/UnsavedChangesContext'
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
  apiDownload: vi.fn(),
  getActiveUserName: vi.fn(() => ''),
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

const mockSignIn = vi.fn(async () => {})
const mockUpdateUserName = vi.fn(async () => {})

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    session: { access_token: 'test-jwt', user: { id: 'owner-1', email: 'owner@galaxymobiles.in' } },
    user: { id: 'owner-1', email: 'owner@galaxymobiles.in' },
    userName: 'Adnan',
    loading: false,
    signIn: mockSignIn,
    signOut: vi.fn(),
    updateUserName: mockUpdateUserName,
    updateAccount: vi.fn(async () => ({ emailConfirmationPending: false })),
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
      accessError: null,
      notifications: [],
      unreadCount: 0,
      loading: false,
      isOnline: true,
      queuedBills: [],
      syncingOffline: false,
      syncTick: 0,
      features: actual.DEFAULT_FEATURE_SETTINGS,
      dashboardWidgets: actual.DEFAULT_DASHBOARD_WIDGETS,
      productFields: actual.DEFAULT_PRODUCT_FIELDS,
      weeklyBackup: actual.DEFAULT_WEEKLY_BACKUP,
      isFeatureEnabled: () => true,
      isFieldEnabled: () => true,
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
import { ProductFormPage } from '../pages/ProductFormPage'
import { ProductDetailPage } from '../pages/ProductDetailPage'
import { ProductsListPage } from '../pages/ProductsListPage'
import { StockManagementPage } from '../pages/StockManagementPage'
import { BarcodeManagementPage } from '../pages/BarcodeManagementPage'
import { SettingsPage } from '../pages/SettingsPage'
import { HomeOrdersSection } from '../components/HomeOrdersSection'
import { BarcodeScannerModal } from '../components/BarcodeScannerModal'
import { NewSalePage } from '../pages/NewSalePage'
import { SalesHistoryPage } from '../pages/SalesHistoryPage'
import { SaleInvoicePage } from '../pages/SaleInvoicePage'
import { PixelSelect } from '../components/ui/PixelComponents'
import { apiGet, apiGetWithCache, apiPatch, apiPost } from '../lib/api'

function wrap(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <ConfirmProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </ConfirmProvider>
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
    expect(screen.getAllByText('₹4,500.00').length).toBeGreaterThanOrEqual(1)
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

  it('renders owner-only LoginPage without signup, roles, or shop creation', async () => {
    mockSignIn.mockClear()
    wrap(<LoginPage />)
    expect(screen.getByText('GALAXY MOBILES POS')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sign In to Galaxy POS/i })).toBeInTheDocument()
    expect(screen.queryByText(/Sign Up/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Create First Admin/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Staff/i)).not.toBeInTheDocument()

    const nameInput = screen.getByLabelText(/Your Name/i) as HTMLInputElement
    const emailInput = screen.getByLabelText(/Owner Email/i) as HTMLInputElement
    const pw = screen.getByPlaceholderText(/Enter owner password/i) as HTMLInputElement
    expect(pw.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: /Show password/i }))
    expect(pw.type).toBe('text')

    fireEvent.change(nameInput, { target: { value: 'Salman' } })
    fireEvent.change(emailInput, { target: { value: 'owner@galaxymobiles.in' } })
    fireEvent.change(pw, { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: /Sign In to Galaxy POS/i }))

    await waitFor(() => {
      expect(mockSignIn).toHaveBeenCalledWith('owner@galaxymobiles.in', 'secret123', 'Salman')
    })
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

  it('creates, edits, lists, and renders details for products including category, warranty, description, and image URL', async () => {
    const mockCats = [{ id: 'cat-1', shop_id: 'shop-1', name: 'Smartphones', description: '', created_at: '2026-12-01T00:00:00Z' }]
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/categories') return { categories: mockCats }
      if (path === '/api/suppliers') return { suppliers: [] }
      if (path === '/api/locations') return { locations: [] }
      if (path === '/api/products/prod-1') {
        return {
          product: {
            ...mockProducts[0],
            category_id: 'cat-1',
            description: 'Flagship water resistant phone',
            image_url: 'https://example.com/a55.png',
          },
          variants: [],
          imeis: [],
          locationStock: [],
          salesHistory: [],
          purchaseHistory: [],
          movements: [],
        }
      }
      return {}
    })
    vi.mocked(apiPost).mockResolvedValueOnce({ product: { ...mockProducts[0], id: 'prod-new' } })
    vi.mocked(apiPatch).mockResolvedValueOnce({ product: mockProducts[0] })

    // 1. Create Product with category, warranty, description, image URL
    const { unmount } = render(
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <MemoryRouter initialEntries={['/products/new']}>
              <Routes>
                <Route path="/products/new" element={<ProductFormPage />} />
                <Route path="/products/:id" element={<div>Created Detail Route</div>} />
              </Routes>
            </MemoryRouter>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    )

    expect(await screen.findByText('Smartphones')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Product Name \*/i), { target: { value: 'Galaxy S24' } })
    fireEvent.change(screen.getByLabelText(/Product SKU \*/i), { target: { value: 'SAM-S24' } })
    fireEvent.change(screen.getByLabelText(/Purchase Price/i), { target: { value: '60000' } })
    fireEvent.change(screen.getByLabelText(/Selling Price/i), { target: { value: '74999' } })
    fireEvent.change(screen.getByLabelText(/Warranty Period \(Months\)/i), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText(/Warranty Terms \/ Notes/i), { target: { value: '1 Year Brand Warranty' } })
    fireEvent.change(screen.getByLabelText(/Product Image URL/i), { target: { value: 'https://example.com/s24.png' } })
    fireEvent.change(screen.getByLabelText(/Product Description \/ Notes/i), { target: { value: 'Sealed Indian unit' } })
    fireEvent.click(screen.getByRole('button', { name: /Create Product/i }))
    expect(await screen.findByText('Add New Product?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Confirm Add/i }))

    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith(
        '/api/products',
        expect.objectContaining({
          name: 'Galaxy S24',
          sku: 'SAM-S24',
          category_id: 'cat-1',
          warranty_months: 12,
          warranty_notes: '1 Year Brand Warranty',
          image_url: 'https://example.com/s24.png',
          description: 'Sealed Indian unit',
        })
      )
    )
    expect(await screen.findByText('Created Detail Route')).toBeInTheDocument()
    unmount()

    // 2. Edit Product
    const editRender = render(
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <MemoryRouter initialEntries={['/products/prod-1/edit']}>
              <Routes>
                <Route path="/products/:id/edit" element={<ProductFormPage />} />
                <Route path="/products/:id" element={<div>Updated Detail Route</div>} />
              </Routes>
            </MemoryRouter>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    )
    expect(await screen.findByDisplayValue('Samsung Galaxy A55 5G')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Warranty Terms \/ Notes/i), { target: { value: 'Updated 24M Warranty' } })
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }))
    expect(await screen.findByText('Save Product Changes?')).toBeInTheDocument()
    const saveBtns = screen.getAllByRole('button', { name: /Save Changes/i })
    fireEvent.click(saveBtns[saveBtns.length - 1])
    await waitFor(() =>
      expect(apiPatch).toHaveBeenCalledWith(
        '/api/products/prod-1',
        expect.objectContaining({ warranty_notes: 'Updated 24M Warranty' })
      )
    )
    editRender.unmount()

    // 3. Product Listing & Detail View after refresh
    const listRender = render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/products']}>
            <ProductsListPage />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    )
    expect(await screen.findAllByText('Samsung Galaxy A55 5G')).not.toHaveLength(0)
    listRender.unmount()

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/products/prod-1']}>
            <Routes>
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    )
    expect(await screen.findByText('12 Months Warranty')).toBeInTheDocument()
    expect(screen.getByText('Flagship water resistant phone')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Samsung Galaxy A55 5G' })).toHaveAttribute('src', 'https://example.com/a55.png')
  })

  it('keeps StockManagementPage inventory visible even when /api/stock/movements fails', async () => {
    vi.mocked(apiGetWithCache).mockImplementation(async (_k: string, path: string) => {
      if (path === '/api/products') return { data: { products: mockProducts }, fromCache: false }
      if (path === '/api/stock/movements') throw new Error('movements query failed')
      return { data: {}, fromCache: false }
    })

    wrap(<StockManagementPage initialTab="inventory" />)
    expect(await screen.findAllByText('Samsung Galaxy A55 5G')).not.toHaveLength(0)
    expect(screen.getAllByText('Apple 20W USB-C Adapter')).not.toHaveLength(0)
  })

  it('manages pending orders and moves ordered items into 7-day Order History', async () => {
    vi.mocked(apiGetWithCache).mockImplementation(async (_k: string, path: string) => {
      if (path === '/api/orders') {
        return {
          data: {
            orders: [
              {
                id: 'ord-1',
                shop_id: 'shop-1',
                item_name: 'iPhone 15 OLED Display',
                customer_name: 'Riyas',
                customer_phone: '9876543210',
                quantity: 1,
                notes: 'Black frame',
                created_by_name: 'Adnan',
                status: 'pending',
                ordered_at: null,
                created_at: '2026-12-08T09:00:00Z',
                updated_at: '2026-12-08T09:00:00Z',
              },
            ],
            history: [],
          },
          fromCache: false,
        }
      }
      return { data: {}, fromCache: false }
    })
    vi.mocked(apiPatch).mockResolvedValueOnce({
      order: {
        id: 'ord-1',
        shop_id: 'shop-1',
        item_name: 'iPhone 15 OLED Display',
        customer_name: 'Riyas',
        customer_phone: '9876543210',
        quantity: 1,
        notes: 'Black frame',
        created_by_name: 'Adnan',
        status: 'ordered',
        ordered_at: '2026-12-08T10:00:00Z',
        created_at: '2026-12-08T09:00:00Z',
        updated_at: '2026-12-08T10:00:00Z',
      },
    })

    wrap(<HomeOrdersSection />)
    expect(await screen.findByText('iPhone 15 OLED Display')).toBeInTheDocument()
    expect(screen.getByText(/By Adnan/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Ordered/i }))
    expect(await screen.findByText('Mark Order as Ordered?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }))
    expect(apiPatch).not.toHaveBeenCalledWith('/api/orders/ord-1', { status: 'ordered' })

    fireEvent.click(screen.getByRole('button', { name: /Ordered/i }))
    expect(await screen.findByText('Mark Order as Ordered?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Mark Ordered/i }))

    await waitFor(() => {
      expect(apiPatch).toHaveBeenCalledWith('/api/orders/ord-1', { status: 'ordered' })
      expect(screen.getByText(/Order History — Last 7 Days \(1\)/i)).toBeInTheDocument()
    })
  })

  it('copies uncompleted order product names as a numbered list in HomeOrdersSection', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    })

    vi.mocked(apiGetWithCache).mockImplementation(async (key: string) => {
      if (key === 'shop_orders') {
        return {
          data: {
            orders: [
              {
                id: 'ord-1',
                shop_id: 'shop-1',
                item_name: 'iPhone 15 OLED Display',
                customer_name: 'Riyas',
                customer_phone: '',
                quantity: 1,
                notes: '',
                status: 'pending',
                ordered_at: null,
                created_at: '2026-12-08T09:00:00Z',
                updated_at: '2026-12-08T09:00:00Z',
              },
              {
                id: 'ord-2',
                shop_id: 'shop-1',
                item_name: 'Samsung A55 Silicone Case',
                customer_name: '',
                customer_phone: '',
                quantity: 2,
                notes: '',
                status: 'pending',
                ordered_at: null,
                created_at: '2026-12-08T09:30:00Z',
                updated_at: '2026-12-08T09:30:00Z',
              },
            ],
            history: [
              {
                id: 'ord-3',
                shop_id: 'shop-1',
                item_name: 'Redmi 13C Battery',
                customer_name: '',
                customer_phone: '',
                quantity: 1,
                notes: '',
                status: 'ordered',
                ordered_at: '2026-12-08T08:00:00Z',
                created_at: '2026-12-08T07:00:00Z',
                updated_at: '2026-12-08T08:00:00Z',
              },
            ],
          },
          fromCache: false,
        }
      }
      return { data: {}, fromCache: false }
    })

    wrap(<HomeOrdersSection />)
    expect(await screen.findByText('iPhone 15 OLED Display')).toBeInTheDocument()

    const copyBtn = screen.getByRole('button', { name: /Copy List/i })
    fireEvent.click(copyBtn)

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        '1. iPhone 15 OLED Display\n2. Samsung A55 Silicone Case'
      )
    })
  })

  it('generates valid EAN-13 barcode and renders vector SVG labels on BarcodeManagementPage', async () => {
    vi.mocked(apiGetWithCache).mockImplementation(async (_k: string, path: string) => {
      if (path === '/api/products') return { data: { products: mockProducts }, fromCache: false }
      return { data: {}, fromCache: false }
    })
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/products') return { products: mockProducts }
      return {}
    })

    wrap(<BarcodeManagementPage />)
    const prodLabels = await screen.findAllByText('Samsung Galaxy A55 5G')
    expect(prodLabels.length).toBeGreaterThan(0)

    const genButtons = screen.getAllByRole('button', { name: /Generate/i })
    fireEvent.click(genButtons[0])

    const barcodes = screen.getAllByPlaceholderText(/Enter or generate EAN-13 barcode/i) as HTMLInputElement[]
    const code = barcodes[0].value
    expect(code).toMatch(/^\d{13}$/)
    // Verify EAN-13 check digit mod-10 validity
    const sum = code
      .slice(0, 12)
      .split('')
      .reduce((acc, d, idx) => acc + Number(d) * (idx % 2 === 0 ? 1 : 3), 0)
    const expectedCheck = (10 - (sum % 10)) % 10
    expect(Number(code[12])).toBe(expectedCheck)

    const checkboxes = screen.getAllByRole('checkbox')
    fireEvent.click(checkboxes[0])
    expect(await screen.findByText('Label Print Preview')).toBeInTheDocument()
  })

  it('switches dynamic product fields based on selected product type', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/categories') return { categories: [] }
      if (path === '/api/suppliers') return { suppliers: [] }
      if (path === '/api/locations') return { locations: [] }
      if (path === '/api/catalog-options') return { options: [] }
      return {}
    })

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/products/new']}>
            <Routes>
              <Route path="/products/new" element={<ProductFormPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    )

    expect(await screen.findByLabelText(/IMEI Number/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^RAM$/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Product Type \*/i), { target: { value: 'accessory' } })
    expect(screen.queryByLabelText(/IMEI Number/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^RAM$/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Accessory Subcategory \/ Type/i)).toBeInTheDocument()
  })

  it('blocks Clear Data confirm button for 3 seconds before executing /api/shop/clear-data', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/categories') return { categories: [] }
      if (path === '/api/catalog-options') return { options: [] }
      return {}
    })
    vi.mocked(apiPost).mockResolvedValueOnce({
      cleared: true,
      scope: 'transactions',
      deletedTables: ['sales', 'payments'],
    })

    wrap(<SettingsPage />)
    expect(await screen.findByText(/Danger Zone — Clear Shop Data/i)).toBeInTheDocument()

    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: /Clear Transactions & Logs/i }))
      const lockedBtn = screen.getByRole('button', { name: /Confirm Locked \(3s\)/i })
      expect(lockedBtn).toBeDisabled()

      await React.act(async () => {
        vi.advanceTimersByTime(3100)
      })
    } finally {
      vi.useRealTimers()
    }

    const unlockedBtn = screen.getByRole('button', { name: /Confirm Clear Transactions/i })
    expect(unlockedBtn).not.toBeDisabled()
    fireEvent.click(unlockedBtn)

    await waitFor(() => {
      expect(apiPost).toHaveBeenCalledWith('/api/shop/clear-data', { scope: 'transactions' })
    })
  })

  it('toggles Show Creator Name ON/OFF in SettingsPage and persists to /api/shop', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/categories') return { categories: [] }
      if (path === '/api/catalog-options') return { options: [] }
      return {}
    })
    vi.mocked(apiPatch).mockResolvedValueOnce({ shop: { id: 'shop-1', name: 'GALAXY MOBILES' } })

    wrap(<SettingsPage />)
    const toggleSwitch = await screen.findByRole('switch', { name: /Show Creator Name: ON/i })
    fireEvent.click(toggleSwitch)

    expect(await screen.findByText('Turn OFF Creator Name Display?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Turn OFF$/i }))

    await waitFor(() => {
      expect(apiPatch).toHaveBeenCalledWith('/api/shop', {
        settingsUpdates: {
          features: expect.objectContaining({ show_creator_name: false }),
        },
      })
    })
  })

  it('configures Weekly Backup datasets and saves weekly_backup settings in SettingsPage', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/categories') return { categories: [{ id: 'cat-1', name: 'Smartphones', description: '', shop_id: 'shop-1', created_at: '', updated_at: '' }] }
      if (path === '/api/catalog-options') return { options: [] }
      return {}
    })
    vi.mocked(apiPatch).mockResolvedValueOnce({ shop: { id: 'shop-1', name: 'GALAXY MOBILES' } })

    wrap(<SettingsPage />)
    expect(await screen.findByText(/Weekly Backup & Google Sheets Export/i)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText(/Weekly Repair Jobs/i))
    fireEvent.click(screen.getByLabelText(/Auto-Sync Sun 11:30 PM/i))
    fireEvent.click(screen.getByRole('button', { name: /Save Weekly Settings/i }))

    expect(await screen.findByText('Save Weekly Backup Settings?')).toBeInTheDocument()
    const confirmBtns = screen.getAllByRole('button', { name: /^Save Weekly Settings$/i })
    fireEvent.click(confirmBtns[confirmBtns.length - 1])

    await waitFor(() => {
      expect(apiPatch).toHaveBeenCalledWith('/api/shop', {
        settingsUpdates: {
          weekly_backup: expect.objectContaining({
            auto_sync_google_sheet: false,
            datasets: expect.arrayContaining(['sales', 'repair_jobs']),
          }),
        },
      })
    })
  })

  it('supports manual barcode fallback and Scan Photo controls in BarcodeScannerModal', async () => {
    const onDetected = vi.fn()
    const onClose = vi.fn()

    wrap(
      <BarcodeScannerModal
        open={true}
        onDetected={onDetected}
        onClose={onClose}
        title="Scan Test Barcode"
      />
    )

    expect(await screen.findByText(/Camera access requires HTTPS or a supported browser/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Scan Photo/i })).toBeInTheDocument()

    const input = screen.getByPlaceholderText(/Type or paste barcode number/i)
    fireEvent.change(input, { target: { value: '  8806095512345  ' } })
    fireEvent.click(screen.getByRole('button', { name: /Use Barcode/i }))

    expect(onDetected).toHaveBeenCalledWith('8806095512345')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('warns before leaving ProductFormPage when unsaved product details are entered', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/categories') return { categories: [{ id: 'cat-1', name: 'Smartphones' }] }
      if (path === '/api/suppliers') return { suppliers: [] }
      if (path === '/api/locations') return { locations: [] }
      if (path === '/api/catalog-options') return { options: [] }
      return {}
    })

    render(
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <MemoryRouter initialEntries={['/products/new']}>
              <UnsavedChangesProvider>
                <Routes>
                  <Route path="/products/new" element={<ProductFormPage />} />
                  <Route path="/products" element={<div>Products Catalog Page</div>} />
                </Routes>
              </UnsavedChangesProvider>
            </MemoryRouter>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    )

    const nameInput = await screen.findByPlaceholderText(/e\.g\. Samsung Galaxy A55 5G/i)
    fireEvent.change(nameInput, { target: { value: 'OnePlus 13R 5G' } })

    // Try navigating back -> triggers warning confirmation modal
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(await screen.findByText('Discard New Product?')).toBeInTheDocument()

    // Click "Stay Here" -> stays on form with typed name preserved
    fireEvent.click(screen.getByRole('button', { name: /Stay Here/i }))
    await waitFor(() => {
      expect(screen.queryByText('Discard New Product?')).not.toBeInTheDocument()
    })
    expect((screen.getByPlaceholderText(/e\.g\. Samsung Galaxy A55 5G/i) as HTMLInputElement).value).toBe(
      'OnePlus 13R 5G'
    )

    // Try leaving again -> click "Leave Page" -> navigates cleanly
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(await screen.findByText('Discard New Product?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Leave Page/i }))
    expect(await screen.findByText('Products Catalog Page')).toBeInTheDocument()
  })

  it('warns before leaving NewSalePage when bill has customer details or cart items', async () => {
    clearSavedCart()
    vi.mocked(apiGetWithCache).mockImplementation(async (key: string) => {
      if (key === 'products') return { data: { products: mockProducts }, fromCache: false }
      if (key === 'customers') return { data: { customers: [] }, fromCache: false }
      return { data: {}, fromCache: false }
    })
    vi.mocked(apiGet).mockResolvedValue({ imeis: [] })

    render(
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <MemoryRouter initialEntries={['/pos']}>
              <UnsavedChangesProvider>
                <Routes>
                  <Route path="/pos" element={<NewSalePage />} />
                  <Route path="/" element={<div>Home App Menu</div>} />
                </Routes>
              </UnsavedChangesProvider>
            </MemoryRouter>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    )

    // Top product cards are hidden by default until toggled
    expect(screen.queryByRole('button', { name: /Show Cards/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Show Cards/i }))

    const productBtn = await screen.findByText('Apple 20W USB-C Adapter')
    fireEvent.click(productBtn)

    // Default payment method is cash
    const paymentSelect = screen.getByLabelText(/^Method$/i) as HTMLSelectElement
    expect(paymentSelect.value).toBe('cash')

    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(await screen.findByText('Leave Billing Screen?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Stay Here/i }))
    await waitFor(() => {
      expect(screen.queryByText('Leave Billing Screen?')).not.toBeInTheDocument()
    })
    expect(screen.getByLabelText('Unit price for Apple 20W USB-C Adapter')).toBeInTheDocument()

    clearSavedCart()
  })

  it('renders PixelSelect as a searchable dropdown that filters options', async () => {
    const handleChange = vi.fn()
    wrap(
      <PixelSelect label="Select Brand" value="apple" onChange={(e) => handleChange(e.target.value)}>
        <option value="apple">Apple</option>
        <option value="samsung">Samsung</option>
        <option value="oneplus">OnePlus</option>
      </PixelSelect>
    )

    fireEvent.click(screen.getByRole('button', { name: /Apple/i }))
    const filterInput = await screen.findByPlaceholderText(/Search option/i)
    fireEvent.change(filterInput, { target: { value: 'sam' } })

    expect(screen.getByRole('button', { name: /^Samsung$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^OnePlus$/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Samsung$/i }))
    expect(handleChange).toHaveBeenCalledWith('samsung')
  })

  it('allows editing an invoice in SalesHistoryPage and calls PATCH /api/sales/:id', async () => {
    const sampleSale = {
      id: 'sale-100',
      shop_id: 'shop-1',
      customer_id: null,
      invoice_number: 'GM-1001',
      customer_name: 'Ramesh',
      customer_phone: '9876543210',
      subtotal: 1000,
      discount: 0,
      tax_amount: 0,
      total_amount: 1000,
      total_cost: 700,
      gross_profit: 300,
      paid_amount: 1000,
      balance_due: 0,
      payment_method: 'cash',
      payment_status: 'paid',
      status: 'completed',
      notes: 'First bill',
      sale_date: '2026-12-08T10:00:00Z',
      created_at: '2026-12-08T10:00:00Z',
    }
    vi.mocked(apiGetWithCache).mockImplementation(async (key: string) => {
      if (key.startsWith('sales_')) return { data: { sales: [sampleSale] }, fromCache: false }
      if (key === 'customers') return { data: { customers: [] }, fromCache: false }
      return { data: {}, fromCache: false }
    })
    vi.mocked(apiPatch).mockResolvedValueOnce({ sale: { ...sampleSale, discount: 100, total_amount: 900 } })

    wrap(<SalesHistoryPage />)
    expect(await screen.findByText('GM-1001')).toBeInTheDocument()

    fireEvent.click(screen.getByTitle('Edit Sale'))
    expect(await screen.findByText(/Edit Sale: GM-1001/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Discount \(₹\)/i), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText(/Paid Amount \(₹\)/i), { target: { value: '900' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save Changes$/i }))

    expect(await screen.findByText('Save Sale Changes?')).toBeInTheDocument()
    const confirmBtns = screen.getAllByRole('button', { name: /^Save Changes$/i })
    fireEvent.click(confirmBtns[confirmBtns.length - 1])

    await waitFor(() => {
      expect(apiPatch).toHaveBeenCalledWith(
        '/api/sales/sale-100',
        expect.objectContaining({
          discount: 100,
          customer_name: 'Ramesh',
        })
      )
    })
  })

  it('uses explicit white thermal receipt styling and PDF WhatsApp button on SaleInvoicePage', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      sale: {
        id: 'sale-200',
        shop_id: 'shop-1',
        customer_id: null,
        invoice_number: 'GM-2001',
        customer_name: 'Suresh',
        customer_phone: '9988776655',
        subtotal: 500,
        discount: 0,
        tax_amount: 0,
        total_amount: 500,
        total_cost: 300,
        gross_profit: 200,
        paid_amount: 500,
        balance_due: 0,
        payment_method: 'cash',
        payment_status: 'paid',
        status: 'completed',
        notes: '',
        sale_date: '2026-12-08T10:00:00Z',
        created_at: '2026-12-08T10:00:00Z',
      },
      items: [
        {
          id: 'item-1',
          sale_id: 'sale-200',
          shop_id: 'shop-1',
          product_id: 'prod-2',
          product_name: 'Apple 20W USB-C Adapter',
          sku: 'APL-20W',
          quantity: 1,
          unit_price: 500,
          cost_price: 300,
          discount: 0,
          tax_rate: 0,
          line_total: 500,
          warranty_months: 6,
          created_at: '2026-12-08T10:00:00Z',
        },
      ],
      payments: [],
    })

    render(
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <MemoryRouter initialEntries={['/sales/invoice/sale-200']}>
              <Routes>
                <Route path="/sales/invoice/:id" element={<SaleInvoicePage />} />
              </Routes>
            </MemoryRouter>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    )

    expect((await screen.findAllByText(/GM-2001/i)).length).toBeGreaterThan(0)
    const shareBtn = screen.getByRole('button', { name: /^WhatsApp$/i })
    expect(shareBtn).toBeInTheDocument()

    // Switch to 80mm thermal layout and ensure white paper wrapper has explicit thermal-receipt class
    fireEvent.click(screen.getByRole('button', { name: /80mm Thermal/i }))
    const receipt = document.querySelector('.thermal-receipt')
    expect(receipt).not.toBeNull()
    expect(receipt?.className).toContain('bg-white')
  })
})
