import React, { Suspense, lazy, useEffect, useMemo } from 'react'
import {
  Outlet,
  Route,
  RouterProvider,
  createBrowserRouter,
  createRoutesFromElements,
  useNavigate,
} from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ShopProvider } from './context/ShopContext'
import { ThemeProvider } from './context/ThemeContext'
import { ConfirmProvider } from './context/ConfirmContext'
import { UnsavedChangesProvider } from './context/UnsavedChangesContext'
import { ToastProvider } from './context/ToastContext'
import { AppShell } from './components/AppShell'
import { PageSkeleton, PixelButton, PixelCard } from './components/ui/PixelComponents'
import { MenuPage } from './pages/MenuPage'

// Lazy-load secondary pages & auth screen for ultra-fast startup and code splitting
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
)
const NewSalePage = lazy(() =>
  import('./pages/NewSalePage').then((m) => ({ default: m.NewSalePage }))
)
const ProductSearchPage = lazy(() =>
  import('./pages/ProductSearchPage').then((m) => ({ default: m.ProductSearchPage }))
)

// Lazy-load secondary pages for ultra-fast startup and code splitting
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
)
const ProductsListPage = lazy(() =>
  import('./pages/ProductsListPage').then((m) => ({ default: m.ProductsListPage }))
)
const ProductFormPage = lazy(() =>
  import('./pages/ProductFormPage').then((m) => ({ default: m.ProductFormPage }))
)
const ProductImportExportPage = lazy(() =>
  import('./pages/ProductImportExportPage').then((m) => ({ default: m.ProductImportExportPage }))
)
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
)
const SaleInvoicePage = lazy(() =>
  import('./pages/SaleInvoicePage').then((m) => ({ default: m.SaleInvoicePage }))
)
const SalesHistoryPage = lazy(() =>
  import('./pages/SalesHistoryPage').then((m) => ({ default: m.SalesHistoryPage }))
)
const StockManagementPage = lazy(() =>
  import('./pages/StockManagementPage').then((m) => ({ default: m.StockManagementPage }))
)
const PurchasesPage = lazy(() =>
  import('./pages/PurchasesPage').then((m) => ({ default: m.PurchasesPage }))
)
const ServiceChargesPage = lazy(() =>
  import('./pages/ServiceChargesPage').then((m) => ({ default: m.ServiceChargesPage }))
)
const RepairJobsPage = lazy(() =>
  import('./pages/RepairJobsPage').then((m) => ({ default: m.RepairJobsPage }))
)
const ProfitCalculatorPage = lazy(() =>
  import('./pages/ProfitCalculatorPage').then((m) => ({ default: m.ProfitCalculatorPage }))
)
const DailyReportPage = lazy(() =>
  import('./pages/DailyReportPage').then((m) => ({ default: m.DailyReportPage }))
)
const ProfitLossPage = lazy(() =>
  import('./pages/ProfitLossPage').then((m) => ({ default: m.ProfitLossPage }))
)
const DailyCashSummaryPage = lazy(() =>
  import('./pages/DailyCashSummaryPage').then((m) => ({ default: m.DailyCashSummaryPage }))
)
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage }))
)
const SuppliersPage = lazy(() =>
  import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage }))
)
const ExpensesPage = lazy(() =>
  import('./pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage }))
)
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage }))
)
const SalesReturnsPage = lazy(() =>
  import('./pages/SalesReturnsPage').then((m) => ({ default: m.SalesReturnsPage }))
)
const ExchangeManagementPage = lazy(() =>
  import('./pages/ExchangeManagementPage').then((m) => ({ default: m.ExchangeManagementPage }))
)
const BarcodeManagementPage = lazy(() =>
  import('./pages/BarcodeManagementPage').then((m) => ({ default: m.BarcodeManagementPage }))
)
const LowStockAlertsPage = lazy(() =>
  import('./pages/LowStockAlertsPage').then((m) => ({ default: m.LowStockAlertsPage }))
)
const WarrantyTrackingPage = lazy(() =>
  import('./pages/WarrantyTrackingPage').then((m) => ({ default: m.WarrantyTrackingPage }))
)
const BackupRestorePage = lazy(() =>
  import('./pages/BackupRestorePage').then((m) => ({ default: m.BackupRestorePage }))
)
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
)

