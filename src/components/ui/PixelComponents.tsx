import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, ChevronDown, ChevronRight, Search, User, X } from 'lucide-react'

export function PixelCard({
  children,
  className = '',
  onClick,
}: {
  children: React.ReactNode
  className?: string
  onClick?: () => void
}) {
  const interactive = onClick
    ? 'cursor-pointer hover:border-[#0b57d0]/40 dark:hover:border-[#a8c7fa]/45 hover:shadow-md transition-all duration-150 active:scale-[0.99]'
    : ''
  return (
    <div onClick={onClick} className={`pixel-card ${interactive} ${className}`}>
      {children}
    </div>
  )
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'tonal' | 'danger' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

export function PixelButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const variants = {
    primary:
      'bg-[#0b57d0] hover:bg-[#0842a0] text-white shadow-sm dark:bg-[#a8c7fa] dark:text-[#041e49] dark:hover:bg-[#d3e3fd]',
    tonal:
      'bg-[#d3e3fd] hover:bg-[#c2d7fa] text-[#041e49] dark:bg-[#0842a0] dark:text-[#d3e3fd] dark:hover:bg-[#0b57d0]',
    secondary:
      'bg-[var(--pixel-surface)] hover:bg-[var(--pixel-surface-container)] text-[var(--pixel-text)] border border-[var(--pixel-border)]',
    danger: 'bg-[#b3261e] hover:bg-[#8c1d18] text-white shadow-sm dark:bg-[#f2b8b5] dark:text-[#601410]',
    ghost: 'bg-transparent hover:bg-[var(--pixel-surface-container)] text-[var(--pixel-text)]',
  }

  const sizes = {
    sm: 'h-8.5 px-3 text-xs font-medium rounded-xl gap-1.5',
    md: 'h-10 px-4 text-xs sm:text-sm font-medium rounded-xl gap-1.5',
    lg: 'h-11 px-5 text-sm font-medium rounded-xl gap-2',
  }

  return (
    <button
      disabled={disabled || loading}
      className={`font-heading inline-flex items-center justify-center transition-all focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/40 disabled:opacity-50 disabled:pointer-events-none cursor-pointer ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  )
}

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
  leftIcon?: React.ReactNode
  rightElement?: React.ReactNode
}

export const PixelInput = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, leftIcon, rightElement, className = '', id, ...rest }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]+/g, '-') : undefined)
    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-[11px] font-medium text-[var(--pixel-text-muted)]"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="pointer-events-none absolute left-3 text-[var(--pixel-text-muted)]">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            className={`h-10 w-full rounded-xl border bg-[var(--pixel-surface)] px-3 text-base sm:text-sm font-normal text-[var(--pixel-text)] placeholder:text-slate-400 transition-colors focus:border-[#0b57d0] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 dark:focus:border-[#a8c7fa] ${
              leftIcon ? 'pl-9' : ''
            } ${rightElement ? 'pr-10' : ''} ${
              error
                ? 'border-[#b3261e] focus:border-[#b3261e] focus:ring-[#b3261e]/20'
                : 'border-[var(--pixel-border)]'
            } ${className}`}
            {...rest}
          />
          {rightElement && <div className="absolute right-2 flex items-center">{rightElement}</div>}
        </div>
        {error && <p className="text-xs font-bold text-[#b3261e] dark:text-[#f2b8b5]">{error}</p>}
        {!error && hint && <p className="text-xs text-[var(--pixel-text-muted)]">{hint}</p>}
      </div>
    )
  }
)
PixelInput.displayName = 'PixelInput'

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  searchable?: boolean
  searchPlaceholder?: string
  onAddNew?: () => void
  addNewLabel?: string
}

interface ParsedSelectOption {
  value: string
  label: string
  group?: string
  disabled?: boolean
}

function getNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(getNodeText).join('')
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode }
    return getNodeText(props.children)
  }
  return ''
}

function extractSelectOptions(children: React.ReactNode, groupLabel?: string): ParsedSelectOption[] {
  const result: ParsedSelectOption[] = []
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return
    const props = child.props as {
      value?: string | number
      label?: string
      disabled?: boolean
      children?: React.ReactNode
    }
    if (child.type === 'optgroup') {
      result.push(...extractSelectOptions(props.children, props.label || groupLabel))
    } else if (child.type === 'option') {
      const label = getNodeText(props.children).trim() || String(props.label || props.value || '')
      const value = props.value !== undefined ? String(props.value) : label
      result.push({
        value,
        label,
        group: groupLabel,
        disabled: Boolean(props.disabled),
      })
    } else if (props.children) {
      result.push(...extractSelectOptions(props.children, groupLabel))
    }
  })
  return result
}

export function PixelSelect({
  label,
  error,
  searchable = true,
  searchPlaceholder = 'Search option…',
  onAddNew,
  addNewLabel = '+ Add New',
  className = '',
  id,
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  name,
  ...rest
}: SelectProps) {
  const selectId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]+/g, '-') : undefined)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const options = useMemo(() => extractSelectOptions(children), [children])
  const currentValue = value !== undefined ? String(value) : defaultValue !== undefined ? String(defaultValue) : options[0]?.value || ''
  const selectedOpt = useMemo(
    () => options.find((o) => o.value === currentValue),
    [options, currentValue]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.group && o.group.toLowerCase().includes(q))
    )
  }, [options, query])

  const triggerChange = (nextVal: string) => {
    if (!onChange) return
    const syntheticEvent = {
      target: { value: nextVal, name: name || '' },
      currentTarget: { value: nextVal, name: name || '' },
    } as unknown as React.ChangeEvent<HTMLSelectElement>
    onChange(syntheticEvent)
  }

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={selectId}
          className="block text-[11px] font-medium text-[var(--pixel-text-muted)]"
        >
          {label}
        </label>
      )}
      <select
        id={selectId}
        name={name}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        disabled={disabled}
        tabIndex={searchable ? -1 : undefined}
        aria-hidden={searchable ? undefined : undefined}
        className={
          searchable
            ? 'sr-only'
            : `h-10 w-full rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] px-3 text-base sm:text-sm font-normal text-[var(--pixel-text)] focus:border-[#0b57d0] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 dark:focus:border-[#a8c7fa] ${className}`
        }
        {...rest}
      >
        {children}
      </select>

      {searchable && (
        <>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setQuery('')
              setOpen(true)
            }}
            className={`flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] px-3 text-left text-base sm:text-sm font-normal text-[var(--pixel-text)] transition-colors hover:border-[#0b57d0]/60 focus:border-[#0b57d0] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 disabled:opacity-50 cursor-pointer ${className}`}
          >
            <span className="truncate">{selectedOpt?.label || currentValue || 'Select…'}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--pixel-text-muted)]" />
          </button>

          <PixelModal
            open={open}
            onClose={() => setOpen(false)}
            title={label || 'Select Option'}
            maxWidth="max-w-md"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <PixelInput
                  autoFocus
                  placeholder={searchPlaceholder}
                  leftIcon={<Search className="h-4 w-4" />}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {onAddNew && (
                  <PixelButton
                    type="button"
                    size="sm"
                    variant="tonal"
                    className="shrink-0"
                    onClick={() => {
                      setOpen(false)
                      onAddNew()
                    }}
                  >
                    {addNewLabel}
                  </PixelButton>
                )}
              </div>

              <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                {filtered.map((opt, idx) => {
                  const active = opt.value === currentValue
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      disabled={opt.disabled}
                      onClick={() => {
                        triggerChange(opt.value)
                        setOpen(false)
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition-colors disabled:opacity-45 cursor-pointer ${
                        active
                          ? 'bg-[#d3e3fd] text-[#041e49] font-semibold dark:bg-[#004a77] dark:text-[#c2e7ff]'
                          : 'hover:bg-[var(--pixel-surface-container)] text-[var(--pixel-text)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{opt.label}</p>
                        {opt.group && (
                          <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                            {opt.group}
                          </p>
                        )}
                      </div>
                      {active && <Check className="h-4 w-4 shrink-0" />}
                    </button>
                  )
                })}

                {filtered.length === 0 && (
                  <p className="py-6 text-center text-xs text-[var(--pixel-text-muted)]">
                    No matching options found.
                  </p>
                )}
              </div>
            </div>
          </PixelModal>
        </>
      )}

      {error && <p className="text-xs font-medium text-[#b3261e]">{error}</p>}
    </div>
  )
}

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
}

