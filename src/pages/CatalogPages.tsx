import { useLiveQuery } from 'dexie-react-hooks'
import { ImagePlus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useShowMore } from '../components/ShowMore'
import { db, getSettings } from '../db/database'
import { deleteCategory, saveCategory, saveWarehouse, setCategoryImage, transferStock } from '../db/catalog'
import { CategoryIcon } from '../components/CategoryIcon'
import { compressProductPhoto } from '../lib/image'
import { toStoredImage, type StoredImage } from '../lib/storedImage'
import { formatMoney, roundMoney } from '../lib/money'
import { productStatus } from '../db/operations'
import { InventoryFinance } from '../components/InventoryFinance'
import { useSession } from '../context/SessionContext'
import { baseUnit } from '../types'

export function WarehousesPage() {
  const session = useSession()
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const warehouses = useLiveQuery(() => db.warehouses.orderBy('name').toArray(), [], [])
  const stocks = useLiveQuery(() => db.warehouseStocks.toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [productId, setProductId] = useState('')
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [qty, setQty] = useState('1')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const active = (warehouses ?? []).filter((item) => item.active)
  const selected = (warehouses ?? []).find((item) => item.id === selectedId) ?? active[0]
  const productMap = useMemo(() => new Map((products ?? []).map((product) => [product.id, product])), [products])

  const rows = useMemo(() => {
    if (!selected?.id) return []
    return (stocks ?? [])
      .filter((item) => item.warehouseId === selected.id && item.qty !== 0)
      .map((item) => ({ ...item, product: productMap.get(item.productId) }))
      .filter((item) => item.product)
      .sort((a, b) => (a.product?.name ?? '').localeCompare(b.product?.name ?? ''))
  }, [selected, stocks, productMap])

  const stockPage = useShowMore(rows, 10, selected?.id)
  const warehousePage = useShowMore(warehouses ?? [], 8)

  async function handleSave() {
    setError('')
    try {
      const id = await saveWarehouse({
        id: editingId ?? undefined,
        name,
        address,
        active: true,
      })
      setEditingId(null)
      setName('')
      setAddress('')
      setSelectedId(id)
      setNotice('Almacén guardado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el almacén.')
    }
  }

  async function handleTransfer() {
    setError('')
    setNotice('')
    try {
      const from = (warehouses ?? []).find((item) => String(item.id) === fromId)
      const to = (warehouses ?? []).find((item) => String(item.id) === toId)
      if (!from || !to) throw new Error('Elige el almacén de origen y el de destino.')
      await transferStock(Number(productId), from.name, to.name, Number.parseFloat(qty) || 0)
      setNotice(`Traslado registrado de ${from.name} a ${to.name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo hacer el traslado.')
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Inventario</p>
        <h2 className="mt-1 text-3xl font-semibold">Almacenes</h2>
        <p className="mt-1 text-sm text-slate-400">Crea sucursales, revisa existencias por almacén y traslada mercancía.</p>
      </div>

      <InventoryFinance />

      <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <section className="glass rounded-3xl p-5">
          <h3 className="text-lg font-semibold">{editingId ? 'Editar almacén' : 'Nuevo almacén'}</h3>
          <div className="mt-4 grid gap-3">
            <input value={name} onChange={(event) => setName(event.target.value)} className="field" placeholder="Nombre de la sucursal" />
            <input value={address} onChange={(event) => setAddress(event.target.value)} className="field" placeholder="Dirección o referencia" />
            <button type="button" onClick={() => void handleSave()} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">
              {editingId ? 'Guardar cambios' : 'Crear almacén'}
            </button>
          </div>
          <ul className="mt-4 space-y-2">
            {warehousePage.page.map((warehouse) => {
              const units = roundMoney((stocks ?? []).filter((item) => item.warehouseId === warehouse.id).reduce((sum, item) => sum + item.qty, 0))
              const value = (stocks ?? [])
                .filter((item) => item.warehouseId === warehouse.id)
                .reduce((sum, item) => sum + (productMap.get(item.productId)?.purchasePrice ?? 0) * item.qty, 0)
              return (
                <li key={warehouse.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(warehouse.id ?? null)}
                    className={`w-full rounded-2xl px-3 py-3 text-left ${selected?.id === warehouse.id ? 'bg-cyan-400/15' : 'bg-white/5'}`}
                  >
                    <p className="font-medium">{warehouse.name}</p>
                    <p className="text-xs text-slate-400">
                      {units} unidades
                      {session.can('profits') ? ` · ${formatMoney(value, locale, currency)}` : ''}
                      {warehouse.address ? ` · ${warehouse.address}` : ''}
                    </p>
                  </button>
                  <button
                    type="button"
                    className="mt-1 text-xs text-cyan-200"
                    onClick={() => {
                      setEditingId(warehouse.id ?? null)
                      setName(warehouse.name)
                      setAddress(warehouse.address ?? '')
                    }}
                  >
                    Editar
                  </button>
                </li>
              )
            })}
          </ul>
          {warehousePage.more}
        </section>

        <div className="space-y-4">
          <section className="glass rounded-3xl p-5">
            <h3 className="text-lg font-semibold">Stock en {selected?.name ?? 'almacén'}</h3>
            {rows.length === 0 ? <p className="mt-3 text-sm text-slate-400">Este almacén no tiene existencias.</p> : (
              <ul className="mt-3 space-y-2">
                {stockPage.page.map((row) => (
                  <li key={row.id} className="flex justify-between rounded-2xl bg-white/5 px-3 py-2 text-sm">
                    <span>{row.product?.name}</span>
                    <span>{row.qty} {baseUnit(row.product?.unit)}</span>
                  </li>
                ))}
              </ul>
            )}
            {stockPage.more}
          </section>

          <section className="glass rounded-3xl p-5">
            <h3 className="text-lg font-semibold">Traslado entre almacenes</h3>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <select value={productId} onChange={(event) => setProductId(event.target.value)} className="field">
                <option value="">Producto</option>
                {(products ?? []).map((product) => (
                  <option key={product.id} value={product.id}>{product.name}</option>
                ))}
              </select>
              <input value={qty} onChange={(event) => setQty(event.target.value)} className="field" inputMode="decimal" placeholder="Cantidad en unidad base" />
              <select value={fromId} onChange={(event) => setFromId(event.target.value)} className="field">
                <option value="">Origen</option>
                {active.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
              <select value={toId} onChange={(event) => setToId(event.target.value)} className="field">
                <option value="">Destino</option>
                {active.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
            </div>
            <button type="button" onClick={() => void handleTransfer()} className="mt-3 rounded-2xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white">
              Trasladar
            </button>
          </section>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
    </div>
  )
}

export function CategoriesPage() {
  const session = useSession()
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), [], [])
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [image, setImage] = useState<StoredImage | undefined>()
  const [imageChanged, setImageChanged] = useState(false)
  const [busy, setBusy] = useState(false)
  const paged = useShowMore(categories ?? [], 12)

  function resetForm() {
    setName('')
    setEditingId(null)
    setImage(undefined)
    setImageChanged(false)
  }

  async function pickImage(file?: File) {
    if (!file) return
    setError('')
    setBusy(true)
    try {
      setImage(await toStoredImage((await compressProductPhoto(file)).blob))
      setImageChanged(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la imagen.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSave() {
    setError('')
    try {
      await saveCategory(name, editingId ?? undefined, imageChanged ? { value: image } : undefined)
      resetForm()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la categoría.')
    }
  }

  async function handleImage(id: number, file?: File) {
    setError('')
    try {
      await setCategoryImage(id, file ? await toStoredImage((await compressProductPhoto(file)).blob) : undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la imagen.')
    }
  }

  async function handleDelete(id: number, label: string) {
    if (!window.confirm(`¿Eliminar la categoría ${label}? Los productos pasarán a General.`)) return
    setError('')
    try {
      await deleteCategory(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la categoría.')
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Inventario</p>
        <h2 className="mt-1 text-3xl font-semibold">Categorías</h2>
        <p className="mt-1 text-sm text-slate-400">Crea, renombra o elimina categorías y agrega la imagen que se verá en el punto de venta. Al eliminar una, sus productos pasan a General.</p>
      </div>
      {editingId || session.can('categoryCreate') ? <section className="glass rounded-3xl p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <CategoryIcon name={name || 'Categoría'} image={image} className="h-14 w-14" />
          <input value={name} onChange={(event) => setName(event.target.value)} className="field min-w-0 flex-1" placeholder="Nombre de la categoría" aria-label="Nombre de la categoría" />
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm">
              <ImagePlus className="h-4 w-4" />
              {busy ? 'Comprimiendo…' : image ? 'Cambiar imagen' : 'Subir imagen'}
              <input type="file" accept="image/*" className="sr-only" aria-label="Imagen de la categoría" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void pickImage(file) }} />
            </label>
            {image ? <button type="button" onClick={() => { setImage(undefined); setImageChanged(true) }} className="rounded-2xl bg-white/10 px-3 py-3 text-sm">Quitar</button> : null}
            <button type="button" disabled={busy} onClick={() => void handleSave()} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
              {editingId ? 'Guardar cambios' : 'Crear categoría'}
            </button>
            {editingId ? <button type="button" onClick={resetForm} className="rounded-2xl bg-white/10 px-3 py-3 text-sm">Cancelar</button> : null}
          </div>
        </div>
        {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
      </section> : error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {paged.page.map((category) => {
          const items = (products ?? []).filter((product) => product.category === category.name)
          const low = items.filter((item) => productStatus(item) === 'Stock bajo')
          const out = items.filter((item) => productStatus(item) === 'Agotado')
          return (
            <article key={category.id} className="glass rounded-3xl p-4">
              <div className="flex items-center gap-3">
                <CategoryIcon name={category.name} image={category.image} className="h-14 w-14" />
                <div>
                  <h3 className="font-semibold">{category.name}</h3>
                  <p className="text-sm text-slate-400">{items.length} productos</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                {low.length ? <span className="status-low inline-flex items-center gap-1.5 rounded-full px-2 py-1"><span className="status-dot h-1.5 w-1.5 rounded-full" />{low.length} stock bajo</span> : null}
                {out.length ? <span className="status-out inline-flex items-center gap-1.5 rounded-full px-2 py-1"><span className="status-dot h-1.5 w-1.5 rounded-full" />{out.length} {out.length === 1 ? 'agotado' : 'agotados'}</span> : null}
                {!low.length && !out.length ? <span className="status-ok rounded-full px-2 py-1">Sin alertas de stock</span> : null}
              </div>
              {low.length || out.length ? (
                <ul className="mt-2 space-y-1">
                  {[...out, ...low].slice(0, 3).map((item) => (
                    <li key={item.id} className={`flex justify-between gap-2 rounded-lg px-2 py-1 text-xs ${item.stock <= 0 ? 'stock-row-out status-text-out' : 'stock-row-low status-text-low'}`}>
                      <span className="truncate">{item.name}</span>
                      <span className="shrink-0">{item.stock <= 0 ? 'Agotado' : `${item.stock} ${baseUnit(item.unit)}`}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {session.can('categoryEdit') ? <>
                <label className="cursor-pointer rounded-xl bg-white/10 px-3 py-2 text-xs">
                  {category.image ? 'Cambiar imagen' : 'Subir imagen'}
                  <input type="file" accept="image/*" className="sr-only" aria-label={`Imagen de ${category.name}`} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file && category.id) void handleImage(category.id, file) }} />
                </label>
                {category.image ? <button type="button" className="rounded-xl bg-white/10 px-3 py-2 text-xs" onClick={() => category.id && void handleImage(category.id)}>Quitar imagen</button> : null}
                <button
                  type="button"
                  className="rounded-xl bg-white/10 px-3 py-2 text-xs"
                  onClick={() => {
                    setEditingId(category.id ?? null)
                    setName(category.name)
                    setImage(category.image)
                    setImageChanged(false)
                  }}
                >
                  Editar
                </button>
                </> : null}
                {session.can('categoryDelete') ? <button type="button" className="rounded-xl bg-white/10 px-3 py-2 text-xs text-orange-200" onClick={() => category.id && void handleDelete(category.id, category.name)}>
                  Eliminar
                </button> : null}
              </div>
            </article>
          )
        })}
      </div>
      {paged.more}
    </div>
  )
}

export function ExpirationsPage() {
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const multiWarehouse = settings?.modules?.multiWarehouse !== false
  const dated = (products ?? [])
    .filter((product) => product.expiresAt)
    .sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? ''))
  const paged = useShowMore(dated, 12)

  return (
    <CatalogShell title="Vencimientos" subtitle="Productos con fecha de caducidad registrada." footer={paged.more}>
      {dated.length === 0 ? <p className="text-sm text-slate-400">Ningún producto tiene fecha de vencimiento.</p> : null}
      {paged.page.map((product) => (
        <SummaryCard
          key={product.id}
          title={product.name}
          lines={[product.expiresAt ?? '', multiWarehouse ? `${product.stock} en ${product.warehouse}` : `${product.stock} en stock`, productStatus(product)]}
        />
      ))}
    </CatalogShell>
  )
}

function CatalogShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Inventario</p>
        <h2 className="mt-1 text-3xl font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>
      {footer}
    </div>
  )
}

function SummaryCard({ title, lines }: { title: string; lines: string[] }) {
  return (
    <article className="glass rounded-3xl p-4">
      <h3 className="font-semibold">{title}</h3>
      {lines.map((line) => (
        <p key={line} className="mt-1 text-sm text-slate-400">{line}</p>
      ))}
    </article>
  )
}
