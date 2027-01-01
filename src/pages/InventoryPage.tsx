import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ScanBarcode, Download, FileSpreadsheet, ImagePlus, Minus, Pencil, Plus, Search, Sparkles, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BarcodeScanner } from '../components/BarcodeScanner'
import { BarcodeView } from '../components/BarcodeView'
import { CategoryIcon } from '../components/CategoryIcon'
import { useShowMore } from '../components/ShowMore'
import { marginPercent } from '../lib/finance'
import { suggestCategory } from '../lib/smartCategory'
import { CombosPanel } from '../components/CombosPanel'
import { InventoryFinance } from '../components/InventoryFinance'
import { StatusBadge } from '../components/StockStatus'
import { STATUS_META, type StockStatus } from '../hooks/useStockAlerts'
import { ProductThumb } from '../components/ProductThumb'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { packAvailable, warehouseQty } from '../db/catalog'
import { adjustStock, deleteProduct, generateInternalBarcode, productStatus, saveProduct, searchPosProducts } from '../db/operations'
import { currencyLocale, dualCurrencyOn, toSecondary } from '../lib/currency'
import { toDateInput } from '../lib/dates'
import { downloadInventoryTemplate, exportInventory, parseInventoryFile } from '../lib/inventoryExcel'
import { sizeGroups } from '../lib/sizes'
import { convertWeight, formatKg, measureUnits, systemWeightUnit, unitKg, weightInput, weightLabel, weightShort } from '../lib/logistics'
import { compressProductPhoto, formatBytes } from '../lib/image'
import { storedImageBytes, toStoredImage } from '../lib/storedImage'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { baseUnit, UNIT_LABELS, UNIT_PRICE_LABELS, type MeasureUnit, type Product, type StockMoveType } from '../types'

type SortKey = 'name' | 'stock' | 'investment'
const SORT_LABELS: Record<SortKey, string> = { name: 'Nombre', stock: 'Stock', investment: 'Inversión' }
const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

interface FormState {
  barcode: string
  name: string
  category: string
  brand: string
  warehouse: string
  unit: MeasureUnit
  size: string
  sizeGroup: string
  packSize: string
  packPrice: string
  packLabel: string
  purchasePrice: string
  salePrice: string
  wholesalePrice: string
  wholesaleMinQty: string
  stock: string
  minStock: string
  expiresAt: string
  warrantyDays: string
  weight: string
}

const EMPTY_FORM: FormState = {
  barcode: '',
  name: '',
  category: '',
  brand: '',
  warehouse: 'Principal',
  unit: 'Unidad',
  size: '',
  sizeGroup: '',
  packSize: '',
  packPrice: '',
  packLabel: 'Caja',
  purchasePrice: '',
  salePrice: '',
  wholesalePrice: '',
  wholesaleMinQty: '6',
  stock: '',
  minStock: '',
  expiresAt: '',
  warrantyDays: '',
  weight: '',
}

const MARKUPS = [20, 30, 40, 50]

const PAGE_SIZE = 20
const STATUSES: StockStatus[] = ['Activo', 'Stock bajo', 'Agotado']

