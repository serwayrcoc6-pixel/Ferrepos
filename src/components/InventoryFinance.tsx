import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { periodRange } from '../lib/dates'
import { profitSummary, stockFinance } from '../lib/finance'
import { formatMoney } from '../lib/money'

type Period = 'all' | 'today' | 'week' | 'month' | 'year'

const PERIODS: [Period, string][] = [
  ['all', 'Todo el historial'],
  ['today', 'Hoy'],
  ['week', 'Esta semana'],
  ['month', 'Este mes'],
  ['year', 'Este año'],
]

export function InventoryFinance() {
  const session = useSession()
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const sales = useLiveQuery(() => db.sales.toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const movements = useLiveQuery(() => db.cashMovements.toArray(), [], [])
  const payroll = useLiveQuery(() => db.payrollPayments.toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const [period, setPeriod] = useState<Period>('all')
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const money = (value: number) => formatMoney(value, locale, currency)

  const stock = useMemo(() => stockFinance(products ?? []), [products])
  const profit = useMemo(() => {
    const range = period === 'all' ? { start: -Infinity, end: Infinity } : periodRange(period)
    const inRange = (item: { createdAt: number }) => item.createdAt >= range.start && item.createdAt <= range.end
    return profitSummary((sales ?? []).filter(inRange), (returns ?? []).filter(inRange), (movements ?? []).filter(inRange), (payroll ?? []).filter(inRange), sales ?? [])
  }, [sales, returns, movements, payroll, period])

  const seeInvestment = session.can('reportInvestment')
  const seeProfits = session.can('profits')
  if (!seeInvestment && !seeProfits) return null

  const cards = [
    ...(seeInvestment ? [{ label: 'Capital invertido en stock', value: stock.invested, hint: 'Costo × existencias actuales' }] : []),
    ...(seeProfits ? [
      { label: 'Ganancia potencial sin vender aún', value: stock.potential, hint: `Valor de venta ${money(stock.saleValue)} · margen ${stock.margin.toFixed(1)}%` },
      { label: 'Ganancia bruta', value: profit.gross, hint: `Ventas${profit.tax ? ' sin impuestos' : ''} ${money(profit.revenue)} − costo ${money(profit.cost)}` },
      { label: 'Ganancia neta', value: profit.net, hint: `Ganancia bruta − gastos ${money(profit.expenses)}${profit.payroll ? ` − nóminas ${money(profit.payroll)}` : ''}` },
    ] : []),
  ]

  return (
    <section className="glass rounded-3xl p-4" aria-label="Resumen financiero de inventario">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Resumen financiero</h3>
        {seeProfits ? <label className="flex items-center gap-2 text-xs text-slate-400">
          <span className="whitespace-nowrap">Ganancias de</span>
          <select value={period} onChange={(event) => setPeriod(event.target.value as Period)} className="field">
            {PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <article key={card.label} className="rounded-2xl bg-white/5 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-400">{card.label}</p>
            <p className={`mt-2 text-2xl font-semibold ${card.value < 0 ? 'status-text-out' : ''}`}>{money(card.value)}</p>
            <p className="mt-1 text-xs text-slate-500">{card.hint}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