export function PixelTextarea({ label, className = '', id, ...rest }: TextareaProps) {
  const areaId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]+/g, '-') : undefined)
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={areaId}
          className="block text-[11px] font-medium text-[var(--pixel-text-muted)]"
        >
          {label}
        </label>
      )}
      <textarea
        id={areaId}
        className={`w-full rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-3 text-base sm:text-sm font-normal text-[var(--pixel-text)] placeholder:text-slate-400 focus:border-[#0b57d0] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 ${className}`}
        {...rest}
      />
    </div>
  )
}

export function PixelBadge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red'
  className?: string
}) {
  const tones = {
    neutral: 'bg-[var(--pixel-surface-container)] text-[var(--pixel-text)]',
    blue: 'bg-[#d3e3fd] text-[#041e49] dark:bg-[#0842a0] dark:text-[#d3e3fd]',
    green: 'bg-[#c4eed0] text-[#072711] dark:bg-[#0f5223] dark:text-[#c4eed0]',
    amber: 'bg-[#ffdf99] text-[#281800] dark:bg-[#5c4000] dark:text-[#ffdf99]',
    red: 'bg-[#f9dedc] text-[#410e0b] dark:bg-[#8c1d18] dark:text-[#f9dedc]',
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function PixelModal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
  maxWidth?: string
}) {
  if (!open) return null
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div
        className={`w-full ${maxWidth} max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] p-4 sm:p-5 shadow-2xl`}
      >
        <div className="mb-3.5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[var(--pixel-text)]">{title}</h2>
            {subtitle && <p className="text-xs sm:text-sm font-normal text-[var(--pixel-text-muted)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2.5 text-[var(--pixel-text-muted)] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export interface BreadcrumbItem {
  label: string
  to?: string
}

export function PageHeader({
  title,
  subtitle,
  backTo = '/',
  breadcrumbs,
  actions,
}: {
  title: string
  subtitle?: string
  backTo?: string
  breadcrumbs?: BreadcrumbItem[]
  actions?: React.ReactNode
}) {
  const navigate = useNavigate()

  const handleBack = () => {
    navigate(backTo || '/')
  }

  return (
    <div className="no-print mb-4 space-y-2">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-[var(--pixel-text-muted)]">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="hover:text-[#0b57d0] dark:hover:text-[#a8c7fa] cursor-pointer"
          >
            Apps Menu
          </button>
          {breadcrumbs.map((bc, idx) => (
            <React.Fragment key={idx}>
              <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
              {bc.to ? (
                <button
                  type="button"
                  onClick={() => navigate(bc.to!)}
                  className="hover:text-[#0b57d0] dark:hover:text-[#a8c7fa] cursor-pointer"
                >
                  {bc.label}
                </button>
              ) : (
                <span className="font-medium text-[var(--pixel-text)]">{bc.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] text-[var(--pixel-text)] transition-colors hover:bg-[var(--pixel-surface-container)] cursor-pointer"
            aria-label="Go back"
            title="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--pixel-text)]">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs sm:text-sm text-[var(--pixel-text-muted)]">{subtitle}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="pixel-card flex flex-col items-center justify-center px-4 py-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#d3e3fd] text-[#041e49] dark:bg-[#0842a0] dark:text-[#d3e3fd]">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[var(--pixel-text)]">{title}</h3>
      <p className="mt-1 max-w-md text-xs sm:text-sm font-normal text-[var(--pixel-text-muted)]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function SkeletonBox({ className = '' }: { className?: string }) {
  return (
    <div className={`animate-pulse rounded-3xl bg-slate-200/80 dark:bg-slate-800/80 ${className}`} />
  )
}

export function PageSkeleton() {
  return (
    <div className="space-y-5 w-full">
      <div className="flex items-center gap-3.5">
        <SkeletonBox className="h-12 w-12 rounded-full" />
        <div className="space-y-2">
          <SkeletonBox className="h-7 w-56" />
          <SkeletonBox className="h-4 w-72" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SkeletonBox className="h-32" />
        <SkeletonBox className="h-32" />
        <SkeletonBox className="h-32" />
        <SkeletonBox className="h-32" />
      </div>
      <SkeletonBox className="h-72 w-full" />
    </div>
  )
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="pixel-card p-5 space-y-3">
      <SkeletonBox className="h-11 w-full" />
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonBox key={i} className="h-13 w-full" />
      ))}
    </div>
  )
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number
  totalPages: number
  totalItems: number
  pageSize: number
  onPageChange: (next: number) => void
}) {
  if (totalItems <= pageSize) return null
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, totalItems)
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--pixel-border)] text-xs sm:text-sm font-medium text-[var(--pixel-text-muted)]">
      <span>
        Showing {start}–{end} of {totalItems}
      </span>
      <div className="flex items-center gap-2">
        <PixelButton size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          Previous
        </PixelButton>
        <span className="font-bold text-[var(--pixel-text)]">
          Page {page} / {totalPages}
        </span>
        <PixelButton size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          Next
        </PixelButton>
      </div>
    </div>
  )
}

