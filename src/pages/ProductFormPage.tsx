import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Plus, Save, ScanBarcode, Sparkles } from 'lucide-react'
import { apiGet, apiPatch, apiPost } from '../lib/api'
import { useShop } from '../context/ShopContext'
import { useToast } from '../context/ToastContext'
import type {
  Product,
  ProductCategory,
  ProductType,
  ProductVariant,
  StockLocation,
  Supplier,
  VariantQualityLevel,
} from '../types/database'
import { BarcodeScannerModal } from '../components/BarcodeScannerModal'
import {
  PageHeader,
  PixelButton,
  PixelCard,
  PixelInput,
  PixelModal,
  PixelSelect,
  PixelTextarea,
} from '../components/ui/PixelComponents'

export function ProductFormPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const { health, loading: shopLoading, isFeatureEnabled, triggerSyncRefresh } = useShop()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [categories, setCategories] = useState<ProductCategory[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [locations, setLocations] = useState<StockLocation[]>([])
  const [variants, setVariants] = useState<ProductVariant[]>([])
  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [scannerTarget, setScannerTarget] = useState<'barcode' | 'imei' | null>(null)
  const [newCatOpen, setNewCatOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')

  const [varName, setVarName] = useState('')
  const [varQuality, setVarQuality] = useState<VariantQualityLevel>('standard')
  const [varSku, setVarSku] = useState('')
  const [varBarcode, setVarBarcode] = useState('')
  const [varBuy, setVarBuy] = useState('')
  const [varSell, setVarSell] = useState('')
  const [varQty, setVarQty] = useState('0')
  const [varLocId, setVarLocId] = useState('')
  const [savingVar, setSavingVar] = useState(false)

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

  useEffect(() => {
    if (shopLoading || !health.ok) return
    Promise.all([
      apiGet<{ categories: ProductCategory[] }>('/api/categories').catch(() => ({ categories: [] })),
      apiGet<{ suppliers: Supplier[] }>('/api/suppliers').catch(() => ({ suppliers: [] })),
      apiGet<{ locations: StockLocation[] }>('/api/locations').catch(() => ({ locations: [] })),
    ]).then(([catRes, supRes, locRes]) => {
      const list = catRes.categories || []
      setCategories(list)
      setSuppliers(supRes.suppliers || [])
      setLocations((locRes.locations || []).filter((l) => l.is_active))
      if (!isEdit && list.length > 0) {
        setCategoryId((prev) => prev || list[0].id)
      }
    })
  }, [shopLoading, health.ok, isEdit])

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
        setLoading(false)
      })
      .catch(() => {
        showToast('Product not found', 'error')
        navigate('/products')
      })
  }, [isEdit, id, shopLoading, health.ok, navigate, showToast])

  const generateSku = () => {
    const prefix = (brand || 'GM').replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'GM'
    const rand = Math.floor(10000 + Math.random() * 90000)
    setSku(`${prefix}-${rand}`)
  }

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCatName.trim()) return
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
        navigate(`/products/${id}`)
      } else {
        const { product } = await apiPost<{ product: Product }>('/api/products', {
          ...payload,
          quantity: qty,
        })
        showToast('Product added to Galaxy Mobiles inventory!', 'success')
        triggerSyncRefresh()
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

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <PixelSelect
                    label="Category"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </PixelSelect>
                </div>
                <PixelButton
                  type="button"
                  variant="tonal"
                  onClick={() => setNewCatOpen(true)}
                  title="Add Category"
                >
                  <Plus className="h-4 w-4" />
                </PixelButton>
              </div>

              <PixelInput
                label="Subcategory (Optional)"
                placeholder="e.g. Fast Charger, Matte Glass, MagSafe"
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
              />
              <PixelSelect
                label="Primary Supplier"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
              >
                <option value="">None / Multiple</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </PixelSelect>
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
              <PixelInput
                label="Brand"
                placeholder="Samsung, Apple, Xiaomi, Vivo…"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
              />
              <PixelInput
                label="Model Number"
                placeholder="e.g. SM-A556E"
                value={model}
                onChange={(e) => setModel(e.target.value)}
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
              <PixelInput
                label="IMEI Number (Smartphones)"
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
              <PixelInput
                label="Serial Number"
                placeholder="Manufacturer S/N"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
              />

              <PixelInput
                label="RAM"
                placeholder="e.g. 8GB"
                value={ram}
                onChange={(e) => setRam(e.target.value)}
              />
              <PixelInput
                label="Storage"
                placeholder="e.g. 256GB"
                value={storage}
                onChange={(e) => setStorage(e.target.value)}
              />
              <PixelInput
                label="Colour Variant"
                placeholder="e.g. Awesome Navy"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />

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
              <PixelInput
                label="Tax Rate (%)"
                type="number"
                step="0.01"
                min="0"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
              />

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
                <PixelInput
                  label="Current Stock (Read-only)"
                  value={quantity}
                  disabled
                  hint="Use Stock Adjustment to modify stock with an audit reason."
                />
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
              <PixelInput
                label="Warranty Period (Months)"
                type="number"
                min="0"
                step="1"
                value={warrantyMonths}
                onChange={(e) => setWarrantyMonths(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <PixelInput
                label="Warranty Terms / Notes"
                placeholder="e.g. 1 Year Brand Warranty + 6 Months Accessories"
                value={warrantyNotes}
                onChange={(e) => setWarrantyNotes(e.target.value)}
              />
              <PixelInput
                label="Product Image URL (Optional)"
                placeholder="https://…"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </div>

            <PixelTextarea
              label="Product Description / Notes"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form onSubmit={handleAddVariant} className="grid grid-cols-1 gap-3 sm:grid-cols-4 lg:grid-cols-8 items-end">
            <PixelInput
              label="Variant Name *"
              placeholder="Privacy Glass / matte"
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
            <PixelInput label="Buy (₹)" type="number" step="0.01" value={varBuy} onChange={(e) => setVarBuy(e.target.value)} />
            <PixelInput label="Sell (₹)" type="number" step="0.01" value={varSell} onChange={(e) => setVarSell(e.target.value)} />
            <PixelInput label="Qty" type="number" min="0" value={varQty} onChange={(e) => setVarQty(e.target.value)} />
            <PixelSelect label="Location" value={varLocId} onChange={(e) => setVarLocId(e.target.value)}>
              <option value="">Default</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </PixelSelect>
            <PixelButton type="submit" loading={savingVar} className="sm:col-span-2 lg:col-span-8 justify-center">
              <Plus className="h-4 w-4" />
              Add Variant
            </PixelButton>
          </form>
        </PixelCard>
      )}

      <BarcodeScannerModal
        open={Boolean(scannerTarget)}
        onClose={() => setScannerTarget(null)}
        onDetected={(code) => {
          if (scannerTarget === 'imei') setImeiNumber(code)
          else setBarcode(code)
        }}
        title={scannerTarget === 'imei' ? 'Scan IMEI Barcode' : 'Scan Product Barcode'}
      />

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
            <PixelButton type="submit">Create Category</PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  )
}
