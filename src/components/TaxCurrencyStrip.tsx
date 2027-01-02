import { useLiveQuery } from 'dexie-react-hooks'
import { Coins, Percent, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { getOpenShift } from '../db/database'
import { shiftCashSummary } from '../db/operations'
import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import type { ProfitSummary } from '../lib/finance'
import { formatMoney } from '../lib/money'
import { taxCurrencyRows } from '../lib/taxCurrency'
import type { AppSettings } from '../types'

export function TaxCurrencyStrip({ summary, settings, showNet }: { summary: ProfitSummary; settings: AppSettings | undefined; showNet: boolean }) {
  const rows = taxCurrencyRows(summary, settings, showNet)
  const session = useSession()
  const canCash = session.can('cash')
  const cash = useLiveQuery(async () => {
    if (!canCash) return null
    const shift = await getOpenShift(session.user?.id)
    if (!shift?.id) return null
    return { cashier: shift.openedBy || shift.cashier, ...(await shiftCashSummary(shift.id)) }
  }, [canCash, session.user?.id])
  const money = (value: number) => formatMoney(value, settings?.locale ?? 'es-MX', settings?.currency ?? 'MXN')
  if (!rows.length && !canCash) return null
  return (
    <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Caja, impuestos y moneda">
      {canCash ? (
        <Link to="/turnos" className="glass flex items-center gap-3 rounded-2xl px-4 py-3 hover:bg-white/5">
          <Wallet className="h-4 w-4 shrink-0 text-cyan-300" />
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Caja abierta</p>
            <p className="font-semibold tabular-nums">{cash === undefined ? '…' : cash ? money(cash.expectedCash) : 'Cerrada'}</p>
            <p className="truncate text-[11px] text-slate-400">{cash ? `Efectivo esperado · ${cash.cashier}${settings && dualCurrencyOn(settings) ? ` · ${secondaryMoney(cash.expectedCash, settings)}` : ''}` : 'Sin turno abierto'}</p>
          </div>
        </Link>
      ) : null}
      {rows.map((row) => (
        <div key={row.label} className="glass flex items-center gap-3 rounded-2xl px-4 py-3">
          {row.kind === 'tax' ? <Percent className="h-4 w-4 shrink-0 text-cyan-300" /> : <Coins className="h-4 w-4 shrink-0 text-cyan-300" />}
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">{row.label}</p>
            <p className="font-semibold tabular-nums">{row.value}</p>
            <p className="truncate text-[11px] text-slate-400">{row.hint}</p>
          </div>
        </div>
      ))}
    </section>
  )
}
