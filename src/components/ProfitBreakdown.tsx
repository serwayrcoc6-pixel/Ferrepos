import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, CalendarCheck, Calculator } from 'lucide-react'
import { useMemo, useState } from 'react'
import { db } from '../db/database'
import { toDateInput } from '../lib/dates'
import { monthlyCloses, type ProfitSummary } from '../lib/finance'
import { roundMoney } from '../lib/money'

export interface PartnerCut {
  name: string
  share: number
}

function monthLabel(start: number, locale: string) {
  const label = new Date(start).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function ProfitBreakdown({ summary, money, locale, partners = [], reservePercent = 0, onSelectMonth, embedded = false }: {
  summary: ProfitSummary
  money: (value: number) => string
  locale: string
  partners?: PartnerCut[]
  reservePercent?: number
  onSelectMonth?: (from: string, to: string) => void
  embedded?: boolean
}) {
  const [now] = useState(() => new Date())
  const data = useLiveQuery(async () => {
    const since = new Date(now.getFullYear(), now.getMonth() - 5, 1).getTime()
    const [sales, returns, movements, payments] = await Promise.all([
      db.sales.where('createdAt').aboveOrEqual(since).toArray(),
      db.returns.where('createdAt').aboveOrEqual(since).toArray(),
      db.cashMovements.where('createdAt').aboveOrEqual(since).toArray(),
      db.payrollPayments.where('createdAt').aboveOrEqual(since).toArray(),
    ])
    const known = new Set(sales.map((sale) => sale.id))
    const missing = [...new Set(returns.map((entry) => entry.saleId).filter((id) => !known.has(id)))]
    const earlier = (await db.sales.bulkGet(missing)).filter((sale) => sale !== undefined)
    return { sales, returns, movements, payments, lookup: [...sales, ...earlier] }
  }, [now])
  const months = useMemo(() => (data ? monthlyCloses(data, 6, now) : []), [data, now])
  const reserve = summary.net > 0 ? roundMoney(summary.net * reservePercent / 100) : 0
  const distributable = roundMoney(summary.net - reserve)
  const steps: { label: string; value: number; op?: string; total?: boolean }[] = [
    ...(summary.tax ? [{ label: 'Ventas cobradas', value: summary.billed }, summary.tax < 0 ? { label: 'Impuestos devueltos', value: -summary.tax, op: '+' } : { label: 'Impuestos', value: summary.tax, op: '−' }] : []),
    { label: summary.tax ? 'Ventas sin impuestos' : 'Ventas', value: summary.revenue, op: summary.tax ? '=' : undefined, total: Boolean(summary.tax) },
    { label: 'Costo de productos', value: summary.cost, op: '−' },
    { label: 'Gastos operativos', value: summary.expenses, op: '−' },
    { label: 'Ganancia operativa', value: summary.operating, op: '=', total: true },
    { label: 'Nóminas empleados', value: summary.payroll, op: '−' },
    { label: 'Utilidad neta real', value: summary.net, op: '=', total: true },
  ]
  return (
    <section className={embedded ? 'space-y-4' : 'glass space-y-4 rounded-3xl p-4 sm:p-5'} aria-label="Utilidad neta real">
      <div>
        <h3 className="flex items-center gap-2 text-lg font-semibold"><Calculator className="h-5 w-5 text-cyan-300" />Utilidad neta real</h3>
        <p className="mt-1 text-xs text-slate-400">Ventas sin impuestos − costo de productos − gastos operativos − nóminas pagadas a empleados en el periodo.</p>
      </div>
      <ol className={`grid grid-cols-2 gap-2 md:grid-cols-3 ${summary.tax ? 'xl:grid-cols-4' : 'xl:grid-cols-6'}`}>
        {steps.map((step, index) => (
          <li key={step.label} className={`min-w-0 rounded-2xl p-3 ${index === steps.length - 1 ? 'bg-cyan-400/10 ring-1 ring-cyan-400/30' : step.total ? 'bg-white/10' : 'bg-white/5'}`}>
            <p className="text-[11px] uppercase tracking-wide text-slate-400">{step.op ? `${step.op} ` : ''}{step.label}</p>
            <p className={`mt-1 truncate font-semibold tabular-nums ${step.total && step.value < 0 ? 'status-text-out' : ''}`}>{money(step.value)}</p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-2xl bg-white/5 px-3 py-2.5 text-sm" data-testid="profit-formula">
        <span>Ganancia operativa <strong className="tabular-nums">{money(summary.operating)}</strong></span>
        <span>− Nóminas empleados <strong className="tabular-nums">{money(summary.payroll)}</strong></span>
        {reserve ? <span>− Reserva <strong className="tabular-nums">{money(reserve)}</strong></span> : null}
        <span>= {partners.length ? 'Utilidad neta a repartir' : 'Utilidad neta real'} <strong className={`tabular-nums ${distributable < 0 ? 'status-text-out' : 'text-cyan-200'}`}>{money(distributable)}</strong></span>
        {partners.length ? <>
          <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden />
          {partners.map((partner) => (
            <span key={partner.name} className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs">{partner.name}: <strong className="tabular-nums">{money(roundMoney(distributable * partner.share / 100))}</strong> al {partner.share}%</span>
          ))}
        </> : null}
      </div>

      <div>
        <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><CalendarCheck className="h-4 w-4 text-cyan-300" />Cierre mensual automático</h4>
        {!data ? <p className="text-sm text-slate-400">Calculando cierres…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm" aria-label="Cierre mensual">
              <thead className="text-left text-xs text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Mes</th>
                  <th className="px-2 py-2 text-right font-medium">Ventas sin impuestos</th>
                  <th className="px-2 py-2 text-right font-medium">Impuestos</th>
                  <th className="px-2 py-2 text-right font-medium">Costo</th>
                  <th className="px-2 py-2 text-right font-medium">Gastos</th>
                  <th className="px-2 py-2 text-right font-medium">Nóminas</th>
                  <th className="py-2 pl-2 text-right font-medium">Utilidad neta</th>
                </tr>
              </thead>
              <tbody>
                {months.map((month) => (
                  <tr key={month.key} className="border-t border-white/5">
                    <td className="py-2 pr-3">
                      {onSelectMonth ? <button type="button" onClick={() => onSelectMonth(toDateInput(month.start), toDateInput(Math.min(month.end, now.getTime())))} className="text-left hover:underline">{monthLabel(month.start, locale)}</button> : monthLabel(month.start, locale)}
                      <span className={`ml-2 rounded-full px-1.5 py-0.5 text-[10px] ${month.closed ? 'bg-white/10 text-slate-400' : 'bg-cyan-400/15 text-cyan-200'}`}>{month.closed ? 'Cerrado' : 'En curso'}</span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(month.summary.revenue)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-slate-400">{money(month.summary.tax)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(month.summary.cost)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(month.summary.expenses)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(month.summary.payroll)}</td>
                    <td className={`py-2 pl-2 text-right font-semibold tabular-nums ${month.summary.net < 0 ? 'status-text-out' : ''}`}>{money(month.summary.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