export function InventoryPage() {
  const session = useSession()
  const canSeeProfits = session.can('profits')
  const canSeeMargins = session.can('profits')
  const canEditPrices = session.can('editPrices')
  const canEditCost = session.can('editCost')
  const canCreate = session.can('productCreate')
  const canEditDetails = session.can('productEdit')
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const categoryRows = useLiveQuery(() => db.categories.orderBy('name').toArray(), [], [])
  const warehouseRows = useLiveQuery(() => db.warehouses.orderBy('name').toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const weightUnit = systemWeightUnit(settings ?? null)
  const productWeight = (product: Product) => (product.weight ? weightInput(product.weight, product.weightUnit ?? 'kg', weightUnit) : '')
  const fileRef = useRef<HTMLInputElement>(null)
  const [params, setParams] = useSearchParams()
  const canCombos = session.can('combos')
  const canAdjust = session.can('stockAdjust')
  const canDecrease = session.can('stockDecrease')
  const canOpenEdit = canEditDetails || canEditPrices || canEditCost
  const tab = params.get('vista') === 'combos' && canCombos ? 'combos' : 'productos'
  const statusParam = params.get('estado')
  const statusFilter: StockStatus | 'alertas' | null =
    statusParam === 'alertas' ? 'alertas' : STATUSES.find((item) => item === statusParam) ?? null
  const [showAll, setShowAll] = useState(false)
  const [categoryTouched, setCategoryTouched] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false })
  const [scanner, setScanner] = useState<'search' | 'form' | null>(null)
  const [unknownCode, setUnknownCode] = useState('')
  const [category, setCategory] = useState('Todas')
  const [warehouse, setWarehouse] = useState('Todos')
  const [brand, setBrand] = useState('Todas')
  const [editing, setEditing] = useState<Product | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [photo, setPhoto] = useState<import('../lib/storedImage').StoredImage | undefined>()
  const [photoInfo, setPhotoInfo] = useState('')
  const [clearPhoto, setClearPhoto] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)
  const [importErrors, setImportErrors] = useState<string[]>([])
  const units = measureUnits(settings)
  const activeUnits = units.filter((unit) => unit.active)
  const [saving, setSaving] = useState(false)
  const [compressing, setCompressing] = useState(false)
  const [move, setMove] = useState<{ product: Product; type: StockMoveType } | null>(null)
  const [moveQty, setMoveQty] = useState('1')
  const [moveReason, setMoveReason] = useState('')

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const list = useMemo(() => products ?? [], [products])

  const categories = useMemo(() => ['Todas', ...Array.from(new Set([...(categoryRows ?? []).map((item) => item.name), ...list.map((item) => item.category)])).sort()], [list, categoryRows])
  const warehouses = useMemo(() => ['Todos', ...Array.from(new Set([...(warehouseRows ?? []).map((item) => item.name), ...list.map((item) => item.warehouse)])).sort()], [list, warehouseRows])
  const brands = useMemo(() => ['Todas', ...Array.from(new Set(list.map((item) => item.brand))).sort()], [list])

  const expirations = settings?.modules?.expirations !== false
  const multiWarehouse = settings?.modules?.multiWarehouse !== false
  const categoryImages = useMemo(() => new Map((categoryRows ?? []).map((item) => [item.name, item.image])), [categoryRows])
  const warranties = settings?.modules?.returns !== false
  const dual = dualCurrencyOn(settings)
  const secondary = (value: number) => {
    const code = settings?.secondaryCurrency ?? 'USD'
    return formatMoney(toSecondary(value, settings?.exchangeRate ?? 0), currencyLocale(code), code)
  }

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const searched = useMemo(() => {
    const scoped = list.filter((product) => {
      if (category !== 'Todas' && product.category !== category) return false
      if (multiWarehouse && warehouse !== 'Todos' && product.warehouse !== warehouse) return false
      if (brand !== 'Todas' && product.brand !== brand) return false
      return true
    })
    return searchPosProducts(scoped, query)
  }, [list, query, category, warehouse, brand, multiWarehouse])

  const statusCounts = useMemo(() => {
    const counts: Record<StockStatus, number> = { Activo: 0, 'Stock bajo': 0, Agotado: 0 }
    for (const product of searched) counts[productStatus(product)] += 1
    return counts
  }, [searched])

  const sortKeys: SortKey[] = canSeeProfits ? ['name', 'stock', 'investment'] : ['name', 'stock']
  const sortKey = sortKeys.includes(sort.key) ? sort.key : 'name'
  const filtered = useMemo(() => {
    const rows = !statusFilter ? searched : searched.filter((product) => {
      const status = productStatus(product)
      return statusFilter === 'alertas' ? status !== 'Activo' : status === statusFilter
    })
    const value = (product: Product) => (sortKey === 'stock' ? product.stock : product.purchasePrice * Math.max(0, product.stock))
    const direction = sort.desc ? -1 : 1
    return [...rows].sort((a, b) => {
      const byName = collator.compare(a.name, b.name)
      if (sortKey === 'name') return byName * direction
      return (value(a) - value(b)) * direction || byName
    })
  }, [searched, statusFilter, sortKey, sort.desc])

  function chooseSort(key: SortKey) {
    setSort((current) => (current.key === key ? { key, desc: !current.desc } : { key, desc: key !== 'name' }))
  }

  function handleScan(code: string) {
    const target = scanner
    setScanner(null)
    if (!code) return
    if (target === 'form') {
      setForm((current) => ({ ...current, barcode: code }))
      return
    }
    const match = list.find((product) => product.barcode.toLowerCase() === code.toLowerCase())
    setQuery(match?.barcode ?? code)
    setCategory('Todas')
    setWarehouse('Todos')
    setBrand('Todas')
    setParam('estado', null)
    setUnknownCode(match ? '' : code)
    setNotice(match ? `Código leído: ${match.name}` : '')
  }

  const paged = useShowMore(filtered, PAGE_SIZE, `${query}|${category}|${warehouse}|${brand}|${statusFilter}|${sortKey}|${sort.desc}`)
  const visible = showAll ? filtered : paged.page

  const metrics = useMemo(() => {
    const saleValue = roundMoney(list.reduce((sum, item) => sum + item.salePrice * item.stock, 0))
    const units = roundMoney(list.reduce((sum, item) => sum + item.stock, 0))
    const low = list.filter((item) => item.stock > 0 && item.stock <= item.minStock).length
    const out = list.filter((item) => item.stock <= 0).length
    return { saleValue, units, low, out }
  }, [list])

  function openCreate() {
    setCreating(true)
    setEditing(null)
    setForm({ ...EMPTY_FORM, unit: activeUnits.some((unit) => unit.name === 'Unidad') ? 'Unidad' : activeUnits[0]?.name ?? 'Unidad' })
    setCategoryTouched(false)
    setPhoto(undefined)
    setPhotoInfo('')
    setClearPhoto(false)
    setError('')
  }

  async function openEdit(product: Product) {
    setEditing(product)
    setCategoryTouched(true)
    setCreating(false)
    const localStock = product.id ? await warehouseQty(product.id, product.warehouse) : product.stock
    setForm({
      barcode: product.barcode,
      name: product.name,
      category: product.category,
      brand: product.brand,
      warehouse: product.warehouse,
      unit: (product.unit ?? 'Unidad') === 'Unidad' && packAvailable(product) ? 'Caja' : product.unit ?? 'Unidad',
      size: product.size ?? '',
      sizeGroup: product.sizeGroup ?? '',
      packSize: product.packSize ? String(product.packSize) : '',
      packPrice: product.packPrice ? String(product.packPrice) : '',
      packLabel: product.packLabel || 'Caja',
      purchasePrice: String(product.purchasePrice),
      salePrice: String(product.salePrice),
      wholesalePrice: String(product.wholesalePrice),
      wholesaleMinQty: String(product.wholesaleMinQty),
      stock: String(localStock),
      minStock: String(product.minStock),
      expiresAt: product.expiresAt ?? '',
      warrantyDays: product.warrantyDays ? String(product.warrantyDays) : '',
      weight: productWeight(product),
    })
    setPhoto(product.photo)
    setPhotoInfo(product.photo ? formatBytes(storedImageBytes(product.photo)) : '')
    setClearPhoto(false)
    setError('')
  }

  function closeForm() {
    setCreating(false)
    setEditing(null)
  }

  async function handlePhoto(file?: File) {
    if (!file) return
    setCompressing(true)
    setError('')
    try {
      const compressed = await compressProductPhoto(file)
      setPhoto(await toStoredImage(compressed.blob))
      setClearPhoto(false)
      setPhotoInfo(`${compressed.type} · ${formatBytes(compressed.bytes)} · máx. 400×400`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo comprimir la foto.')
    } finally {
      setCompressing(false)
    }
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const boxed = form.unit === 'Caja'
      const keepLegacyPack = !boxed && editing && packAvailable(editing) && (editing.unit ?? 'Unidad') !== 'Unidad' && editing.unit !== 'Caja' && editing.unit === form.unit
      const packSize = !priceOpen && editing ? editing.packSize ?? 0 : boxed ? Number.parseFloat(form.packSize) || 0 : keepLegacyPack ? editing.packSize ?? 0 : 0
      const packPrice = !priceOpen && editing ? editing.packPrice ?? 0 : boxed ? parseMoney(form.packPrice) : keepLegacyPack ? editing.packPrice ?? 0 : 0
      const salePrice = boxed && !form.salePrice.trim() && packSize > 0 ? roundMoney(packPrice / packSize) : parseMoney(form.salePrice)
      await saveProduct(
        {
          barcode: form.barcode,
          name: form.name,
          category: form.category,
          brand: form.brand,
          warehouse: form.warehouse,
          unit: form.unit,
          ...(sizesOn ? { size: form.size, sizeGroup: form.sizeGroup } : {}),
          packSize,
          packPrice,
          packLabel: form.packLabel,
          purchasePrice: costOpen ? parseMoney(form.purchasePrice) : (editing?.purchasePrice ?? parseMoney(form.purchasePrice)),
          salePrice: priceOpen ? salePrice : (editing?.salePrice ?? salePrice),
          wholesalePrice: priceOpen ? parseMoney(form.wholesalePrice) : (editing?.wholesalePrice ?? parseMoney(form.wholesalePrice)),
          wholesaleMinQty: Number.parseFloat(form.wholesaleMinQty) || 0,
          stock: Number.parseFloat(form.stock) || 0,
          minStock: Number.parseFloat(form.minStock) || 0,
          expiresAt: form.expiresAt,
          warrantyDays: Number.parseInt(form.warrantyDays, 10) || 0,
          ...(editing?.weight && form.weight === productWeight(editing)
            ? { weight: editing.weight, weightUnit: editing.weightUnit ?? 'kg' }
            : { weight: form.weight.trim() ? Number(form.weight.replace(',', '.')) : 0, weightUnit }),
          photo: clearPhoto ? undefined : photo,
          clearPhoto,
        },
        editing?.id,
      )
      closeForm()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el producto.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(product: Product) {
    if (!product.id) return
    if (!window.confirm(`¿Eliminar ${product.name} del inventario?`)) return
    await deleteProduct(product.id)
  }

  async function handleMove() {
    if (!move?.product.id) return
    setError('')
    try {
      await adjustStock(move.product.id, move.type, Number.parseFloat(moveQty) || 0, moveReason, move.product.warehouse)
      setMove(null)
      setMoveQty('1')
      setMoveReason('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo mover el stock.')
    }
  }

  async function exportExcel() {
    if (!settings) return
    setError('')
    setNotice('')
    try {
      await exportInventory(filtered, settings, canSeeProfits, `ferrepos-inventario-${toDateInput(Date.now())}.xlsx`)
      setNotice(`Excel exportado con ${filtered.length} productos.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo exportar el Excel.')
    }
  }

  async function downloadTemplate() {
    if (!settings) return
    setError('')
    try {
      await downloadInventoryTemplate(settings)
      setNotice('Plantilla descargada. Llena la pestaña Productos y vuelve a importarla.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la plantilla.')
    }
  }

  async function importExcel(file?: File) {
    if (!file || !settings) return
    setError('')
    setNotice('')
    setImportErrors([])
    setImporting(true)
    try {
      const { items, errors } = await parseInventoryFile(file, settings)
      const fallbackUnit = units.find((unit) => unit.active)?.name ?? 'Unidad'
      let count = 0
      for (const item of items) {
        const existing = item.barcode ? await db.products.where('barcode').equals(item.barcode).first() : undefined
        const { values, numbers } = item
        if (!existing && (numbers.publico === undefined && !(item.unit === 'Caja' && numbers.precioCaja))) {
          errors.push(`Fila ${item.row}: falta el precio público.`)
          continue
        }
        const warehouseName = values.almacen || existing?.warehouse || 'Principal'
        const currentStock = existing?.id ? await warehouseQty(existing.id, warehouseName) : 0
        const packSize = numbers.caja ?? existing?.packSize ?? 0
        const packPrice = numbers.precioCaja ?? existing?.packPrice ?? 0
        try {
          await saveProduct(
            {
              barcode: item.barcode,
              name: item.name,
              category: values.categoria || existing?.category || suggestCategory(item.name, categories.slice(1), list) || 'General',
              brand: values.marca || existing?.brand || 'Genérica',
              warehouse: warehouseName,
              unit: item.unit ?? existing?.unit ?? fallbackUnit,
              packSize,
              packPrice,
              packLabel: values.presentacion || existing?.packLabel || 'Caja',
              purchasePrice: numbers.costo ?? existing?.purchasePrice ?? 0,
              salePrice: numbers.publico ?? existing?.salePrice ?? (packSize > 0 ? roundMoney(packPrice / packSize) : 0),
              wholesalePrice: numbers.mayor ?? existing?.wholesalePrice ?? 0,
              wholesaleMinQty: numbers.minMayor ?? existing?.wholesaleMinQty ?? 0,
              stock: numbers.stock ?? currentStock,
              minStock: numbers.minStock ?? existing?.minStock ?? 0,
              expiresAt: item.expiresAt ?? existing?.expiresAt ?? '',
              warrantyDays: numbers.garantia ?? existing?.warrantyDays,
              ...(values.talla && settings.modules.sizes !== false ? (() => {
                const wanted = values.talla.toLowerCase()
                const groups = sizeGroups(settings)
                const group = groups.find((item) => item.id === existing?.sizeGroup && item.sizes.some((size) => size.toLowerCase() === wanted)) ?? groups.find((item) => item.sizes.some((size) => size.toLowerCase() === wanted))
                return { size: group?.sizes.find((size) => size.toLowerCase() === wanted) ?? values.talla, sizeGroup: group?.id ?? existing?.sizeGroup }
              })() : {}),
              ...(numbers.peso === undefined || (existing?.weight && String(numbers.peso) === productWeight(existing) && (item.weightUnit ?? weightUnit) === weightUnit)
                ? { weight: existing?.weight ?? 0, weightUnit: existing?.weightUnit ?? weightUnit }
                : { weight: convertWeight(numbers.peso, item.weightUnit ?? weightUnit, weightUnit), weightUnit }),
            },
            existing?.id,
          )
          count += 1
        } catch (err) {
          errors.push(`Fila ${item.row}: ${err instanceof Error ? err.message : 'no se pudo guardar.'}`)
        }
      }
      if (!items.length && !errors.length) throw new Error('El archivo no tiene productos para importar.')
      setImportErrors(errors)
      if (count) setNotice(count === 1 ? 'Se importó 1 producto.' : `Se importaron ${count} productos.`)
      if (errors.length) setError(`${errors.length} ${errors.length === 1 ? 'fila no se importó' : 'filas no se importaron'}. Revisa los detalles.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar el archivo de Excel.')
    } finally {
      setImporting(false)
    }
  }

  const formOpen = creating || Boolean(editing)
  const priceOpen = creating || canEditPrices
  const costOpen = creating || canEditCost
  const lockDetails = Boolean(editing) && !canEditDetails
  const sizesOn = settings?.modules.sizes !== false
  const groups = sizeGroups(settings).filter((group) => group.active || group.id === form.sizeGroup)
  const sizeGroup = groups.find((group) => group.id === form.sizeGroup)
  const categoryNames = categories.slice(1)
  const suggestion = creating ? suggestCategory(form.name, categoryNames, list) : null
  function changeName(name: string) {
    const next = creating && !categoryTouched ? suggestCategory(name, categoryNames, list) ?? '' : null
    setForm((current) => ({ ...current, name, category: next ?? current.category }))
  }
  const formSale = parseMoney(form.salePrice)
  const formCost = parseMoney(form.purchasePrice)
  const formProfit = roundMoney(formSale - formCost)
  const unitOptions = activeUnits.some((unit) => unit.name === form.unit) ? activeUnits.map((unit) => unit.name) : [...activeUnits.map((unit) => unit.name), form.unit]
  const inferredKg = unitKg(units, form.unit)
  const boxed = form.unit === 'Caja'
  const unitName = baseUnit(form.unit).toLowerCase()
  const costLabel = form.unit === 'Unidad' ? 'Costo unitario' : form.unit === 'Metro' ? 'Costo por metro / medida' : `Costo por ${unitName}`
  const patch = (key: keyof FormState) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }))

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Inventario</p>
          <h2 className="mt-1 text-3xl font-semibold">{tab === 'combos' ? 'Combos y Promociones' : 'Productos'}</h2>
          <p className="mt-1 text-sm text-slate-400">
            {tab === 'combos'
              ? 'Combos y promociones de productos con descuento por porcentaje o precio especial, y su rendimiento.'
              : `${canSeeProfits ? 'Costo, precio' : 'Precio'} público, precio de mayor${multiWarehouse ? ', almacén' : ''}${expirations ? ' y vencimiento' : ''} en una sola tabla.`}
          </p>
        </div>
        {tab === 'productos' ? (
        <div className="flex flex-wrap gap-2">
          {canCreate ? <button type="button" onClick={openCreate} className="rounded-2xl bg-cyan-400 px-3 py-2 text-sm font-semibold text-slate-950">+ Nuevo producto</button> : null}
          {canCreate || canOpenEdit ? (
          <>
          <button type="button" onClick={() => void downloadTemplate()} className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-sm">
            <FileSpreadsheet className="h-4 w-4" /> Plantilla Excel
          </button>
          <button type="button" disabled={importing} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-sm disabled:opacity-50">
            <Upload className="h-4 w-4" /> {importing ? 'Importando…' : 'Importar Excel'}
          </button>
          </>
          ) : null}
          <button type="button" onClick={() => void exportExcel()} className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-sm">
            <Download className="h-4 w-4" /> Exportar Excel
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Archivo de Excel para importar" className="hidden" onChange={(event) => { void importExcel(event.target.files?.[0]); event.target.value = '' }} />
        </div>
        ) : null}
      </div>

      {session.can('reportInvestment') || canSeeMargins ? <InventoryFinance /> : (
        <div className="grid gap-3 md:grid-cols-3">
          <Metric label="Valor de venta" value={formatMoney(metrics.saleValue, locale, currency)} hint="Precio público × stock" />
          <Metric label="Unidades en stock" value={String(metrics.units)} hint={`${list.length} productos`} />
          <Metric label="Stock bajo / agotado" value={`${metrics.low} bajo · ${metrics.out} agotado`} hint="Según el mínimo de cada producto" accent />
        </div>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Secciones de inventario">
        {([['productos', 'Productos'], ['combos', 'Combos y Promociones']] as const).filter(([id]) => id !== 'combos' || canCombos).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setParam('vista', id === 'combos' ? 'combos' : null)} className={`rounded-full px-4 py-2 text-sm ${tab === id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'combos' ? <CombosPanel /> : (
      <>
      <div className="glass space-y-3 rounded-3xl p-4">
        <div className="flex flex-wrap gap-2">
          <label className="relative block min-w-48 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setUnknownCode('') }} placeholder="Buscar producto o código" aria-label="Buscar producto" className="field field-search" autoComplete="off" />
          </label>
          <button type="button" onClick={() => setScanner('search')} className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">
            <ScanBarcode className="h-4 w-4" />Escanear código
          </button>
          <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-white/5 p-1" role="group" aria-label="Ordenar productos">
            <span className="px-2 text-xs text-slate-400">Ordenar</span>
            {sortKeys.map((key) => {
              const active = sortKey === key
              const Icon = sort.desc ? ArrowDownWideNarrow : ArrowUpNarrowWide
              const detail = key === 'name' ? (sort.desc ? 'Z-A' : 'A-Z') : sort.desc ? 'mayor a menor' : 'menor a mayor'
              return (
                <button key={key} type="button" aria-pressed={active} aria-label={active ? `${SORT_LABELS[key]} ${detail}` : `Ordenar por ${SORT_LABELS[key].toLowerCase()}`} onClick={() => chooseSort(key)} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium ${active ? 'bg-cyan-400 text-slate-950' : 'hover:bg-white/10'}`}>
                  {active ? <Icon className="h-3.5 w-3.5" /> : null}
                  {key === 'name' ? (active ? detail : 'A-Z') : SORT_LABELS[key]}
                </button>
              )
            })}
          </div>
        </div>
        <div className={`grid gap-3 ${multiWarehouse ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          {multiWarehouse ? <select aria-label="Filtrar por almacén" value={warehouse} onChange={(event) => setWarehouse(event.target.value)} className="field">
            {warehouses.map((item) => <option key={item} value={item}>{item === 'Todos' ? 'Todos los almacenes' : item}</option>)}
          </select> : null}
          <select aria-label="Filtrar por categoría" value={category} onChange={(event) => setCategory(event.target.value)} className="field">
            {categories.map((item) => <option key={item} value={item}>{item === 'Todas' ? 'Todas las categorías' : item}</option>)}
          </select>
          <select aria-label="Filtrar por marca" value={brand} onChange={(event) => setBrand(event.target.value)} className="field">
            {brands.map((item) => <option key={item} value={item}>{item === 'Todas' ? 'Todas las marcas' : item}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Filtros por estado">
            <button type="button" aria-pressed={!statusFilter} onClick={() => setParam('estado', null)} className={`rounded-full px-3 py-1.5 text-xs ${!statusFilter ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
              Todos ({searched.length})
            </button>
            {STATUSES.map((status) => (
              <button key={status} type="button" aria-pressed={statusFilter === status} onClick={() => setParam('estado', statusFilter === status ? null : status)} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${STATUS_META[status].className}`}>
                <span className="status-dot h-2 w-2 rounded-full" />
                {STATUS_META[status].label} ({statusCounts[status]})
              </button>
            ))}
            {statusFilter === 'alertas' ? <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs">Mostrando alertas de stock</span> : null}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" role="switch" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} className="peer sr-only" />
            <span className={`relative h-6 w-11 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-400 ${showAll ? 'bg-cyan-400' : 'bg-slate-500/50'}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${showAll ? 'left-[22px]' : 'left-0.5'}`} />
            </span>
            Ver todos los productos
          </label>
        </div>
      </div>

      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {error && !formOpen && !move ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {importErrors.length ? (
        <ul className="glass max-h-48 space-y-1 overflow-auto rounded-2xl p-3 text-xs text-orange-300" aria-label="Errores de importación">
          {importErrors.map((item) => <li key={item}>{item}</li>)}
        </ul>
      ) : null}

      {filtered.length === 0 ? (
        <div className="glass rounded-3xl px-4 py-14 text-center">
          <p className="font-medium">No hay productos para mostrar</p>
          <p className="mt-1 text-sm text-slate-400">{unknownCode ? `Ningún producto tiene el código ${unknownCode}.` : 'Prueba con otro nombre, código o filtro.'}</p>
          {unknownCode && canCreate ? (
            <button type="button" onClick={() => { const code = unknownCode; setUnknownCode(''); setQuery(''); openCreate(); setForm((current) => ({ ...current, barcode: code })) }} className="mt-4 rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">Crear producto con este código</button>
          ) : null}
        </div>
      ) : (
        <div className="glass overflow-x-auto rounded-3xl">
          <table className="min-w-[1000px] w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-2 py-3">Producto</th>
                <th className="px-2 py-3">Categoría</th>
                {multiWarehouse ? <th className="px-2 py-3">Almacén</th> : null}
                <th className="px-2 py-3">Código</th>
                <th className="px-2 py-3">Stock</th>
                {canSeeProfits ? <th className="px-2 py-3">Costo</th> : null}
                <th className="px-2 py-3">Público</th>
                {dual ? <th className="px-2 py-3">{settings?.secondaryCurrency}</th> : null}
                <th className="px-2 py-3">Mayor</th>
                {expirations ? <th className="px-2 py-3">Vence</th> : null}
                <th className="px-2 py-3">Estado</th>
                <th className="px-2 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((product) => {
                const status = productStatus(product)
                return (
                  <tr key={product.id} className={`border-t border-white/5 ${status === 'Agotado' ? 'stock-row-out' : status === 'Stock bajo' ? 'stock-row-low' : ''}`}>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-3">
                        <ProductThumb photo={product.photo} name={product.name} className="h-10 w-10" />
                        <div>
                          <p className="font-medium">{product.name}{sizesOn && product.size ? <span className="ml-1.5 rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-cyan-200">Talla {product.size}</span> : null}</p>
                          <p className="text-xs text-slate-400">{product.brand}{product.weight ? ` · ${weightLabel(product, weightUnit)}` : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3 text-slate-300"><span className="flex items-center gap-1.5"><CategoryIcon name={product.category} image={categoryImages.get(product.category)} className="h-5 w-5" />{product.category}</span></td>
                    {multiWarehouse ? <td className="px-2 py-3 text-slate-300">{product.warehouse}</td> : null}
                    <td className="px-2 py-3 text-slate-300">{product.barcode || 'Sin código'}</td>
                    <td className={`whitespace-nowrap px-2 py-3 ${status === 'Activo' ? '' : status === 'Agotado' ? 'status-text-out' : 'status-text-low'}`}>{product.stock} {baseUnit(product.unit)}</td>
                    {canSeeProfits ? <td className="whitespace-nowrap px-2 py-3">{formatMoney(product.purchasePrice, locale, currency)}{sortKey === 'investment' ? <p className="text-[11px] leading-tight text-cyan-300">Inversión {formatMoney(roundMoney(product.purchasePrice * Math.max(0, product.stock)), locale, currency)}</p> : null}{canSeeMargins ? <p className="text-[11px] leading-tight text-slate-400" title={`Ganancia ${formatMoney(product.salePrice - product.purchasePrice, locale, currency)}`}>Margen {marginPercent(product.salePrice - product.purchasePrice, product.salePrice).toFixed(0)}%<span className="block">+{formatMoney(product.salePrice - product.purchasePrice, locale, currency)}</span></p> : null}</td> : null}
                    <td className="whitespace-nowrap px-2 py-3 text-cyan-200">
                      {formatMoney(product.salePrice, locale, currency)} <span className="text-xs text-slate-500">/ {baseUnit(product.unit).toLowerCase()}</span>
                      {packAvailable(product) ? <p className="text-xs text-slate-400">{product.packLabel || 'Caja'} × {product.packSize}: {formatMoney(product.packPrice ?? 0, locale, currency)}</p> : null}
                      {canSeeMargins && !canSeeProfits ? <p className="text-[11px] leading-tight text-slate-400" title={`Ganancia ${formatMoney(product.salePrice - product.purchasePrice, locale, currency)}`}>Margen {marginPercent(product.salePrice - product.purchasePrice, product.salePrice).toFixed(0)}%<span className="block">+{formatMoney(product.salePrice - product.purchasePrice, locale, currency)}</span></p> : null}
                    </td>
                    {dual ? <td className="px-2 py-3 text-slate-300">{secondary(product.salePrice)}</td> : null}
                    <td className="whitespace-nowrap px-2 py-3">{formatMoney(product.wholesalePrice, locale, currency)}<span className="block text-xs text-slate-500">desde {product.wholesaleMinQty}</span></td>
                    {expirations ? <td className="px-2 py-3 text-slate-300">{product.expiresAt || '—'}</td> : null}
                    <td className="px-2 py-3"><StatusBadge status={status} /></td>
                    <td className="px-2 py-3">
                      <div className="flex gap-1">
                        {canAdjust ? <button type="button" onClick={() => setMove({ product, type: 'in' })} className="rounded-lg bg-white/10 p-1.5" aria-label={`Ingreso de ${product.name}`}><Plus className="h-4 w-4" /></button> : null}
                        {canDecrease ? <button type="button" onClick={() => setMove({ product, type: 'out' })} className="rounded-lg bg-white/10 p-1.5" aria-label={`Salida de ${product.name}`}><Minus className="h-4 w-4" /></button> : null}
                        {canOpenEdit ? <button type="button" onClick={() => void openEdit(product)} className="rounded-lg bg-white/10 p-1.5" aria-label={`Editar ${product.name}`}><Pencil className="h-4 w-4" /></button> : null}
                        {session.can('productDelete') ? <button type="button" onClick={() => void handleDelete(product)} className="rounded-lg bg-white/10 p-1.5 text-orange-200" aria-label={`Eliminar ${product.name}`}><Trash2 className="h-4 w-4" /></button> : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > 0 && !showAll && filtered.length > PAGE_SIZE ? paged.more : filtered.length > 0 ? (
        <p className="text-sm text-slate-400">Mostrando {visible.length} de {filtered.length} productos</p>
      ) : null}
      </>
      )}

      {formOpen ? (
        <div className="fixed inset-0 z-40 grid place-items-end bg-black/70 sm:place-items-center sm:p-6">
          <form onSubmit={(event) => void handleSave(event)} className="glass max-h-[100svh] w-full max-w-3xl overflow-auto rounded-t-3xl p-5 sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-xl font-semibold">{editing ? 'Editar producto' : 'Nuevo producto'}</h3>
              <button type="button" onClick={closeForm} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cerrar</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <fieldset disabled={lockDetails} className="contents">
              <Field label="Código de barras (opcional)">
                <div className="flex gap-2">
                  <input value={form.barcode} onChange={(event) => setForm((current) => ({ ...current, barcode: event.target.value }))} className="field min-w-0" placeholder="Vacío si no tiene código" />
                  <button type="button" aria-label="Escanear código del producto" title="Escanear código" className="shrink-0 rounded-2xl bg-white/10 px-3" onClick={() => setScanner('form')}><ScanBarcode className="h-4 w-4" /></button>
                  <button
                    type="button"
                    className="shrink-0 rounded-2xl bg-white/10 px-3 text-xs"
                    onClick={() => void generateInternalBarcode().then((code) => setForm((current) => ({ ...current, barcode: code })))}
                  >
                    Generar
                  </button>
                </div>
              </Field>
              <Field label="Nombre"><input value={form.name} onChange={(event) => changeName(event.target.value)} className="field" required /></Field>
              <div>
              <Field label="Categoría">
                <input list="category-options" value={form.category} onChange={(event) => { setCategoryTouched(true); setForm((current) => ({ ...current, category: event.target.value })) }} className="field" placeholder="Elige o escribe una nueva" />
                <datalist id="category-options">
                  {(categoryRows ?? []).map((item) => <option key={item.id} value={item.name} />)}
                </datalist>
              </Field>
              {suggestion ? (
                form.category === suggestion ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-cyan-200">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    Categoría sugerida automáticamente{categoryNames.includes(suggestion) ? '' : ' · se creará al guardar'}
                  </p>
                ) : (
                  <button type="button" onClick={() => setForm((current) => ({ ...current, category: suggestion }))} className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-cyan-400/15 px-2.5 py-1 text-xs text-cyan-200">
                    <Sparkles className="h-3.5 w-3.5" /> Usar sugerencia: {suggestion}
                  </button>
                )
              ) : null}
              </div>
              <Field label="Marca"><input value={form.brand} onChange={(event) => setForm((current) => ({ ...current, brand: event.target.value }))} className="field" /></Field>
              {multiWarehouse ? <Field label="Almacén">
                <select
                  value={form.warehouse}
                  onChange={(event) => {
                    const warehouse = event.target.value
                    setForm((current) => ({ ...current, warehouse }))
                    if (editing?.id) {
                      void warehouseQty(editing.id, warehouse).then((qty) => setForm((current) => ({ ...current, warehouse, stock: String(qty) })))
                    }
                  }}
                  className="field"
                >
                  {(warehouseRows ?? []).filter((item) => item.active).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                </select>
              </Field> : null}
              </fieldset>
              <Field label="Unidad de medida">
                <select value={form.unit} onChange={patch('unit')} className="field" disabled={!priceOpen || lockDetails}>
                  {unitOptions.map((unit) => <option key={unit} value={unit}>{UNIT_LABELS[unit] ?? unit}</option>)}
                </select>
              </Field>
              <fieldset disabled={lockDetails} className="contents">
              {sizesOn ? (
                <div className="text-sm sm:col-span-2" role="group" aria-label="Talla del producto">
                  <p className="mb-1 text-slate-400">Talla (opcional)</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="Grupo de tallas" value={form.sizeGroup} onChange={(event) => setForm((current) => ({ ...current, sizeGroup: event.target.value, size: '' }))} className="field !w-auto">
                      <option value="">Sin talla</option>
                      {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                      {form.sizeGroup && !sizeGroup ? <option value={form.sizeGroup}>Talla guardada</option> : null}
                    </select>
                    {(sizeGroup ? (form.size && !sizeGroup.sizes.includes(form.size) ? [...sizeGroup.sizes, form.size] : sizeGroup.sizes) : form.size ? [form.size] : []).map((size) => (
                      <button key={size} type="button" aria-pressed={form.size === size} onClick={() => setForm((current) => ({ ...current, size: current.size === size ? '' : size }))} className={`min-w-10 rounded-xl px-2.5 py-2 text-xs font-semibold ${form.size === size ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>{size}</button>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="text-sm">
                <label htmlFor="product-weight" className="mb-1 block text-slate-400">Peso unitario (por {unitName})</label>
                <div className="flex gap-2">
                  <input id="product-weight" value={form.weight} onChange={patch('weight')} className="field min-w-0 flex-1" inputMode="decimal" placeholder={weightUnit === 'lb' ? 'Ej. 94' : 'Ej. 42.5'} />
                  <span data-weight-unit={weightUnit} className="grid min-w-14 shrink-0 place-items-center rounded-xl bg-white/10 px-3 text-sm font-semibold">{weightShort(weightUnit)}</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{inferredKg && !form.weight.trim() ? `Se usará ${formatKg(inferredKg, weightUnit)} según la equivalencia de ${form.unit}.` : 'Se usa para calcular el peso de los fletes.'}</p>
              </div>
              </fieldset>
              <div className="grid gap-3 rounded-2xl bg-white/5 p-3 sm:col-span-2 sm:grid-cols-2" aria-label="Precios según unidad">
                {boxed ? (
                  <>
                    <Field label="Unidades por caja"><input value={form.packSize} onChange={patch('packSize')} readOnly={!priceOpen} className="field" inputMode="decimal" placeholder="Ej. 100" required /></Field>
                    {priceOpen ? <Field label="Precio por caja"><input value={form.packPrice} onChange={patch('packPrice')} className="field" inputMode="decimal" placeholder="Precio de la caja completa" required /></Field> : null}
                    <Field label="Presentación"><input value={form.packLabel} onChange={patch('packLabel')} readOnly={lockDetails} className="field" placeholder="Caja o paquete" /></Field>
                  </>
                ) : null}
                {costOpen ? <Field label={costLabel}><input value={form.purchasePrice} onChange={patch('purchasePrice')} className="field" inputMode="decimal" required placeholder="0.00" /></Field> : null}
                {priceOpen ? (
                  <>
                    <Field label={UNIT_PRICE_LABELS[form.unit] ?? `Precio por ${unitName}`}>
                      <input value={form.salePrice} onChange={patch('salePrice')} className="field" inputMode="decimal" required={!boxed} placeholder={boxed ? 'Opcional: se calcula desde la caja' : '0.00'} />
                      {dual && form.salePrice ? <span className="mt-1 block text-xs text-slate-400">Equivale a {secondary(parseMoney(form.salePrice))}</span> : null}
                    </Field>
                    {formCost > 0 && (costOpen || canSeeProfits) ? (
                      <div className="sm:col-span-2" role="group" aria-label="Precio de venta sugerido">
                        <p className="mb-1.5 text-xs text-slate-400">Precio de venta sugerido sobre el costo</p>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                          {MARKUPS.map((markup) => {
                            const suggested = roundMoney(formCost * (1 + markup / 100))
                            const chosen = formSale === suggested
                            return (
                              <button key={markup} type="button" aria-pressed={chosen} onClick={() => setForm((current) => ({ ...current, salePrice: String(suggested) }))} className={`rounded-xl px-2 py-2 text-xs ${chosen ? 'bg-cyan-400 text-slate-950' : 'bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/20'}`}>
                                <span className="block font-semibold">+{markup}%</span>
                                <span className="block tabular-nums">{formatMoney(suggested, locale, currency)}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ) : null}
                    <Field label={`Precio por mayor (por ${unitName})`}><input value={form.wholesalePrice} onChange={patch('wholesalePrice')} className="field" inputMode="decimal" /></Field>
                  </>
                ) : (
                  <p className="text-sm text-slate-400 sm:col-span-2">{costOpen ? 'Tu usuario no puede editar los precios de venta.' : 'Tu usuario puede editar el producto, pero no sus precios ni costos.'}</p>
                )}
                <Field label="Cantidad mínima mayor"><input value={form.wholesaleMinQty} onChange={patch('wholesaleMinQty')} readOnly={!priceOpen} className="field" inputMode="decimal" /></Field>
                {canSeeMargins && (priceOpen || costOpen) && formSale > 0 ? <p className="text-xs text-slate-400 sm:col-span-2">Margen {marginPercent(formProfit, formSale).toFixed(1)}% · ganancia {formatMoney(formProfit, locale, currency)} por {unitName}</p> : null}
              </div>
              <Field label={`${multiWarehouse ? 'Stock en este almacén' : 'Stock'} (${baseUnit(form.unit) === 'Unidad' ? 'unidades' : (UNIT_LABELS[form.unit] ?? form.unit).toLowerCase()})`}><input value={form.stock} onChange={patch('stock')} className="field" inputMode="decimal" required readOnly={Boolean(editing) && !canAdjust && !canDecrease} /></Field>
              <fieldset disabled={lockDetails} className="contents">
              <Field label="Stock mínimo"><input value={form.minStock} onChange={patch('minStock')} className="field" inputMode="decimal" required /></Field>
              {expirations ? <Field label="Fecha de vencimiento"><input type="date" value={form.expiresAt} onChange={patch('expiresAt')} className="field" /></Field> : null}
              {warranties ? (
                <Field label="Días de garantía">
                  <input value={form.warrantyDays} onChange={patch('warrantyDays')} className="field" inputMode="numeric" placeholder="Sin garantía" />
                  <span className="mt-1 block text-xs text-slate-400">Ejemplo: 90. Déjalo vacío si el producto no tiene garantía.</span>
                </Field>
              ) : null}
              </fieldset>
            </div>
            <div className="mt-4 rounded-2xl bg-white/5 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <ProductThumb photo={clearPhoto ? undefined : photo} name={form.name || 'Producto'} className="h-20 w-20" />
                <div className="flex-1">
                  <p className="text-sm font-medium">Foto del producto</p>
                  <p className="text-xs text-slate-400">{compressing ? 'Comprimiendo…' : photoInfo || 'Se convertirá a WebP al seleccionarla.'}</p>
                  {lockDetails ? <p className="mt-2 text-xs text-slate-400">Tu usuario no puede editar el nombre ni la foto.</p> : <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm">
                    <ImagePlus className="h-4 w-4" />
                    Elegir foto
                    <input type="file" accept="image/*" className="hidden" onChange={(event) => void handlePhoto(event.target.files?.[0])} />
                  </label>}
                </div>
              </div>
            </div>
            {form.barcode ? <div className="mt-4 flex justify-center rounded-2xl bg-white p-3"><BarcodeView value={form.barcode} /></div> : null}
            {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
            <button type="submit" disabled={saving || compressing} className="neon-ember mt-4 w-full rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? 'Guardando…' : 'Guardar producto'}
            </button>
          </form>
        </div>
      ) : null}

      {scanner ? <BarcodeScanner onScan={handleScan} onClose={() => setScanner(null)} /> : null}

      {move ? (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4">
          <div className="glass w-full max-w-md rounded-3xl p-5">
            <h3 className="text-lg font-semibold">{move.type === 'in' ? 'Ingreso de stock' : 'Salida de stock'}</h3>
            <p className="mt-1 text-sm text-slate-400">{move.product.name} · stock {move.product.stock}</p>
            <div className="mt-4 grid gap-3">
              <input value={moveQty} onChange={(event) => setMoveQty(event.target.value)} className="field" inputMode="decimal" placeholder="Cantidad" />
              <input value={moveReason} onChange={(event) => setMoveReason(event.target.value)} className="field" placeholder="Motivo" />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              <div className="flex gap-2">
                <button type="button" onClick={() => void handleMove()} className="flex-1 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Confirmar</button>
                <button type="button" onClick={() => setMove(null)} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Metric({ label, value, hint, accent = false }: { label: string; value: string; hint: string; accent?: boolean }) {
  return (
    <article className={`glass rounded-3xl p-4 ${accent ? 'ring-1 ring-orange-400/30' : ''}`}>
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </article>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-400">{label}</span>
      {children}
    </label>
  )
}
