import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Edit3, Plus, Save, ScanBarcode, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import { useUnsavedChangesWarning } from '../context/UnsavedChangesContext'
import type {
  CatalogOption,
  Product,
  ProductCategory,
  ProductType,
  ProductVariant,
  StockLocation,
  Supplier,
  VariantQualityLevel,
} from '../types/database'
const BarcodeScannerModal = lazy(() =>
  import('../components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
)
import {
  PageHeader,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
  SearchableSelect,
} from '../components/ui/PixelComponents'

export function ProductFormPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const { health, loading: shopLoading, isFeatureEnabled, isFieldEnabled, triggerSyncRefresh } = useShop()
  const showField = (key: Parameters<typeof isFieldEnabled>[0]) =>
    typeof isFieldEnabled === 'function' ? isFieldEnabled(key) : true
  const { showToast } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [categories, setCategories] = useState<ProductCategory[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [locations, setLocations] = useState<StockLocation[]>([])
  const [catalogOptions, setCatalogOptions] = useState<CatalogOption[]>([])
  const [variants, setVariants] = useState<ProductVariant[]>([])
  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [scannerTarget, setScannerTarget] = useState<'barcode' | 'imei' | null>(null)
  const [newCatOpen, setNewCatOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [creatingCat, setCreatingCat] = useState(false)

  const [varName, setVarName] = useState('')
  const [varQuality, setVarQuality] = useState<VariantQualityLevel>('standard')
  const [varSku, setVarSku] = useState('')
  const [varBarcode, setVarBarcode] = useState('')
  const [varBuy, setVarBuy] = useState('')
  const [varSell, setVarSell] = useState('')
  const [varQty, setVarQty] = useState('0')
  const [varLocId, setVarLocId] = useState('')
  const [savingVar, setSavingVar] = useState(false)
  const [editVar, setEditVar] = useState<ProductVariant | null>(null)
  const [updatingVar, setUpdatingVar] = useState(false)

  const [productType, setProductType] = useState<ProductType>('smartphone')
  const [subcategory, setSubcategory] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [defaultLocationId, setDefaultLocationId] = useState('')
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [imeiNumber, setImeiNumber] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [ram, setRam] = useState('')
  const [storage, setStorage] = useState('')
  const [color, setColor] = useState('')
  const [purchasePrice, setPurchasePrice] = useState('')
  const [sellingPrice, setSellingPrice] = useState('')
  const [quantity, setQuantity] = useState('0')
  const [minStockLevel, setMinStockLevel] = useState('3')
  const [warrantyMonths, setWarrantyMonths] = useState('12')
  const [warrantyNotes, setWarrantyNotes] = useState('')
  const [taxRate, setTaxRate] = useState('0')
  const [description, setDescription] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const editSnapshotRef = useRef<string | null>(null)

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        productType,
        subcategory,
        supplierId,
        defaultLocationId,
        name,
        brand,
        model,
        categoryId,
        sku,
        barcode,
        imeiNumber,
        serialNumber,
        ram,
        storage,
        color,
        purchasePrice,
        sellingPrice,
        quantity,
        minStockLevel,
        warrantyMonths,
        warrantyNotes,
        taxRate,
        description,
        imageUrl,
      }),
    [
      productType,
      subcategory,
      supplierId,
      defaultLocationId,
      name,
      brand,
      model,
      categoryId,
      sku,
      barcode,
      imeiNumber,
      serialNumber,
      ram,
      storage,
      color,
      purchasePrice,
      sellingPrice,
      quantity,
      minStockLevel,
      warrantyMonths,
      warrantyNotes,
      taxRate,
      description,
      imageUrl,
    ]
  )

  const hasVariantDraft = Boolean(
    varName.trim() || varSku.trim() || varBarcode.trim() || varBuy.trim() || varSell.trim()
  )

  const hasNewProductEdits =
    productType !== 'smartphone' ||
    Boolean(
      subcategory.trim() ||
        supplierId ||
        defaultLocationId ||
        name.trim() ||
        brand.trim() ||
        model.trim() ||
        sku.trim() ||
        barcode.trim() ||
        imeiNumber.trim() ||
        serialNumber.trim() ||
        ram.trim() ||
        storage.trim() ||
        color.trim() ||
        purchasePrice.trim() ||
        sellingPrice.trim() ||
        (quantity !== '0' && quantity !== '') ||
        (minStockLevel !== '3' && minStockLevel !== '') ||
        (warrantyMonths !== '12' && warrantyMonths !== '') ||
        warrantyNotes.trim() ||
        (taxRate !== '0' && taxRate !== '') ||
        description.trim() ||
        imageUrl.trim()
    )

  const isDirty = isEdit
    ? (!loading && editSnapshotRef.current !== null && currentSnapshot !== editSnapshotRef.current) ||
      hasVariantDraft
    : hasNewProductEdits || hasVariantDraft

  const { allowNavigation } = useUnsavedChangesWarning(isDirty, {
    title: isEdit ? 'Discard Product Changes?' : 'Discard New Product?',
    message:
      'You have unsaved product details typed in this form. Going back or leaving now will discard them.',
  })

  useEffect(() => {
    if (shopLoading || !health.ok) return
    Promise.all([
      apiGet<{ categories: ProductCategory[] }>('/api/categories').catch(() => ({ categories: [] })),
      apiGet<{ suppliers: Supplier[] }>('/api/suppliers').catch(() => ({ suppliers: [] })),
      apiGet<{ locations: StockLocation[] }>('/api/locations').catch(() => ({ locations: [] })),
      apiGet<{ options: CatalogOption[] }>('/api/catalog-options').catch(() => ({ options: [] })),
    ]).then(([catRes, supRes, locRes, optRes]) => {
      const list = catRes.categories || []
      setCategories(list)
      setSuppliers(supRes.suppliers || [])
      setLocations((locRes.locations || []).filter((l) => l.is_active))
      setCatalogOptions((optRes.options || []).filter((o) => o.is_active !== false))
      if (!isEdit && list.length > 0) {
        setCategoryId((prev) => prev || list[0].id)
      }
    })
  }, [shopLoading, health.ok, isEdit])

  const brandOptions = useMemo(() => {
    const base = catalogOptions
      .filter((o) => o.option_type === 'brand')
      .map((o) => ({ value: o.name, label: o.name }))
    if (brand && !base.some((b) => b.value === brand)) {
      base.unshift({ value: brand, label: brand })
    }
    return base
  }, [catalogOptions, brand])

  const modelOptions = useMemo(() => {
    const models = catalogOptions
      .filter((o) => o.option_type === 'model')
      .sort((a, b) => {
        const aMatch = brand && a.parent_brand.toLowerCase() === brand.toLowerCase() ? 0 : 1
        const bMatch = brand && b.parent_brand.toLowerCase() === brand.toLowerCase() ? 0 : 1
        return aMatch - bMatch || a.name.localeCompare(b.name)
      })
      .map((o) => ({
        value: o.name,
        label: o.name,
        sublabel: o.parent_brand || undefined,
      }))
    if (model && !models.some((m) => m.value === model)) {
      models.unshift({ value: model, label: model, sublabel: brand || undefined })
    }
    return models
  }, [catalogOptions, brand, model])

  const handleCloseScanner = useCallback(() => setScannerTarget(null), [])
  const handleBarcodeDetected = useCallback(
    (code: string) => {
      if (scannerTarget === 'imei') setImeiNumber(code)
      else setBarcode(code)
    },
    [scannerTarget]
  )

  useEffect(() => {
    if (!isEdit || !id || shopLoading || !health.ok) return
    apiGet<{ product: Product; variants?: ProductVariant[] }>(`/api/products/${id}`)
      .then(({ product: p, variants: vars }) => {
        setProductType(p.product_type || 'smartphone')
        setSubcategory(p.subcategory || '')
        setSupplierId(p.supplier_id || '')
        setDefaultLocationId(p.default_location_id || '')
        setVariants(vars || [])
        setName(p.name)
        setBrand(p.brand || '')
        setModel(p.model || '')
        setCategoryId(p.category_id || '')
        setSku(p.sku)
        setBarcode(p.barcode || '')
        setImeiNumber(p.imei_number || '')
        setSerialNumber(p.serial_number || '')
        setRam(p.ram || '')
        setStorage(p.storage || '')
        setColor(p.color || '')
        setPurchasePrice(String(p.purchase_price))
        setSellingPrice(String(p.selling_price))
        setQuantity(String(p.quantity))
        setMinStockLevel(String(p.min_stock_level))
        setWarrantyMonths(String(p.warranty_months ?? 0))
        setWarrantyNotes(p.warranty_notes || '')
        setTaxRate(String(p.tax_rate ?? 0))
        setDescription(p.description || '')
        setImageUrl(p.image_url || '')
        editSnapshotRef.current = JSON.stringify({
          productType: p.product_type || 'smartphone',
          subcategory: p.subcategory || '',
          supplierId: p.supplier_id || '',
          defaultLocationId: p.default_location_id || '',
          name: p.name,
          brand: p.brand || '',
          model: p.model || '',
          categoryId: p.category_id || '',
          sku: p.sku,
          barcode: p.barcode || '',
          imeiNumber: p.imei_number || '',
          serialNumber: p.serial_number || '',
          ram: p.ram || '',
          storage: p.storage || '',
          color: p.color || '',
          purchasePrice: String(p.purchase_price),
          sellingPrice: String(p.selling_price),
          quantity: String(p.quantity),
          minStockLevel: String(p.min_stock_level),
          warrantyMonths: String(p.warranty_months ?? 0),
          warrantyNotes: p.warranty_notes || '',
          taxRate: String(p.tax_rate ?? 0),
          description: p.description || '',
          imageUrl: p.image_url || '',
        })
        setLoading(false)
      })
      .catch(() => {
        showToast('Product not found', 'error')
        allowNavigation()
        navigate('/products')
      })
  }, [isEdit, id, shopLoading, health.ok, navigate, showToast, allowNavigation])

  const generateSku = () => {
    const prefix = (brand || 'GM').replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'GM'
    const rand = Math.floor(10000 + Math.random() * 90000)
    setSku(`${prefix}-${rand}`)
  }

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCatName.trim() || creatingCat) return
    const ok = await confirm({
      title: 'Add New Category?',
      message: `Create category "${newCatName.trim()}" in the product catalog?`,
      confirmLabel: 'Create Category',
      tone: 'primary',
    })
    if (!ok) return
    setCreatingCat(true)
    try {
      const { category } = await apiPost<{ category: ProductCategory }>('/api/categories', {
        name: newCatName.trim(),
      })
      setCategories((prev) => [...prev, category].sort((a, b) => a.name.localeCompare(b.name)))
      setCategoryId(category.id)
      setNewCatName('')
      setNewCatOpen(false)
      showToast(`Category "${category.name}" created`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create category', 'error')
    } finally {
      setCreatingCat(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const pPrice = Number(purchasePrice || 0)
    const sPrice = Number(sellingPrice || 0)
    const qty = Math.floor(Number(quantity || 0))
    const minLvl = Math.floor(Number(minStockLevel || 0))

    if (pPrice < 0 || sPrice < 0 || qty < 0 || minLvl < 0) {
      showToast('Prices and stock quantities cannot be negative', 'error')
      return
    }

    const ok = await confirm({
      title: isEdit ? 'Save Product Changes?' : 'Add New Product?',
      message: isEdit
        ? `Update details and pricing for "${name.trim()}"?`
        : `Add "${name.trim()}" (${qty} opening units @ ₹${sPrice}) to inventory?`,
      confirmLabel: isEdit ? 'Save Changes' : 'Confirm Add',
      tone: isEdit ? 'warning' : 'primary',
    })
    if (!ok) return

    setSaving(true)
    try {
      const payload = {
        product_type: productType,
        category_id: categoryId || null,
        subcategory: subcategory.trim(),
        supplier_id: supplierId || null,
        default_location_id: defaultLocationId || null,
        name: name.trim(),
        brand: brand.trim(),
        model: model.trim(),
        sku: sku.trim(),
        barcode: barcode.trim(),
        imei_number: imeiNumber.trim(),
        serial_number: serialNumber.trim(),
        ram: ram.trim(),
        storage: storage.trim(),
        color: color.trim(),
        purchase_price: pPrice,
        selling_price: sPrice,
        min_stock_level: minLvl,
        warranty_months: Math.max(Math.floor(Number(warrantyMonths || 0)), 0),
        warranty_notes: warrantyNotes.trim(),
        tax_rate: Math.max(Number(taxRate || 0), 0),
        description: description.trim(),
        image_url: imageUrl.trim(),
      }

      if (isEdit && id) {
        await apiPatch(`/api/products/${id}`, payload)
        showToast('Product updated!', 'success')
        triggerSyncRefresh()
        allowNavigation()
        navigate(`/products/${id}`)
      } else {
        const { product } = await apiPost<{ product: Product }>('/api/products', {
          ...payload,
          quantity: qty,
        })
        showToast('Product added to Galaxy Mobiles inventory!', 'success')
        triggerSyncRefresh()
        allowNavigation()
        navigate(`/products/${product.id}`)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save product', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleAddVariant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!id || !varName.trim()) return
    const ok = await confirm({
      title: 'Add Product Variant?',
      message: `Add variant "${varName.trim()}" (${varQuality}) to "${name || 'this product'}"?`,
      confirmLabel: 'Add Variant',
      tone: 'primary',
    })
    if (!ok) return
    setSavingVar(true)
    try {
      const { variant } = await apiPost<{ variant: ProductVariant }>(`/api/products/${id}/variants`, {
        variant_name: varName.trim(),
        quality_level: varQuality,
        sku: varSku.trim() || `${sku}-${varQuality.toUpperCase().slice(0, 3)}-${variants.length + 1}`,
        barcode: varBarcode.trim(),
        purchase_price: Number(varBuy || purchasePrice || 0),
        selling_price: Number(varSell || sellingPrice || 0),
        quantity: Math.max(Math.floor(Number(varQty || 0)), 0),
        location_id: varLocId || defaultLocationId || null,
        supplier_id: supplierId || null,
      })
      setVariants((prev) => [...prev, variant])
      setVarName('')
      setVarSku('')
      setVarBarcode('')
      setVarQty('0')
      showToast(`Variant "${variant.variant_name}" added`, 'success')
      triggerSyncRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add variant', 'error')
    } finally {
      setSavingVar(false)
    }
  }

  const handleUpdateVariant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editVar || updatingVar) return
    const ok = await confirm({
      title: 'Update Variant?',
      message: `Save changes for variant "${editVar.variant_name}"? Total product stock will sync automatically.`,
      confirmLabel: 'Save Variant',
      tone: 'warning',
    })
    if (!ok) return
    setUpdatingVar(true)
    try {
      const { variant } = await apiPatch<{ variant: ProductVariant }>(`/api/variants/${editVar.id}`, {
        variant_name: editVar.variant_name,
        quality_level: editVar.quality_level,
        sku: editVar.sku,
        barcode: editVar.barcode || '',
        purchase_price: editVar.purchase_price,
        selling_price: editVar.selling_price,
        quantity: editVar.quantity,
      })
      setVariants((prev) => prev.map((v) => (v.id === variant.id ? variant : v)))
      setEditVar(null)
      showToast('Variant updated & total stock synced', 'success')
      triggerSyncRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update variant', 'error')
    } finally {
      setUpdatingVar(false)
    }
  }

  const handleDeleteVariant = async (variant: ProductVariant) => {
    const ok = await confirm({
      title: 'Delete Variant?',
      message: `Warning: Delete variant "${variant.variant_name}" (${variant.sku})? This action cannot be undone.`,
      confirmLabel: 'Delete Variant',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await apiDelete(`/api/variants/${variant.id}`)
      setVariants((prev) => prev.filter((v) => v.id !== variant.id))
      showToast(`Variant "${variant.variant_name}" removed`, 'success')
      triggerSyncRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete variant', 'error')
    }
  }

  const isPhoneType = productType === 'smartphone' || productType === 'feature_phone'

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEdit ? 'Edit Product' : 'Add New Product'}
        subtitle="Smartphones, IMEI/Serial tracking, accessories, spare parts & warranty"
        backTo="/products"
        breadcrumbs={[
          { label: 'Products', to: '/products' },
          { label: isEdit ? 'Edit Product' : 'Add Product' },
        ]}
      />

      {loading ? (
        <PixelCard className="p-8 text-center text-sm text-slate-500">Loading product…</PixelCard>
      ) : (
        <form onSubmit={handleSubmit}>
          <PixelCard className="space-y-5 p-5 sm:p-7">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <PixelSelect
                label="Product Type *"
                value={productType}
                onChange={(e) => setProductType(e.target.value as ProductType)}
              >
                <option value="smartphone">Smartphone</option>
                <option value="feature_phone">Feature Phone</option>
                <option value="accessory">Accessory</option>
                <option value="spare_part">Spare Part</option>
                <option value="other">Other</option>
              </PixelSelect>

              <PixelInput
                label="Product Name *"
                placeholder="e.g. Samsung Galaxy A55 5G"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />

              <div className="w-full">
                <SearchableSelect
                  label="Category"
                  value={categoryId}
                  onChange={setCategoryId}
                  placeholder="Uncategorized"
                  searchPlaceholder="Search category…"
                  onAddNew={() => setNewCatOpen(true)}
                  addNewLabel="+ New Category"
                  options={[
                    { value: '', label: 'Uncategorized' },
                    ...categories.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>

              {showField('subcategory') && (
                <PixelInput
                  label={productType === 'accessory' ? 'Accessory Subcategory / Type' : 'Subcategory (Optional)'}
                  placeholder={productType === 'accessory' ? 'e.g. Fast Charger, Matte Glass, MagSafe' : 'Optional subcategory'}
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                />
              )}

              {showField('supplier_id') && (
                <SearchableSelect
                  label="Primary Supplier"
                  value={supplierId}
                  onChange={setSupplierId}
                  placeholder="None / Multiple"
                  searchPlaceholder="Search supplier…"
                  options={[
                    { value: '', label: 'None / Multiple' },
                    ...suppliers.map((s) => ({
                      value: s.id,
                      label: s.name,
                      sublabel: s.contact_number || undefined,
                    })),
                  ]}
                />
              )}

              {showField('default_location_id') && (
                <PixelSelect
                  label="Default Storage Location"
                  value={defaultLocationId}
                  onChange={(e) => setDefaultLocationId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </PixelSelect>
              )}

              <SearchableSelect
                label="Brand"
                value={brand}
                onChange={setBrand}
                placeholder="Samsung, Apple, Xiaomi…"
                searchPlaceholder="Type or search brand…"
                allowCustom
                options={brandOptions}
              />

              <SearchableSelect
                label={productType === 'accessory' ? 'Compatible Model / Series' : 'Model Number'}
                value={model}
                onChange={setModel}
                placeholder="e.g. SM-A556E / iPhone 15"
                searchPlaceholder="Type or search model…"
                allowCustom
                options={modelOptions}
              />
              <PixelInput
                label="Product SKU *"
                placeholder="e.g. SAM-A55-256"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                rightElement={
                  <button
                    type="button"
                    onClick={generateSku}
                    className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2.5 py-1 text-[11px] font-semibold text-[#174ea6] hover:bg-[#d2e3fc] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    Auto
                  </button>
                }
                required
              />

              <PixelInput
                label="Barcode (Optional)"
                placeholder="Scan or enter EAN / UPC"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                rightElement={
                  <button
                    type="button"
                    onClick={() => setScannerTarget('barcode')}
                    className="rounded-full p-1.5 text-[#1a73e8] hover:bg-blue-50 cursor-pointer"
                    title="Scan Barcode"
                  >
                    <ScanBarcode className="h-4 w-4" />
                  </button>
                }
              />
              {isPhoneType && showField('imei_number') && (
                <PixelInput
                  label="IMEI Number (Mobile Phone)"
                  placeholder="15-digit IMEI"
                  value={imeiNumber}
                  onChange={(e) => setImeiNumber(e.target.value)}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setScannerTarget('imei')}
                      className="rounded-full p-1.5 text-[#1a73e8] hover:bg-blue-50 cursor-pointer"
                      title="Scan IMEI"
                    >
                      <ScanBarcode className="h-4 w-4" />
                    </button>
                  }
                />
              )}
              {showField('serial_number') && (
                <PixelInput
                  label="Serial Number"
                  placeholder="Manufacturer S/N"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                />
              )}

              {isPhoneType && showField('ram_gb') && (
                <PixelInput
                  label="RAM"
                  placeholder="e.g. 8GB"
                  value={ram}
                  onChange={(e) => setRam(e.target.value)}
                />
              )}
              {isPhoneType && showField('storage_gb') && (
                <PixelInput
                  label="Storage"
                  placeholder="e.g. 256GB"
                  value={storage}
                  onChange={(e) => setStorage(e.target.value)}
                />
              )}
              {showField('color') && (
                <PixelInput
                  label={isPhoneType ? 'Colour Variant' : 'Colour / Finish'}
                  placeholder={isPhoneType ? 'e.g. Awesome Navy' : 'e.g. Black / Clear / Matte'}
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
              )}

              <PixelInput
                label="Purchase Price (₹) *"
                type="number"
                step="0.01"
                min="0"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                required
              />
              <PixelInput
                label="Selling Price (₹) *"
                type="number"
                step="0.01"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                required
              />
              {showField('tax_rate') && (
                <PixelInput
                  label="Tax Rate (%)"
                  type="number"
                  step="0.01"
                  min="0"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                />
              )}

              {!isEdit ? (
                <PixelInput
                  label="Opening Quantity *"
                  type="number"
                  min="0"
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              ) : (
                <div className="space-y-1.5">
                  <PixelInput
                    label="Current Stock (Read-only)"
                    value={quantity}
                    disabled
                    rightElement={
                      <button
                        type="button"
                        onClick={() => navigate(`/stock/adjustment?product=${id}`)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2.5 py-1 text-[11px] font-semibold text-[#174ea6] hover:bg-[#d2e3fc] cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        Adjust
                      </button>
                    }
                  />
                </div>
              )}

              <PixelInput
                label="Min Stock Alert Level *"
                type="number"
                min="0"
                step="1"
                value={minStockLevel}
                onChange={(e) => setMinStockLevel(e.target.value)}
                required
              />
              {showField('warranty_months') && (
                <PixelInput
                  label="Warranty Period (Months)"
                  type="number"
                  min="0"
                  step="1"
                  value={warrantyMonths}
                  onChange={(e) => setWarrantyMonths(e.target.value)}
                />
              )}
            </div>

            {(showField('warranty_months') || showField('image_url')) && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {showField('warranty_months') && (
                  <PixelInput
                    label="Warranty Terms / Notes"
                    placeholder="e.g. 1 Year Brand Warranty + 6 Months Accessories"
                    value={warrantyNotes}
                    onChange={(e) => setWarrantyNotes(e.target.value)}
                  />
                )}
                {showField('image_url') && (
                  <PixelInput
                    label="Product Image URL (Optional)"
                    placeholder="https://…"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                  />
                )}
              </div>
            )}

            {showField('description') && (
              <PixelTextarea
                label="Product Description / Notes"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <PixelButton type="button" variant="secondary" onClick={() => navigate('/products')}>
                Cancel
              </PixelButton>
              <PixelButton type="submit" loading={saving}>
                <Save className="h-4 w-4" />
                {isEdit ? 'Save Changes' : 'Create Product'}
              </PixelButton>
            </div>
          </PixelCard>
        </form>
      )}

      {isEdit && id && isFeatureEnabled('product_variants') && (
        <PixelCard className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[var(--pixel-text)]">
                Product Variants &amp; Quality Tiers ({variants.length})
              </h2>
              <p className="text-xs text-[var(--pixel-text-muted)]">
                Separate Basic, Standard &amp; Premium qualities with individual SKU, barcode, pricing, and stock.
              </p>
            </div>
          </div>

          {variants.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-[var(--pixel-border)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--pixel-surface-container)] font-bold uppercase text-[var(--pixel-text-muted)]">
                  <tr>
                    <th className="px-3.5 py-2.5">Variant</th>
                    <th className="px-3.5 py-2.5">Quality</th>
                    <th className="px-3.5 py-2.5">SKU / Barcode</th>
                    <th className="px-3.5 py-2.5 text-right">Buy</th>
                    <th className="px-3.5 py-2.5 text-right">Sell</th>
                    <th className="px-3.5 py-2.5 text-right">Stock</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pixel-border)]">
                  {variants.map((v) => (
                    <tr key={v.id}>
                      <td className="px-3.5 py-2.5 font-bold">{v.variant_name}</td>
                      <td className="px-3.5 py-2.5 capitalize">{v.quality_level}</td>
                      <td className="px-3.5 py-2.5">{v.sku} {v.barcode ? `• ${v.barcode}` : ''}</td>
                      <td className="px-3.5 py-2.5 text-right">₹{v.purchase_price}</td>
                      <td className="px-3.5 py-2.5 text-right font-bold">₹{v.selling_price}</td>
                      <td className="px-3.5 py-2.5 text-right font-bold">{v.quantity}</td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditVar({ ...v })}
                            className="rounded-lg p-1.5 text-[#0b57d0] hover:bg-[var(--pixel-surface-container)] cursor-pointer"
                            title="Edit variant"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVariant(v)}
                            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Delete variant"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form onSubmit={handleAddVariant} className="grid grid-cols-1 gap-3 sm:grid-cols-4 lg:grid-cols-9 items-end">
            <PixelInput
              label="Variant Name *"
              placeholder="Privacy Glass / Matte"
              value={varName}
              onChange={(e) => setVarName(e.target.value)}
              className="lg:col-span-2"
              required
            />
            <PixelSelect
              label="Quality"
              value={varQuality}
              onChange={(e) => setVarQuality(e.target.value as VariantQualityLevel)}
            >
              <option value="basic">Basic</option>
              <option value="standard">Standard</option>
              <option value="premium">Premium</option>
            </PixelSelect>
            <PixelInput label="Variant SKU" placeholder="Auto" value={varSku} onChange={(e) => setVarSku(e.target.value)} />
            <PixelInput label="Barcode" placeholder="Optional" value={varBarcode} onChange={(e) => setVarBarcode(e.target.value)} />
            <PixelInput label="Buy (₹)" type="number" step="0.01" value={varBuy} onChange={(e) => setVarBuy(e.target.value)} />
            <PixelInput label="Sell (₹)" type="number" step="0.01" value={varSell} onChange={(e) => setVarSell(e.target.value)} />
            <PixelInput label="Qty" type="number" min="0" value={varQty} onChange={(e) => setVarQty(e.target.value)} />
            <PixelSelect label="Location" value={varLocId} onChange={(e) => setVarLocId(e.target.value)}>
              <option value="">Default</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </PixelSelect>
            <PixelButton type="submit" loading={savingVar} className="sm:col-span-4 lg:col-span-9 justify-center">
              <Plus className="h-4 w-4" />
              Add Variant
            </PixelButton>
          </form>
        </PixelCard>
      )}

      {Boolean(scannerTarget) && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={Boolean(scannerTarget)}
            onClose={handleCloseScanner}
            onDetected={handleBarcodeDetected}
            title={scannerTarget === 'imei' ? 'Scan IMEI Barcode' : 'Scan Product Barcode'}
          />
        </Suspense>
      )}

      <PixelModal open={Boolean(editVar)} onClose={() => setEditVar(null)} title="Edit Variant">
        {editVar && (
          <form onSubmit={handleUpdateVariant} className="space-y-3">
            <PixelInput
              label="Variant Name *"
              value={editVar.variant_name}
              onChange={(e) => setEditVar({ ...editVar, variant_name: e.target.value })}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <PixelSelect
                label="Quality"
                value={editVar.quality_level}
                onChange={(e) => setEditVar({ ...editVar, quality_level: e.target.value as VariantQualityLevel })}
              >
                <option value="basic">Basic</option>
                <option value="standard">Standard</option>
                <option value="premium">Premium</option>
              </PixelSelect>
              <PixelInput
                label="SKU *"
                value={editVar.sku}
                onChange={(e) => setEditVar({ ...editVar, sku: e.target.value })}
                required
              />
            </div>
            <PixelInput
              label="Barcode"
              value={editVar.barcode || ''}
              onChange={(e) => setEditVar({ ...editVar, barcode: e.target.value })}
            />
            <div className="grid grid-cols-3 gap-3">
              <PixelInput
                label="Buy (₹)"
                type="number"
                step="0.01"
                value={String(editVar.purchase_price)}
                onChange={(e) => setEditVar({ ...editVar, purchase_price: Number(e.target.value || 0) })}
              />
              <PixelInput
                label="Sell (₹)"
                type="number"
                step="0.01"
                value={String(editVar.selling_price)}
                onChange={(e) => setEditVar({ ...editVar, selling_price: Number(e.target.value || 0) })}
              />
              <PixelInput
                label="Stock Qty"
                type="number"
                min="0"
                value={String(editVar.quantity)}
                onChange={(e) => setEditVar({ ...editVar, quantity: Math.max(Math.floor(Number(e.target.value || 0)), 0) })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <PixelButton type="button" variant="secondary" onClick={() => setEditVar(null)}>
                Cancel
              </PixelButton>
              <PixelButton type="submit" loading={updatingVar}>
                Save Variant
              </PixelButton>
            </div>
          </form>
        )}
      </PixelModal>

      <PixelModal open={newCatOpen} onClose={() => setNewCatOpen(false)} title="Add Category">
        <form onSubmit={handleCreateCategory} className="space-y-4">
          <PixelInput
            label="Category Name"
            placeholder="e.g. Power Banks"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={() => setNewCatOpen(false)}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" loading={creatingCat}>Create Category</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