function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <PixelCard className="mx-auto max-w-md p-8 text-center space-y-4">
      <h2 className="text-2xl font-extrabold text-[var(--pixel-text)]">Page Not Found</h2>
      <p className="text-sm font-medium text-[var(--pixel-text-muted)]">
        The POS page you requested does not exist or has been moved.
      </p>
      <PixelButton onClick={() => navigate('/')}>Back to App Menu</PixelButton>
    </PixelCard>
  )
}

function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth()

  useEffect(() => {
    if (!session) return
    const prefetch = () => {
      void import('./pages/NewSalePage')
      void import('./pages/ProductFormPage')
      void import('./pages/ProductsListPage')
      void import('./pages/SalesHistoryPage')
      void import('./pages/PurchasesPage')
      void import('./pages/DashboardPage')
      void import('./pages/SaleInvoicePage')
      void import('./pages/StockManagementPage')
    }
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 1200 })
      return () => win.cancelIdleCallback?.(id)
    }
    const timer = window.setTimeout(prefetch, 400)
    return () => window.clearTimeout(timer)
  }, [session])

  if (loading) {
    return (
      <div className="w-full px-4 py-8">
        <PageSkeleton />
      </div>
    )
  }

  if (!session) {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <LoginPage />
      </Suspense>
    )
  }

  return <>{children}</>
}

function RootLayout() {
  return (
    <UnsavedChangesProvider>
      <AuthenticatedShell>
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </AuthenticatedShell>
    </UnsavedChangesProvider>
  )
}

export function App() {
  const router = useMemo(
    () =>
      createBrowserRouter(
        createRoutesFromElements(
          <Route element={<RootLayout />}>
            <Route element={<AppShell />}>
              <Route index element={<MenuPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/pos" element={<NewSalePage />} />
              <Route path="/sales/new" element={<NewSalePage />} />
              <Route path="/sales/history" element={<SalesHistoryPage />} />
              <Route path="/sales/invoice/:id" element={<SaleInvoicePage />} />
              <Route path="/products" element={<ProductsListPage />} />
              <Route path="/products/search" element={<ProductSearchPage />} />
              <Route path="/products/new" element={<ProductFormPage />} />
              <Route path="/products/import" element={<ProductImportExportPage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
              <Route path="/products/:id/edit" element={<ProductFormPage />} />
              <Route path="/stock" element={<StockManagementPage initialTab="inventory" />} />
              <Route path="/stock/adjustment" element={<StockManagementPage initialTab="inventory" mode="adjustment" />} />
              <Route path="/purchases" element={<PurchasesPage />} />
              <Route path="/customers" element={<CustomersPage />} />
              <Route path="/suppliers" element={<SuppliersPage />} />
              <Route path="/services" element={<ServiceChargesPage defaultTab="records" />} />
              <Route path="/services/rates" element={<ServiceChargesPage defaultTab="catalog" />} />
              <Route path="/services/jobs" element={<RepairJobsPage />} />
              <Route path="/expenses" element={<ExpensesPage />} />
              <Route path="/payments" element={<PaymentsPage />} />
              <Route path="/returns" element={<SalesReturnsPage />} />
              <Route path="/exchanges" element={<ExchangeManagementPage />} />
              <Route path="/barcodes" element={<BarcodeManagementPage />} />
              <Route path="/reports" element={<DailyReportPage />} />
              <Route path="/reports/daily" element={<DailyReportPage />} />
              <Route path="/reports/profit-loss" element={<ProfitLossPage />} />
              <Route path="/reports/daily-cash" element={<DailyCashSummaryPage />} />
              <Route path="/alerts/low-stock" element={<LowStockAlertsPage />} />
              <Route path="/warranty" element={<WarrantyTrackingPage />} />
              <Route path="/profit-calculator" element={<ProfitCalculatorPage />} />
              <Route path="/backup" element={<BackupRestorePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        )
      ),
    []
  )

  return (
    <ThemeProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <ShopProvider>
              <RouterProvider router={router} />
            </ShopProvider>
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </ThemeProvider>
  )
}

export default App
