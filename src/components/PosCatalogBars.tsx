import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, LayoutGrid, Sparkles, TrendingUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { lineBaseQty } from '../db/catalog'
import { db } from '../db/database'
import { periodRange } from '../lib/dates'
import { roundMoney } from '../lib/money'
import type { Product } from '../types'
import { CategoryIcon } from './CategoryIcon'
import { ProductThumb } from './ProductThumb'

export function PromoBadge({ label = 'Promoción' }: { label?: string }) {
  return <span className="promo-badge"><Sparkles className="h-3 w-3" />{label}</span>
}

export function CategoryBar({ products, value, onChange }: { products: Product[]; value: string; onChange: (name: string) => void }) {
  const categories = useLiveQuery(() => db.categories.toArray(), [], [])
  const list = useMemo(() => {
    const counts = new Map<string, number>()
    for (const product of products) counts.set(product.category || 'General', (counts.get(product.category || 'General') ?? 0) + 1)
    const images = new Map((categories ?? []).map((item) => [item.name, item.image]))
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([name, count]) => ({ name, count, image: images.get(name) }))
  }, [products, categories])

  const chip = (active: boolean) => `flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${active ? 'bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`

  return (
    <div role="group" aria-label="Categorías" className="no-scrollbar mt-2 flex shrink-0 gap-1.5 overflow-x-auto pb-1">
      <button type="button" aria-pressed={value === ''} onClick={() => onChange('')} className={chip(value === '')}>
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/10"><LayoutGrid className="h-4 w-4" /></span>
        Todas
      </button>
      {list.map((item) => (
        <button key={item.name} type="button" aria-pressed={value === item.name} onClick={() => onChange(value === item.name ? '' : item.name)} className={chip(value === item.name)}>
          <CategoryIcon name={item.name} image={item.image} />
          <span className="whitespace-nowrap">{item.name}</span>
          <span className="text-[10px] text-slate-400">{item.count}</span>
        </button>
      ))}
    </div>
  )
}

type Range = 'today' | 'week' | 'month'
const RANGES: [Range, string][] = [['today', 'Día'], ['week', 'Semana'], ['month', 'Mes']]

export function BestSellers({ products, onPick, money, promoIds }: { products: Product[]; onPick: (product: Product) => void; money: (value: number) => string; promoIds: Set<number> }) {
  const [open, setOpen] = useState(true)
  const [range, setRange] = useState<Range>('today')
  const data = useLiveQuery(async () => {
    const { start } = periodRange(range)
    const [sales, returns] = await Promise.all([db.sales.where('createdAt').aboveOrEqual(start).toArray(), db.returns.where('createdAt').aboveOrEqual(start).toArray()])
    const totals = new Map<number, number>()
    const add = (items: (typeof sales)[number]['items'], sign: number) => {
      for (const item of items) {
        if (item.components) for (const part of item.components) totals.set(part.productId, (totals.get(part.productId) ?? 0) + sign * part.qty * item.qty)
        else totals.set(item.productId, (totals.get(item.productId) ?? 0) + sign * lineBaseQty(item))
      }
    }
    for (const sale of sales) add(sale.items, 1)
    for (const entry of returns) add(entry.items, -1)
    return totals
  }, [range])

  const top = useMemo(() => {
    if (!data) return []
    return products
      .map((product) => ({ product, qty: roundMoney(data.get(product.id ?? 0) ?? 0) }))
      .filter((item) => item.qty > 0)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 8)
  }, [data, products])

  return (
    <section aria-label="Productos más vendidos" className="mt-1 shrink-0 rounded-xl bg-white/5 px-2 py-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="flex items-center gap-1.5 text-xs font-semibold">
          <TrendingUp className="h-4 w-4 text-cyan-300" />
          Productos más vendidos
          <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
        </button>
        {open ? (
          <div className="ml-auto flex rounded-lg bg-black/20 p-0.5 text-[11px]" role="group" aria-label="Periodo de más vendidos">
            {RANGES.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={range === id} onClick={() => setRange(id)} className={`rounded-md px-2.5 py-1 ${range === id ? 'bg-cyan-400 font-semibold text-slate-950' : 'text-slate-300'}`}>{label}</button>
            ))}
          </div>
        ) : null}
      </div>
      {open ? (
        top.length === 0 ? <p className="px-1 pt-2 text-xs text-slate-400">Aún no hay ventas en este periodo.</p> : (
          <ul className="no-scrollbar mt-1.5 flex gap-2 overflow-x-auto p-0.5">
            {top.map(({ product, qty }, index) => (
              <li key={product.id} className="shrink-0">
                <button type="button" onClick={() => onPick(product)} className={`flex w-44 items-center gap-2 rounded-xl bg-white/5 p-1.5 text-left transition hover:bg-white/10 ${promoIds.has(product.id ?? 0) ? 'promo-card' : ''}`}>
                  <ProductThumb photo={product.photo} name={product.name} className="h-8 w-8 shrink-0" />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium">{index + 1}. {product.name}</span>
                    <span className="block text-[10px] text-slate-400">{qty} vendidos · {money(product.salePrice)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  )
}
