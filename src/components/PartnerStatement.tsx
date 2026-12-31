import { profitMoveInPeriod } from '../lib/payroll'
import { FileDown, ScrollText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { saveCapitalMove } from '../db/admin'
import { formatDate, fromDateInput, stampForDate, toDateInput } from '../lib/dates'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { downloadDocumentPdf } from '../lib/reportPdf'
import { CAPITAL_LABELS, type AppSettings, type CapitalKind, type CapitalMove, type Partner } from '../types'
import { useShowMore } from './ShowMore'

type Filter = 'all' | 'in' | 'payout' | 'withdrawal'
const FILTERS: [Filter, string][] = [['all', 'Todos'], ['in', 'Aportes'], ['payout', 'Utilidades'], ['withdrawal', 'Retiros de capital']]
const kindOf = (move: CapitalMove): CapitalKind => move.kind ?? 'merchandise'
const isIn = (move: CapitalMove) => kindOf(move) === 'capital' || kindOf(move) === 'merchandise' || kindOf(move) === 'reinvest'
const labelOf = (move: CapitalMove) => (kindOf(move) === 'payout' && !move.periodFrom ? 'Retiro de utilidades' : CAPITAL_LABELS[kindOf(move)])
const detailOf = (move: CapitalMove) => [move.purpose, move.note].filter(Boolean).join(' · ') || 'Sin nota'

export function PartnerStatement({ partners, selectedId, onSelect, moves, share, periodProfit, monthlyNet, basisDays, reinvest, from, to, settings }: {
  partners: Partner[]
  selectedId: number | undefined
  onSelect: (id: number) => void
  moves: CapitalMove[]
  share: number
  periodProfit: number
  monthlyNet: number
  basisDays: number
  reinvest: number
  from: string
  to: string
  settings: AppSettings
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [kind, setKind] = useState<CapitalKind>('capital')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(() => toDateInput(Date.now()))
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [now] = useState(() => new Date())
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const partner = partners.find((item) => item.id === selectedId) ?? partners[0]

  const ledger = useMemo(() => {
    const own = moves.filter((move) => move.partnerId === partner?.id).sort((a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0))
    let capital = 0
    let contributed = 0
    let withdrawn = 0
    let paid = 0
    const rows = own.map((move) => {
      const type = kindOf(move)
      if (type === 'payout') paid += move.amount
      else if (type === 'withdrawal') { withdrawn += move.amount; capital -= move.amount }
      else { contributed += move.amount; capital += move.amount }
      return { move, balance: roundMoney(capital) }
    })
    return { rows: rows.reverse(), capital: roundMoney(capital), contributed: roundMoney(contributed), withdrawn: roundMoney(withdrawn), paid: roundMoney(paid) }
  }, [moves, partner?.id])

  const visible = ledger.rows.filter(({ move }) => filter === 'all' || (filter === 'in' ? isIn(move) : kindOf(move) === filter))
  const page = useShowMore(visible, 8, `${partner?.id}|${filter}`)
  if (!partner) return null

  const start = fromDateInput(from)
  const end = fromDateInput(to, true)
  const paidInPeriod = roundMoney(ledger.rows.filter(({ move }) => profitMoveInPeriod(move, from, to)).reduce((sum, { move }) => sum + move.amount, 0))
  const pending = roundMoney(Math.max(0, periodProfit - paidInPeriod))
  const distributable = monthlyNet > 0 ? monthlyNet * (1 - reinvest / 100) : monthlyNet
  const monthly = partner.active ? roundMoney(distributable * share / 100) : 0
  const projection = Array.from({ length: 6 }, (_, index) => {
    const month = new Date(now.getFullYear(), now.getMonth() + index + 1, 1)
    return { label: month.toLocaleDateString(settings.locale, { month: 'short', year: '2-digit' }), amount: monthly, total: roundMoney(monthly * (index + 1)) }
  })
  const horizons: [string, number][] = [['Próximo mes', 1], ['3 meses', 3], ['6 meses', 6], ['12 meses', 12]]
  const cards: [string, number][] = [
    ['Aportes de capital', ledger.contributed],
    ['Retiros de capital', ledger.withdrawn],
    ['Capital vigente', ledger.capital],
    ['Utilidades retiradas', ledger.paid],
    ['Utilidad del periodo', periodProfit],
    ['Pendiente del periodo', pending],
  ]

  async function register() {
    setMessage(null)
    try {
      const value = parseMoney(amount)
      if (!(value > 0)) throw new Error('Escribe un monto mayor a cero.')
      if (kind === 'withdrawal' && value > ledger.capital) throw new Error('El retiro supera el capital disponible del socio.')
      await saveCapitalMove({ partnerId: partner.id ?? 0, amount: value, note, createdAt: stampForDate(date), kind })
      setAmount('')
      setNote('')
      setMessage({ ok: true, text: 'Movimiento registrado en el estado de cuenta.' })
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo registrar el movimiento.' })
    }
  }

  function exportPdf() {
    downloadDocumentPdf({
      title: `Estado de cuenta · ${partner.name}`,
      subtitle: `Participación ${share}% · Periodo ${formatDate(start, settings.locale)} al ${formatDate(end, settings.locale)}`,
      summary: cards.map(([label, value]) => ({ label, value: money(value) })),
      columns: [],
      rows: [],
      sections: [
        {
          title: 'Proyección de ganancias',
          columns: [{ label: 'Mes', weight: 2 }, { label: 'Ganancia estimada', align: 'right' }, { label: 'Acumulado', align: 'right' }],
          rows: projection.map((item) => [item.label, money(item.amount), money(item.total)]),
        },
        {
          title: 'Historial de movimientos',
          columns: [{ label: 'Fecha', weight: 1.1 }, { label: 'Movimiento', weight: 1.6 }, { label: 'Detalle', weight: 2 }, { label: 'Importe', align: 'right', weight: 1.2 }, { label: 'Capital', align: 'right', weight: 1.2 }],
          rows: ledger.rows.map(({ move, balance }) => [formatDate(move.createdAt, settings.locale), labelOf(move), detailOf(move), `${isIn(move) ? '+' : '-'}${money(move.amount)}`, money(balance)]),
          emptyText: 'Este socio todavía no tiene movimientos.',
        },
      ],
    }, settings, `estado-cuenta-${partner.name.toLowerCase().replace(/\s+/g, '-')}.pdf`)
  }

  return (
    <section id="estado-cuenta" className="glass scroll-mt-28 rounded-3xl p-5" aria-label="Estado de cuenta del socio">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold"><ScrollText className="h-5 w-5 text-cyan-300" />Estado de cuenta por socio</h3>
          <p className="mt-1 text-sm text-slate-400">Aportes, retiros de utilidades, historial y proyección individual.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-400">Socio
            <select value={partner.id} onChange={(event) => { onSelect(Number(event.target.value)); setMessage(null) }} className="field mt-1">
              {partners.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (inactivo)'}</option>)}
            </select>
          </label>
          <button type="button" onClick={exportPdf} className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm"><FileDown className="h-4 w-4" />Descargar PDF</button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {cards.map(([label, value]) => (
          <article key={label} className="rounded-2xl bg-white/5 p-3">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
            <p className={`mt-1 text-lg font-semibold tabular-nums ${value < 0 ? 'status-text-out' : ''}`}>{money(value)}</p>
          </article>
        ))}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <h4 className="font-semibold">Historial de movimientos</h4>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar movimientos">
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`rounded-full px-3 py-1.5 text-xs ${filter === id ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{label}</button>
            ))}
          </div>
          {visible.length === 0 ? <p className="mt-3 rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">No hay movimientos para mostrar.</p> : (
            <ul className="mt-3 space-y-2" aria-label={`Movimientos de ${partner.name}`}>
              {page.page.map(({ move, balance }) => (
                <li key={move.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/5 px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{labelOf(move)}</p>
                    <p className="text-xs text-slate-400">{formatDate(move.createdAt, settings.locale)} · {detailOf(move)}</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-semibold tabular-nums ${isIn(move) ? 'text-cyan-200' : 'text-orange-300'}`}>{isIn(move) ? '+' : '-'}{money(move.amount)}</p>
                    <p className="text-[11px] text-slate-400">Capital {money(balance)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {page.more}

          <div className="mt-4 grid gap-2 rounded-2xl bg-white/5 p-3 sm:grid-cols-2">
            <p className="text-sm font-medium sm:col-span-2">Registrar movimiento de {partner.name}</p>
            <select aria-label="Tipo de movimiento del socio" value={kind} onChange={(event) => setKind(event.target.value as CapitalKind)} className="field">
              <option value="capital">Aporte de capital</option>
              <option value="merchandise">Capital para mercadería</option>
              <option value="payout">Retiro de utilidades</option>
              <option value="withdrawal">Retiro de capital</option>
            </select>
            <input aria-label="Monto del movimiento" value={amount} onChange={(event) => setAmount(event.target.value)} className="field" inputMode="decimal" placeholder="Monto" />
            <input aria-label="Fecha del movimiento" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field" />
            <input aria-label="Nota del movimiento" value={note} onChange={(event) => setNote(event.target.value)} className="field" placeholder="Comprobante o nota" />
            <button type="button" onClick={() => void register()} className="rounded-2xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 sm:col-span-2">Registrar en el estado de cuenta</button>
            {message ? <p role={message.ok ? 'status' : 'alert'} className={`text-sm sm:col-span-2 ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}
          </div>
        </div>

        <div className="min-w-0" aria-label="Proyección de ganancias">
          <h4 className="font-semibold">Proyección de ganancias</h4>
          <p className="mt-1 text-xs text-slate-400">
            {!partner.active ? 'Un socio inactivo no participa en la proyección.'
              : basisDays === 0 ? 'La proyección aparecerá cuando haya ventas registradas.'
              : `Estimación con el ritmo de utilidad neta de los últimos ${Math.max(basisDays, 7)} días, ${share}% de participación${reinvest ? ` y ${reinvest}% de reinversión` : ''}.`}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {horizons.map(([label, months]) => (
              <article key={label} className="rounded-2xl bg-cyan-400/10 p-3">
                <p className="text-xs text-slate-400">{label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-cyan-200">{money(monthly * months)}</p>
              </article>
            ))}
          </div>
          <table className="mt-3 w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-400">
              <tr><th className="py-2 text-left">Mes</th><th className="py-2 text-right">Estimado</th><th className="py-2 text-right">Acumulado</th></tr>
            </thead>
            <tbody>
              {projection.map((item) => (
                <tr key={item.label} className="border-t border-white/5">
                  <td className="py-2 capitalize">{item.label}</td>
                  <td className="py-2 text-right tabular-nums">{money(item.amount)}</td>
                  <td className="py-2 text-right tabular-nums">{money(item.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