export interface SearchableOption {
  value: string
  label: string
  sublabel?: string
}

/**
 * Mobile-friendly searchable bottom-sheet / modal picker for Categories, Brands,
 * Models, Suppliers, and Customers so long dropdowns never zoom or clip.
 */
export function SearchableSelect({
  label,
  value,
  options,
  placeholder = 'Select an option',
  searchPlaceholder = 'Search options…',
  onChange,
  onAddNew,
  addNewLabel = '+ Add New',
  allowCustom = false,
}: {
  label?: string
  value: string
  options: SearchableOption[]
  placeholder?: string
  searchPlaceholder?: string
  onChange: (value: string) => void
  onAddNew?: () => void
  addNewLabel?: string
  allowCustom?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const selected = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q))
    )
  }, [options, query])

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label className="block text-[11px] font-medium text-[var(--pixel-text-muted)]">
          {label}
        </label>
      )}
      <button
        type="button"
        onClick={() => {
          setQuery('')
          setOpen(true)
        }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-[var(--pixel-border)] bg-[var(--pixel-surface)] px-3 text-left text-base sm:text-sm font-normal text-[var(--pixel-text)] hover:border-[#0b57d0]/60 focus:border-[#0b57d0] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 cursor-pointer"
      >
        <span className={`truncate ${selected || value ? '' : 'text-slate-400'}`}>
          {selected?.label || value || placeholder}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--pixel-text-muted)]" />
      </button>

      <PixelModal
        open={open}
        onClose={() => setOpen(false)}
        title={label || placeholder}
        maxWidth="max-w-md"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <PixelInput
              autoFocus
              placeholder={searchPlaceholder}
              leftIcon={<Search className="h-4 w-4" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {onAddNew && (
              <PixelButton
                type="button"
                size="sm"
                variant="tonal"
                className="shrink-0"
                onClick={() => {
                  setOpen(false)
                  onAddNew()
                }}
              >
                {addNewLabel}
              </PixelButton>
            )}
          </div>

          <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {filtered.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={`${opt.value}-${opt.label}`}
                  type="button"
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#d3e3fd] text-[#041e49] font-semibold dark:bg-[#004a77] dark:text-[#c2e7ff]'
                      : 'hover:bg-[var(--pixel-surface-container)] text-[var(--pixel-text)]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{opt.label}</p>
                    {opt.sublabel && (
                      <p className="truncate text-[11px] text-[var(--pixel-text-muted)]">
                        {opt.sublabel}
                      </p>
                    )}
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              )
            })}

            {filtered.length === 0 && !allowCustom && (
              <p className="py-6 text-center text-xs text-[var(--pixel-text-muted)]">
                No matching options found.
              </p>
            )}

            {allowCustom && query.trim() && !filtered.some((f) => f.label.toLowerCase() === query.trim().toLowerCase()) && (
              <button
                type="button"
                onClick={() => {
                  onChange(query.trim())
                  setOpen(false)
                }}
                className="flex w-full items-center justify-between rounded-xl border border-dashed border-[#0b57d0]/50 px-3 py-2.5 text-left text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa] cursor-pointer"
              >
                <span>Use &ldquo;{query.trim()}&rdquo;</span>
                <span className="text-xs">Custom</span>
              </button>
            )}
          </div>
        </div>
      </PixelModal>
    </div>
  )
}

export function CreatorTag({
  name,
  show = true,
  prefix = 'By',
  className = '',
}: {
  name?: string | null
  show?: boolean
  prefix?: string
  className?: string
}) {
  const clean = typeof name === 'string' ? name.trim() : ''
  if (!show || !clean) return null
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-medium text-[var(--pixel-text-muted)] ${className}`}
    >
      <User className="h-2.5 w-2.5 shrink-0 opacity-75" />
      <span className="truncate">
        {prefix} {clean}
      </span>
    </span>
  )
}
