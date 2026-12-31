import { useLiveQuery } from 'dexie-react-hooks'
import { Gift, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { comboStatus, deleteCombo, saveCombo } from '../db/operations'
import { formatDate, fromDateInput, toDateInput } from '../lib/dates'
import { marginPercent } from '../lib/finance'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { comboRegularPrice, promoLabel, promoPrice, promoStats } from '../lib/promotions'
import { baseUnit, type Combo } from '../types'
import { useShowMore } from './ShowMore'

interface DraftLine {
  productId: string
  qty: string
}

const STATUS: Record<ReturnType<typeof comboStatus>, { label: string; className: string }> = {
  active: { label: 'Vigente', className: 'status-ok' },
  scheduled: { label: 'Programado', className: 'status-low' },
  expired: { label: 'Vencido', className: 'status-out' },
  paused: { label: 'Pausado', className: 'bg-white/10 text-slate-300' },
}

function blank() {
  const now = Date.now()
  return {
    name: '',
    kind: 'product' as 'combo' | 'product',
    discountType: 'percent' as 'fixed' | 'percent',
    percent: '10',
    price: '',
    startsAt: toDateInput(now),
    endsAt: toDateInput(now + 7 * 86_400_000),
    active: true,
    lines: [{ productId: '', qty: '1' }] as DraftLine[],
  }
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`rounded-xl px-2 py-2 text-sm ${value === id ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{text}</button>
      ))}
    </div>
  )
}

export function CombosPanel() {
  const session = useSession()
  const canEdit = session.can('combos')
  const seeMargins = session.can('profits')
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const combos = useLiveQuery(() => db.combos.toArray(), [], [])
  const sales = useLiveQuery(() => db.sales.toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const movements = useLiveQuery(() => db.cashMovements.toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const [draft, setDraft] = useState(blank)
  const [editingId, setEditingId] = useState<number | undefined>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const money = (value: number) => formatMoney(value, locale, currency)
  const productMap = useMemo(() => new Map((products ?? []).map((item) => [item.id, item])), [products])
  const single = draft.kind === 'product'

  const regular = roundMoney(draft.lines.reduce((sum, line) => {
    const product = productMap.get(Number(line.productId))
    return sum + (product ? product.salePrice * (single ? 1 : Number.parseFloat(line.qty) || 0) : 0)
  }, 0))
  const percent = Number.parseFloat(draft.percent) || 0
  const special = promoPrice({ price: parseMoney(draft.price), discountType: draft.discountType, discountPercent: percent }, regular)
  const cost = roundMoney(draft.lines.reduce((sum, line) => {
    const product = productMap.get(Number(line.productId))
    return sum + (product ? product.purchasePrice * (single ? 1 : Number.parseFloat(line.qty) || 0) : 0)
  }, 0))
  const profit = roundMoney(special - cost)
  const seeCost = seeMargins || session.can('profits')
  const sorted = useMemo(() => [...(combos ?? [])].sort((a, b) => b.updatedAt - a.updatedAt), [combos])
  const stats = useMemo(() => new Map(sorted.map((combo) => [combo.id, promoStats(combo, sales ?? [], returns ?? [], movements ?? [])])), [sorted, sales, returns, movements])
  const paged = useShowMore(sorted, 6)

  function setLine(index: number, patch: Partial<DraftLine>) {
    setDraft((current) => {
      const lines = current.lines.map((line, i) => (i === index ? { ...line, ...patch } : line))
      let name = current.name
      if (current.kind === 'product' && patch.productId !== undefined) {
        const previous = productMap.get(Number(current.lines[0]?.productId))
        const next = productMap.get(Number(patch.productId))
        if (!name.trim() || (previous && name === `Promo ${previous.name}`)) name = next ? `Promo ${next.name}` : ''
      }
      return { ...current, lines, name }
    })
  }

  function setKind(kind: 'combo' | 'product') {
    setDraft((current) => {
      const first = current.lines[0] ?? { productId: '', qty: '1' }
      const lines = kind === 'product' ? [{ ...first, qty: '1' }] : current.lines.length > 1 ? current.lines : [first, { productId: '', qty: '1' }]
      return { ...current, kind, lines }
    })
  }

  function reset() {
    setDraft(blank())
    setEditingId(undefined)
    setError('')
  }

  function edit(combo: Combo) {
    setEditingId(combo.id)
    setDraft({
      name: combo.name,
      kind: combo.kind ?? 'combo',
      discountType: combo.discountType ?? 'fixed',
      percent: String(combo.discountPercent ?? 10),
      price: String(combo.price),
      startsAt: combo.startsAt,
      endsAt: combo.endsAt,
      active: combo.active,
      lines: combo.items.map((item) => ({ productId: String(item.productId), qty: String(item.qty) })),
    })
    setError('')
    setNotice('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      await saveCombo({
        id: editingId,
        name: draft.name,
        kind: draft.kind,
        discountType: draft.discountType,
        discountPercent: draft.discountType === 'percent' ? percent : undefined,
        price: special,
        startsAt: draft.startsAt,
        endsAt: draft.endsAt,
        active: draft.active,
        items: draft.lines
          .filter((line) => line.productId)
          .map((line) => ({ productId: Number(line.productId), name: '', qty: single ? 1 : Number.parseFloat(line.qty) || 0 })),
      })
      reset()
      setNotice(single ? 'Promoción guardada. Se aplicará automáticamente al vender el producto durante su vigencia.' : 'Combo guardado. Aparecerá en el Punto de Venta durante su vigencia.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la promoción.')
    }
  }

  async function toggle(combo: Combo) {
    setError('')
    try {
      await saveCombo({ ...combo, active: !combo.active })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la promoción.')
    }
  }

  async function remove(combo: Combo) {
    if (!combo.id || !window.confirm(`¿Eliminar ${combo.name}?`)) return
    await deleteCombo(combo.id)
    if (editingId === combo.id) reset()
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[0.9fr_1.1fr]">
      {canEdit ? (
        <form onSubmit={(event) => void submit(event)} className="glass min-w-0 space-y-3 self-start rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">{editingId ? 'Editar promoción' : 'Nuevo combo o promoción'}</h3>
            {editingId ? <button type="button" onClick={reset} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cancelar</button> : null}
          </div>
          <Choice label="Tipo de promoción" value={draft.kind} options={[['product', 'Promoción de producto'], ['combo', 'Combo de productos']]} onChange={setKind} />
          <label className="block text-sm">
            <span className="mb-1 block text-slate-400">{single ? 'Nombre de la promoción' : 'Nombre del combo'}</span>
            <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="field" placeholder={single ? 'Ej. Semana de herramientas' : 'Ej. Kit de plomería'} required />
          </label>
          <div className="space-y-2">
            <p className="text-sm text-slate-400">{single ? 'Producto en promoción' : 'Productos incluidos'}</p>
            {draft.lines.map((line, index) => {
              const product = productMap.get(Number(line.productId))
              return (
                <div key={index} className="flex gap-2">
                  <select aria-label={single ? 'Producto en promoción' : `Producto ${index + 1} del combo`} value={line.productId} onChange={(event) => setLine(index, { productId: event.target.value })} className="field min-w-0 flex-1">
                    <option value="">Elige un producto</option>
                    {(products ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  {single ? null : (
                    <>
                      <div className="w-24 shrink-0">
                        <input aria-label={`Cantidad ${index + 1} del combo`} title={baseUnit(product?.unit)} value={line.qty} onChange={(event) => setLine(index, { qty: event.target.value })} className="field" inputMode="decimal" />
                      </div>
                      <button type="button" aria-label={`Quitar producto ${index + 1}`} disabled={draft.lines.length === 1} onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, i) => i !== index) })} className="rounded-xl bg-white/10 px-3 disabled:opacity-40">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              )
            })}
            {single ? null : (
              <button type="button" onClick={() => setDraft({ ...draft, lines: [...draft.lines, { productId: '', qty: '1' }] })} className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-2 text-xs">
                <Plus className="h-3.5 w-3.5" /> Agregar producto
              </button>
            )}
          </div>
          <Choice label="Tipo de descuento" value={draft.discountType} options={[['percent', 'Porcentaje (%)'], ['fixed', 'Precio Especial fijo']]} onChange={(discountType) => setDraft({ ...draft, discountType })} />
          {draft.discountType === 'percent' ? (
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Descuento (%)</span>
              <input value={draft.percent} onChange={(event) => setDraft({ ...draft, percent: event.target.value })} className="field" inputMode="decimal" required />
            </label>
          ) : (
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Precio especial</span>
              <input value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} className="field" inputMode="decimal" required />
            </label>
          )}
          <div className="rounded-2xl border border-white/10 p-3" aria-live="polite" aria-label="Resumen de rentabilidad">
            <dl className={`grid gap-2 ${seeCost ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1'}`}>
              {seeCost ? (
                <div className="rounded-xl bg-white/5 p-2.5">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">Costo total</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">{money(cost)}</dd>
                </div>
              ) : null}
              <div className="rounded-xl bg-white/5 p-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-slate-400">Precio de venta</dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-cyan-200">{money(special)}</dd>
              </div>
              {seeCost ? (
                <div className={`rounded-xl p-2.5 ${special > 0 && profit < 0 ? 'status-out' : 'bg-white/5'}`}>
                  <dt className="text-[11px] uppercase tracking-wide opacity-80">Margen de ganancia</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">{special > 0 ? `${money(profit)} · ${marginPercent(profit, special).toFixed(1)}%` : '—'}</dd>
                </div>
              ) : null}
            </dl>
            <p className="mt-2 text-xs text-slate-400">
              Precio regular: {money(regular)}
              {special > 0 && regular > 0 ? ` · Ahorro para el cliente: ${money(roundMoney(regular - special))}` : ''}
            </p>
            {seeCost && special > 0 && profit < 0 ? <p className="mt-1 text-xs status-text-out">Este precio está por debajo del costo.</p> : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Vigente desde</span>
              <input type="date" value={draft.startsAt} onChange={(event) => setDraft({ ...draft, startsAt: event.target.value })} className="field" required />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-slate-400">Vigente hasta</span>
              <input type="date" value={draft.endsAt} min={draft.startsAt} onChange={(event) => setDraft({ ...draft, endsAt: event.target.value })} className="field" required />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
            Promoción activa
          </label>
          {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
          {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
          <button type="submit" className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">{single ? 'Guardar promoción' : 'Guardar combo'}</button>
        </form>
      ) : null}

      <section className={`glass min-w-0 rounded-3xl p-5 ${canEdit ? '' : 'xl:col-span-2'}`}>
        <h3 className="text-lg font-semibold">Combos y promociones</h3>
        {seeMargins && sorted.length ? <p className="mt-1 text-xs text-slate-400">La ganancia neta descuenta la parte proporcional de los gastos registrados durante la vigencia de cada promoción.</p> : null}
        {sorted.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-white/10 px-4 py-12 text-center">
            <Gift className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-3 font-medium">Todavía no hay promociones</p>
            <p className="mt-1 text-sm text-slate-400">Crea un descuento por porcentaje o un precio especial y define sus fechas de vigencia.</p>
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {paged.page.map((combo) => {
              const status = STATUS[comboStatus(combo)]
              const base = comboRegularPrice(combo, productMap)
              const price = promoPrice(combo, base)
              const result = stats.get(combo.id)!
              const cells: [string, string, string?][] = [
                ['Vendido', `${result.qty}`, `${result.tickets} ${result.tickets === 1 ? 'ticket' : 'tickets'}`],
                ['Ingresos', money(result.revenue), result.discount > 0 ? `Descuento otorgado ${money(result.discount)}` : 'Sin ventas aún'],
                ...(seeMargins ? [
                  ['Ganancia bruta', money(result.gross), `Costo ${money(result.cost)} · ${marginPercent(result.gross, result.revenue).toFixed(1)}%`],
                  ['Ganancia neta', money(result.net), `Gastos asignados ${money(result.expenses)}`],
                ] as [string, string, string][] : []),
              ]
              return (
                <li key={combo.id} className="rounded-2xl bg-white/5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{combo.name}</p>
                      <p className="text-xs text-slate-400">{combo.kind === 'product' ? 'Producto' : 'Combo'} · {formatDate(fromDateInput(combo.startsAt), locale)} – {formatDate(fromDateInput(combo.endsAt), locale)}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <span className="rounded-full bg-amber-400/20 px-2 py-1 text-xs font-semibold text-amber-200">{promoLabel(combo)}</span>
                      <span className={`rounded-full px-2 py-1 text-xs ${status.className}`}>{status.label}</span>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-slate-300">{combo.kind === 'product' ? combo.items[0]?.name : combo.items.map((item) => `${item.qty} × ${item.name}`).join(' + ')}</p>
                  <p className="mt-2 text-lg font-semibold text-cyan-200">
                    {money(price)}
                    {base > price ? <span className="ml-2 text-xs font-normal text-slate-400 line-through">{money(base)}</span> : null}
                  </p>
                  <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={`Resultados de ${combo.name}`}>
                    {cells.map(([label, value, hint]) => (
                      <div key={label} className="min-w-0 rounded-xl bg-black/20 p-2.5">
                        <dt className="text-[11px] uppercase tracking-wide text-slate-400">{label}</dt>
                        <dd className="mt-0.5 truncate font-semibold tabular-nums">{value}</dd>
                        {hint ? <dd className="mt-0.5 text-[11px] leading-tight text-slate-500">{hint}</dd> : null}
                      </div>
                    ))}
                  </dl>
                  {canEdit ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => edit(combo)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Editar</button>
                      <button type="button" onClick={() => void toggle(combo)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">{combo.active ? 'Pausar' : 'Activar'}</button>
                      <button type="button" onClick={() => void remove(combo)} className="rounded-xl bg-white/10 px-3 py-2 text-xs text-orange-200">Eliminar</button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
        {paged.more}
      </section>
    </div>
  )
}
