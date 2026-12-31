import { Banknote, Boxes, Percent, Receipt, TrendingUp, Truck } from 'lucide-react'
import { marginPercent, type profitSummary } from '../lib/finance'
import { ExecutiveCard } from './ExecutiveCard'

type Summary = ReturnType<typeof profitSummary>

export function ExecutiveSummary({ summary, tickets, purchases, invested, money, show, scoped = false }: {
  summary: Summary
  tickets: number
  purchases: number
  invested: number
  money: (value: number) => string
  show: { sales: boolean; margins: boolean; investment: boolean; purchases: boolean; expenses: boolean }
  scoped?: boolean
}) {
  const grossMargin = marginPercent(summary.gross, summary.revenue)
  const netMargin = marginPercent(summary.net, summary.revenue)
  const scopedHint = 'No se incluye al filtrar ventas'
  return (
    <section className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3" aria-label="Resumen ejecutivo">
      {show.sales ? <ExecutiveCard icon={Banknote} label="Ventas" value={money(summary.salesTotal)} tone="cyan" badge={`${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}`} hint={`Ticket promedio ${money(tickets ? summary.salesTotal / tickets : 0)}${summary.returnsTotal ? ` · devoluciones ${money(summary.returnsTotal)}` : ''}`} /> : null}
      {show.margins ? <ExecutiveCard icon={TrendingUp} label="Ganancias" value={money(summary.net)} tone={summary.net < 0 ? 'rose' : 'emerald'} badge="Neta" hint={`Bruta ${money(summary.gross)}${summary.tax ? ' sin impuestos' : ''} · costo ${money(summary.cost)}${summary.payroll ? ` · nóminas ${money(summary.payroll)}` : ''}`} /> : null}
      {show.margins ? <ExecutiveCard icon={Percent} label="Márgenes" value={`${grossMargin.toFixed(1)}%`} tone="violet" badge="Bruto" progress={grossMargin} hint={`Margen neto ${netMargin.toFixed(1)}%`} /> : null}
      {show.investment ? <ExecutiveCard icon={Boxes} label="Inversión" value={money(invested)} tone="sky" hint="Capital invertido en el inventario actual" /> : null}
      {show.purchases ? <ExecutiveCard icon={Truck} label="Compras" value={money(purchases)} tone="amber" hint={scoped ? scopedHint : 'Compras registradas en el periodo'} /> : null}
      {show.expenses ? <ExecutiveCard icon={Receipt} label="Gastos" value={money(summary.expenses)} tone="rose" hint={scoped ? scopedHint : summary.revenue > 0 ? `${marginPercent(summary.expenses, summary.revenue).toFixed(1)}% de las ventas` : 'Gastos registrados en el periodo'} /> : null}
    </section>
  )
}
