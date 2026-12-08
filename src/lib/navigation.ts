import React from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Barcode,
  Calculator,
  CreditCard,
  DatabaseBackup,
  FileText,
  History,
  Package,
  PackagePlus,
  Receipt,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  Truck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
} from 'lucide-react'
import type { FeatureSettings } from '../types/database'

export interface PosNavItem {
  label: string
  to: string
  icon: React.ComponentType<{ className?: string }>
  description: string
  feature?: keyof FeatureSettings
  matchPrefixes?: string[]
}

export interface PosNavCategory {
  id: string
  title: string
  subtitle: string
  icon: React.ComponentType<{ className?: string }>
  items: PosNavItem[]
}

export const POS_NAV_CATEGORIES: PosNavCategory[] = [
  {
    id: 'sales',
    title: 'Sales & Billing',
    subtitle: 'Quick POS, invoices, returns, exchanges & receipts',
    icon: ShoppingCart,
    items: [
      {
        label: 'New Bill / POS',
        to: '/pos',
        icon: ShoppingCart,
        description: 'Create retail bills, split payments & invoices',
        matchPrefixes: ['/pos', '/sales/new'],
      },
      {
        label: 'Sales History',
        to: '/sales/history',
        icon: History,
        description: 'View past invoices, print or share PDFs',
        matchPrefixes: ['/sales/history', '/sales/invoice'],
      },
      {
        label: 'Sales Returns',
        to: '/returns',
        icon: RotateCcw,
        description: 'Process returned products and refunds',
        feature: 'sales_returns',
      },
      {
        label: 'Exchanges',
        to: '/exchanges',
        icon: ArrowLeftRight,
        description: 'Swap customer items with balance adjustment',
        feature: 'product_exchange',
      },
      {
        label: 'Payments',
        to: '/payments',
        icon: CreditCard,
        description: 'Cash, UPI, card and bank payment ledger',
      },
    ],
  },
  {
    id: 'products',
    title: 'Products & Inventory',
    subtitle: 'Catalog, stock levels, adjustments, barcodes & alerts',
    icon: Package,
    items: [
      {
        label: 'Product Search',
        to: '/products/search',
        icon: Search,
        description: 'Fast search by name, model, SKU, barcode or IMEI',
      },
      {
        label: 'Product Management',
        to: '/products',
        icon: Package,
        description: 'Catalog list, variants, prices & bulk import/export',
        matchPrefixes: ['/products'],
      },
      {
        label: 'Add New Product',
        to: '/products/new',
        icon: PackagePlus,
        description: 'Add smartphones, accessories or spare parts',
      },
      {
        label: 'Stock Management',
        to: '/stock',
        icon: Warehouse,
        description: 'Locations, stock transfers, IMEIs & movements',
      },
      {
        label: 'Stock Adjustment',
        to: '/stock/adjustment',
        icon: SlidersHorizontal,
        description: 'Adjust stock quantity with mandatory reason',
      },
      {
        label: 'Barcode Management',
        to: '/barcodes',
        icon: Barcode,
        description: 'Assign barcodes and print sticker labels',
        feature: 'barcode_scanner',
      },
      {
        label: 'Low Stock',
        to: '/alerts/low-stock',
        icon: AlertTriangle,
        description: 'Out-of-stock & reorder threshold alerts',
        feature: 'low_stock_alerts',
      },
    ],
  },
  {
    id: 'purchases',
    title: 'Purchase Management',
    subtitle: 'Stock purchases and supplier accounts',
    icon: ShoppingBag,
    items: [
      {
        label: 'Purchases',
        to: '/purchases',
        icon: ShoppingBag,
        description: 'Record supplier invoices & restock inventory',
      },
      {
        label: 'Suppliers',
        to: '/suppliers',
        icon: Truck,
        description: 'Distributors, GSTIN & supplier balance dues',
        feature: 'supplier_management',
      },
    ],
  },
  {
    id: 'customers',
    title: 'Customers',
    subtitle: 'Customer directory, purchase ledgers & dues',
    icon: Users,
    items: [
      {
        label: 'Customer Management',
        to: '/customers',
        icon: Users,
        description: 'Profiles, purchase history, warranties & dues',
      },
    ],
  },
  {
    id: 'services',
    title: 'Service & Repairs',
    subtitle: 'Repair intake, job board, rate card & warranty',
    icon: Wrench,
    items: [
      {
        label: 'Mobile Service',
        to: '/services',
        icon: Wrench,
        description: 'Register repair tickets & service bills',
        feature: 'repair_management',
      },
      {
        label: 'Service Rates',
        to: '/services/rates',
        icon: ShieldCheck,
        description: 'Manage repair rate cards, parts & labour cost',
        feature: 'repair_management',
      },
      {
        label: 'Repair Jobs',
        to: '/services/jobs',
        icon: Smartphone,
        description: 'Track technician progress & delivery status',
        feature: 'repair_management',
      },
      {
        label: 'Warranty',
        to: '/warranty',
        icon: ShieldCheck,
        description: 'Track product & IMEI warranty coverage',
        feature: 'warranty_tracking',
      },
    ],
  },
  {
    id: 'finance',
    title: 'Finance & Reports',
    subtitle: 'Expenses, cash closing, P&L & business analytics',
    icon: BarChart3,
    items: [
      {
        label: 'Expenses',
        to: '/expenses',
        icon: Receipt,
        description: 'Shop rent, bills & daily operating costs',
        feature: 'expense_management',
      },
      {
        label: 'Daily Cash',
        to: '/reports/daily-cash',
        icon: Wallet,
        description: 'Opening cash, drawer count & EOD closing',
        feature: 'daily_cash_closing',
      },
      {
        label: 'Profit & Loss',
        to: '/reports/profit-loss',
        icon: BarChart3,
        description: 'Retail COGS, service profit & net P&L',
        feature: 'profit_reports',
      },
      {
        label: 'Profit Calculator',
        to: '/profit-calculator',
        icon: Calculator,
        description: 'Quick margin & unit profit estimator',
        feature: 'profit_reports',
      },
      {
        label: 'Reports',
        to: '/reports',
        icon: FileText,
        description: 'Sales, category & location analytics reports',
      },
    ],
  },
  {
    id: 'system',
    title: 'System & Settings',
    subtitle: 'Shop preferences, feature toggles & backups',
    icon: Settings,
    items: [
      {
        label: 'Settings',
        to: '/settings',
        icon: Settings,
        description: 'Shop profile, invoice setup & module toggles',
      },
      {
        label: 'Backup',
        to: '/backup',
        icon: DatabaseBackup,
        description: 'Full JSON backup, restore & Excel exports',
        feature: 'backup_restore',
      },
    ],
  },
]

export function isItemActive(pathname: string, item: PosNavItem): boolean {
  if (pathname === item.to) return true
  if (item.to === '/products') {
    return (
      pathname.startsWith('/products/') &&
      pathname !== '/products/search' &&
      pathname !== '/products/new'
    )
  }
  if (item.matchPrefixes) {
    return item.matchPrefixes.some((prefix) =>
      prefix === '/products' ? false : pathname.startsWith(prefix)
    )
  }
  return false
}

export function findCategoryIdForPath(pathname: string): string | null {
  for (const cat of POS_NAV_CATEGORIES) {
    if (cat.items.some((item) => isItemActive(pathname, item))) {
      return cat.id
    }
  }
  return null
}

const RECENT_OPTIONS_KEY = 'gm_recent_options_v1'
const DEFAULT_RECENT_PATHS = ['/stock', '/services', '/sales/history', '/customers']

export interface NavSearchMatch extends PosNavItem {
  categoryTitle: string
}

export function getAllNavItems(): NavSearchMatch[] {
  return POS_NAV_CATEGORIES.flatMap((cat) =>
    cat.items.map((item) => ({ ...item, categoryTitle: cat.title }))
  )
}

export function searchNavOptions(
  query: string,
  isFeatureEnabled: (feature: keyof FeatureSettings) => boolean
): NavSearchMatch[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  const scoreItem = (item: NavSearchMatch): number => {
    const label = item.label.toLowerCase()
    if (label.startsWith(q)) return 4
    if (label.includes(q)) return 3
    if (item.categoryTitle.toLowerCase().includes(q)) return 2
    if (item.description.toLowerCase().includes(q) || item.to.toLowerCase().includes(q)) return 1
    return 0
  }

  return getAllNavItems()
    .filter((item) => !item.feature || isFeatureEnabled(item.feature))
    .map((item) => ({ item, score: scoreItem(item) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
    .slice(0, 8)
}

export function recordRecentOption(pathname: string): void {
  if (!pathname || pathname === '/') return
  const all = getAllNavItems()
  const matched =
    all.find((item) => item.to === pathname) ||
    all.find((item) => isItemActive(pathname, item))
  if (!matched) return

  try {
    const raw = localStorage.getItem(RECENT_OPTIONS_KEY)
    const existing: string[] = raw ? (JSON.parse(raw) as string[]) : []
    const next = [matched.to, ...existing.filter((p) => p !== matched.to)].slice(0, 6)
    localStorage.setItem(RECENT_OPTIONS_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
}

export function getRecentOptions(
  isFeatureEnabled: (feature: keyof FeatureSettings) => boolean,
  limit = 2
): NavSearchMatch[] {
  const enabled = getAllNavItems().filter((item) => !item.feature || isFeatureEnabled(item.feature))
  let storedPaths: string[] = []
  try {
    const raw = localStorage.getItem(RECENT_OPTIONS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) storedPaths = parsed.filter((p): p is string => typeof p === 'string')
  } catch {
    storedPaths = []
  }

  const picked: NavSearchMatch[] = []
  for (const path of [...storedPaths, ...DEFAULT_RECENT_PATHS]) {
    if (picked.length >= limit) break
    const found = enabled.find((item) => item.to === path)
    if (found && !picked.some((p) => p.to === found.to)) {
      picked.push(found)
    }
  }
  return picked
}
