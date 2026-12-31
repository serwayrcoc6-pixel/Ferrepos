import { useLiveQuery } from 'dexie-react-hooks'
import { Banknote, Boxes, Handshake, Landmark, Percent, PiggyBank, TrendingUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ExecutiveCard } from '../components/ExecutiveCard'
import { PartnersChart } from '../components/PartnersChart'
import { PartnerStatement } from '../components/PartnerStatement'
import { ProfitBreakdown } from '../components/ProfitBreakdown'
import { useShowMore } from '../components/ShowMore'
import { recordProfitPayout, saveCapitalMove, savePartner } from '../db/admin'
import { db, getSettings } from '../db/database'
import { saveStoreSettings } from '../db/operations'
import { fromDateInput, periodRange, stampForDate, toDateInput, type PeriodPreset } from '../lib/dates'
import { profitSummary, stockFinance } from '../lib/finance'
import { profitMoveInPeriod } from '../lib/payroll'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { CAPITAL_LABELS, type CapitalKind, type CapitalMove, type Partner, type PartnerShareMode } from '../types'

const COLORS = ['#22d3ee', '#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#60a5fa']
const kindOf = (move: CapitalMove): CapitalKind => move.kind ?? 'merchandise'
const pct = (part: number, whole: number) => (whole > 0 ? roundMoney((part / whole) * 100) : 0)

export function PartnersPage() {
  const settings = useLiveQuery(() => getSettings())
  const partners = useLiveQuery(() => db.partners.orderBy('name').toArray(), [], [])
  const capital = useLiveQuery(() => db.capitalMoves.orderBy('createdAt').reverse().toArray(), [], [])
  const sales = useLiveQuery(() => db.sales.toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const expenses = useLiveQuery(() => db.cashMovements.toArray(), [], [])
  const payroll = useLiveQuery(() => db.payrollPayments.toArray(), [], [])
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const purchases = useLiveQuery(() => db.purchases.toArray(), [], [])
  const [now] = useState(() => new Date())
  const [preset, setPreset] = useState<PeriodPreset>('month')
  const [from, setFrom] = useState(() => toDateInput(periodRange('month').start))
  const [to, setTo] = useState(() => toDateInput(Date.now()))
  const [editing, setEditing] = useState<Partner | null>(null)
  const [name, setName] = useState('')
  const [percent, setPercent] = useState('')
  const [active, setActive] = useState(true)
  const [capitalPartner, setCapitalPartner] = useState('')
  const [capitalAmount, setCapitalAmount] = useState('')
  const [capitalNote, setCapitalNote] = useState('')
  const [capitalKind, setCapitalKind] = useState<CapitalKind>('merchandise')
  const [capitalPurpose, setCapitalPurpose] = useState('')
  const [capitalDate, setCapitalDate] = useState(() => toDateInput(Date.now()))
  const [reinvestDraft, setReinvestDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [capitalNotice, setCapitalNotice] = useState('')
  const [capitalError, setCapitalError] = useState('')
  const [payoutNotice, setPayoutNotice] = useState('')
  const [payoutError, setPayoutError] = useState('')
  const [statementId, setStatementId] = useState<number>()

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const money = (value: number) => formatMoney(value, locale, currency)
  const shareMode: PartnerShareMode = settings?.partnerShareMode ?? 'fixed'
  const activePartners = (partners ?? []).filter((partner) => partner.active)
  const totalPercent = roundMoney(activePartners.reduce((sum, partner) => sum + partner.percent, 0))
  const balanced = totalPercent === 100
  const reinvest = Math.min(100, Math.max(0, reinvestDraft != null ? parseMoney(reinvestDraft) : settings?.partnerReinvest ?? 0))

  const ledger = useMemo(() => {
    const map = new Map<number, { capital: number; merchandise: number; paid: number }>()
    for (const move of capital ?? []) {
      const row = map.get(move.partnerId) ?? { capital: 0, merchandise: 0, paid: 0 }
      const kind = kindOf(move)
      if (kind === 'payout') row.paid = roundMoney(row.paid + move.amount)
      else if (kind === 'withdrawal') row.capital = roundMoney(row.capital - move.amount)
      else {
        row.capital = roundMoney(row.capital + move.amount)
        if (kind === 'merchandise') row.merchandise = roundMoney(row.merchandise + move.amount)
      }
      map.set(move.partnerId, row)
    }
    return map
  }, [capital])
  const of = (partner: Partner) => ledger.get(partner.id ?? 0) ?? { capital: 0, merchandise: 0, paid: 0 }
  const capitalTotal = roundMoney([...ledger.values()].reduce((sum, row) => sum + Math.max(0, row.capital), 0))
  const merchandiseTotal = roundMoney([...ledger.values()].reduce((sum, row) => sum + row.merchandise, 0))
  const firstMerchandise = (capital ?? []).filter((move) => kindOf(move) === 'merchandise').at(-1)?.createdAt
  const spentOnGoods = firstMerchandise ? roundMoney((purchases ?? []).filter((item) => item.createdAt >= fromDateInput(toDateInput(firstMerchandise))).reduce((sum, item) => sum + item.total, 0)) : 0
  const goodsUsed = Math.min(merchandiseTotal, spentOnGoods)
  const goodsLeft = roundMoney(merchandiseTotal - goodsUsed)

  const figures = useMemo(() => {
    const start = fromDateInput(from)
    const end = fromDateInput(to, true)
    const span = Math.max(86_400_000, end - start + 1)
    const within = <T extends { createdAt: number }>(list: T[], a: number, b: number) => list.filter((item) => item.createdAt >= a && item.createdAt <= b)
    const summary = (a: number, b: number) => profitSummary(within(sales ?? [], a, b), within(returns ?? [], a, b), within(expenses ?? [], a, b), within(payroll ?? [], a, b), sales ?? [])
    const trend = Array.from({ length: 6 }, (_, index) => {
      const first = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1)
      const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 23, 59, 59, 999)
      const month = summary(first.getTime(), last.getTime())
      return { label: first.toLocaleDateString(locale, { month: 'short' }), sales: month.revenue, gross: month.gross, net: month.net }
    })
    const stamp = now.getTime()
    const firstSale = (sales ?? []).reduce((min, sale) => Math.min(min, sale.createdAt), stamp)
    const basisDays = (sales ?? []).length ? Math.min(90, Math.max(1, Math.ceil((stamp - firstSale) / 86_400_000))) : 0
    const recent = basisDays ? summary(stamp - basisDays * 86_400_000, Number.MAX_SAFE_INTEGER).net : 0
    return {
      basisDays,
      monthlyNet: basisDays ? roundMoney((recent / Math.max(basisDays, 7)) * 30) : 0,
      current: summary(start, end),
      previous: summary(start - span, start - 1),
      stockInvestment: stockFinance(products ?? []).invested,
      trend,
    }
  }, [sales, returns, expenses, payroll, products, from, to, locale, now])

  const { current, previous } = figures
  const grossMargin = pct(current.gross, current.revenue)
  const netMargin = pct(current.net, current.revenue)
  const markup = pct(current.gross, current.cost)
  const reserve = current.net > 0 ? roundMoney(current.net * reinvest / 100) : 0
  const distributable = roundMoney(current.net - reserve)

  function shareOf(partner: Partner): number {
    if (shareMode === 'capital') return capitalTotal > 0 ? pct(Math.max(0, of(partner).capital), capitalTotal) : 0
    return partner.percent
  }

  function choosePreset(next: PeriodPreset) {
    const range = periodRange(next)
    setPreset(next)
    setFrom(toDateInput(range.start))
    setTo(toDateInput(range.end))
  }

  function startEdit(partner?: Partner) {
    setEditing(partner ?? null)
    setName(partner?.name ?? '')
    setPercent(partner ? String(partner.percent) : '')
    setActive(partner?.active ?? true)
    setError('')
  }

  async function handleSave() {
    setError('')
    setNotice('')
    try {
      await savePartner({ id: editing?.id, name, percent: parseMoney(percent), active })
      startEdit()
      setNotice('Socio guardado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el socio.')
    }
  }

  async function handleCapital() {
    setCapitalError('')
    setCapitalNotice('')
    try {
      const amount = parseMoney(capitalAmount)
      const partnerId = Number(capitalPartner)
      if (capitalKind === 'withdrawal' && amount > (ledger.get(partnerId)?.capital ?? 0)) throw new Error('El retiro supera el capital disponible del socio.')
      await saveCapitalMove({ partnerId, amount, note: capitalNote, createdAt: stampForDate(capitalDate), kind: capitalKind, purpose: capitalKind === 'merchandise' ? capitalPurpose : undefined })
      setCapitalAmount('')
      setCapitalNote('')
      setCapitalPurpose('')
      setCapitalNotice(`${CAPITAL_LABELS[capitalKind]} registrado.`)
    } catch (err) {
      setCapitalError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.')
    }
  }

  async function changeMode(mode: PartnerShareMode) {
    if (!settings) return
    try {
      await saveStoreSettings({ ...settings, partnerShareMode: mode })
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : 'No se pudo cambiar el modo de reparto.')
    }
  }

  async function saveReinvest() {
    if (!settings || reinvestDraft == null) return
    await saveStoreSettings({ ...settings, partnerReinvest: reinvest })
    setReinvestDraft(null)
  }

  const canSplit = shareMode === 'capital' ? capitalTotal > 0 : balanced
  const split = activePartners.map((partner) => {
    const share = shareOf(partner)
    return {
      partner,
      share,
      amount: canSplit ? roundMoney(distributable * share / 100) : 0,
      previous: canSplit ? roundMoney(previous.net * share / 100) : 0,
    }
  })
  const alreadyPaid = (capital ?? []).find((move) => (kindOf(move) === 'payout' || kindOf(move) === 'reinvest') && move.periodFrom && move.periodTo && move.periodFrom <= to && move.periodTo >= from)

  async function handlePayout() {
    setPayoutError('')
    setPayoutNotice('')
    try {
      await saveReinvest()
      const advanced = (id?: number) => (capital ?? []).filter((move) => move.partnerId === id && !move.periodFrom && profitMoveInPeriod(move, from, to)).reduce((sum, move) => sum + move.amount, 0)
      const count = await recordProfitPayout({ from, to, rows: split.map((row) => ({ partnerId: row.partner.id ?? 0, amount: roundMoney(row.amount - advanced(row.partner.id)) })) })
      const deducted = split.some((row) => advanced(row.partner.id) > 0)
      setPayoutNotice(`Reparto registrado para ${count} ${count === 1 ? 'socio' : 'socios'}.${deducted ? ' Se descontaron los retiros de utilidades del periodo.' : ''}`)
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : 'No se pudo registrar el reparto.')
    }
  }

  const delta = (now: number, before: number) => (before === 0 ? undefined : `${now >= before ? '+' : ''}${roundMoney(((now - before) / Math.abs(before)) * 100)}%`)
  const statementPartner = (partners ?? []).find((partner) => partner.id === statementId) ?? (partners ?? [])[0]
  const statementRow = split.find((row) => row.partner.id === statementPartner?.id)
  function openStatement(partner: Partner) {
    setStatementId(partner.id)
    document.getElementById('estado-cuenta')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const partnersPage = useShowMore(partners ?? [], 8)
  const capitalPage = useShowMore(capital ?? [], 8)

  return (
    <div className="space-y-5">
      <section className="glass relative overflow-hidden rounded-3xl p-5 sm:p-6">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-cyan-400/15 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs uppercase tracking-[0.24em] text-cyan-300"><Handshake className="h-4 w-4" />Administración</p>
            <h2 className="mt-1 text-3xl font-semibold">Socios</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-400">Panel ejecutivo de capital, márgenes y reparto automático de utilidades.</p>
          </div>
          <div className="flex flex-wrap gap-1 rounded-2xl bg-white/5 p-1 text-sm">
            {([['today', 'Hoy'], ['week', 'Semana'], ['month', 'Mes'], ['year', 'Año']] as [PeriodPreset, string][]).map(([id, label]) => (
              <button key={id} type="button" onClick={() => choosePreset(id)} className={`rounded-xl px-3 py-1.5 ${preset === id ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="relative mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
          <label className="text-sm text-slate-400">Desde<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPreset('custom') }} className="field mt-1" /></label>
          <label className="text-sm text-slate-400">Hasta<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPreset('custom') }} className="field mt-1" /></label>
          <div className="flex self-end rounded-full bg-white/5 p-1 text-sm">
            <button type="button" onClick={() => void changeMode('fixed')} className={`flex-1 whitespace-nowrap rounded-full px-3 py-2 ${shareMode === 'fixed' ? 'bg-cyan-400 text-slate-950' : ''}`}>Porcentaje fijo</button>
            <button type="button" onClick={() => void changeMode('capital')} className={`flex-1 whitespace-nowrap rounded-full px-3 py-2 ${shareMode === 'capital' ? 'bg-cyan-400 text-slate-950' : ''}`}>Según capital</button>
          </div>
        </div>
        <p className={`relative mt-3 text-sm ${canSplit ? 'text-cyan-200' : 'text-orange-300'}`}>
          {shareMode === 'fixed'
            ? `Participación activa: ${totalPercent}% ${balanced ? '· lista para repartir' : '· debe sumar 100% para repartir'}`
            : capitalTotal > 0
              ? `Capital aportado: ${money(capitalTotal)}`
              : 'Registra aportes de capital para calcular el porcentaje de cada socio.'}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <ExecutiveCard icon={Banknote} label="Ventas netas" value={money(current.revenue)} badge={delta(current.revenue, previous.revenue)} hint={`${current.tax ? `Sin impuestos (${money(current.tax)}) · ` : ''}Periodo anterior: ${money(previous.revenue)}`} />
        <ExecutiveCard icon={TrendingUp} tone="emerald" label="Utilidad neta" value={money(current.net)} badge={delta(current.net, previous.net)} hint={`Costos ${money(current.cost)} · Gastos ${money(current.expenses)} · Nóminas ${money(current.payroll)}`} />
        <ExecutiveCard icon={Landmark} tone="violet" label="Capital invertido" value={money(capitalTotal)} hint={`Retorno del periodo: ${pct(current.net, capitalTotal)}%`} />
        <ExecutiveCard icon={Boxes} tone="amber" label="Inversión en stock" value={money(figures.stockInvestment)} hint="Valor de compra del inventario actual" />
      </div>

      <section className="glass rounded-3xl p-5" aria-label="Cálculo de márgenes">
        <h3 className="flex items-center gap-2 text-lg font-semibold"><Percent className="h-5 w-5 text-cyan-300" />Cálculo de márgenes</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Margin label="Margen bruto" value={grossMargin} before={pct(previous.gross, previous.revenue)} hint={`Utilidad bruta ${money(current.gross)}`} />
          <Margin label="Margen neto" value={netMargin} before={pct(previous.net, previous.revenue)} hint={`Utilidad neta ${money(current.net)}`} />
          <Margin label="Markup sobre costo" value={markup} before={pct(previous.gross, previous.cost)} hint={`Costo de ventas ${money(current.cost)}`} />
          <Margin label="Gastos sobre ventas" value={pct(current.expenses, current.revenue)} before={pct(previous.expenses, previous.revenue)} hint={`Gastos ${money(current.expenses)}`} inverse />
        </div>
      </section>

      <PartnersChart rows={split.map((row) => ({ name: row.partner.name, share: row.share, capital: of(row.partner).capital, profit: row.amount, previous: row.previous }))} trend={figures.trend} money={money} canSplit={canSplit} />

      <section className="glass rounded-3xl p-5" aria-label="Reparto automático de utilidades">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-semibold"><PiggyBank className="h-5 w-5 text-cyan-300" />Reparto automático de utilidades</h3>
            <p className="mt-1 text-sm text-slate-400">Se calcula con las ventas sin impuestos, costos, gastos y nóminas del periodo seleccionado.</p>
          </div>
          <label className="w-full text-sm text-slate-400 sm:w-56">Reinversión en el negocio (%)
            <input value={reinvestDraft ?? String(settings?.partnerReinvest ?? 0)} onChange={(event) => setReinvestDraft(event.target.value)} onBlur={() => void saveReinvest()} className="field mt-1" inputMode="decimal" />
          </label>
        </div>
        <div className="mt-4 rounded-2xl border border-white/10 p-4">
          <ProfitBreakdown embedded summary={current} money={money} locale={locale} reservePercent={reinvest} partners={canSplit ? split.map((row) => ({ name: row.partner.name, share: row.share })) : []} onSelectMonth={(a, b) => { setFrom(a); setTo(b); setPreset('custom') }} />
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Figure label="Utilidad neta" value={money(current.net)} />
          <Figure label="Reserva para reinversión" value={money(reserve)} />
          <Figure label="Utilidad a repartir" value={money(distributable)} strong />
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {split.map((row, index) => {
            const data = of(row.partner)
            return (
              <article key={row.partner.id} className="rounded-2xl bg-white/5 p-4" style={{ borderTop: `3px solid ${COLORS[index % COLORS.length]}` }}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{row.partner.name}</p>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{row.share}%</span>
                </div>
                <p className={`mt-2 text-2xl font-semibold tabular-nums ${row.amount < 0 ? 'status-text-out' : ''}`}>{money(row.amount)}</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div><dt className="text-slate-400">Ventas asignadas</dt><dd className="text-sm">{money(canSplit ? current.revenue * row.share / 100 : 0)}</dd></div>
                  <div><dt className="text-slate-400">Capital</dt><dd className="text-sm">{money(data.capital)}</dd></div>
                  <div><dt className="text-slate-400">Retorno sobre capital</dt><dd className="text-sm">{pct(row.amount, data.capital)}%</dd></div>
                  <div><dt className="text-slate-400">Utilidades pagadas</dt><dd className="text-sm">{money(data.paid)}</dd></div>
                </dl>
                <button type="button" onClick={() => openStatement(row.partner)} aria-label={`Ver estado de cuenta de ${row.partner.name}`} className="mt-3 w-full rounded-xl bg-white/10 px-3 py-2 text-xs">Ver estado de cuenta</button>
              </article>
            )
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" disabled={!canSplit || distributable <= 0 || Boolean(alreadyPaid)} onClick={() => void handlePayout()} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-40">Registrar reparto del periodo</button>
          {alreadyPaid ? <p className="text-sm text-slate-400">Ya hay un reparto registrado del {alreadyPaid.periodFrom} al {alreadyPaid.periodTo}.</p> : distributable <= 0 ? <p className="text-sm text-slate-400">No hay utilidad positiva para repartir en este periodo.</p> : null}
        </div>
        {payoutError ? <p role="alert" className="mt-2 text-sm text-orange-300">{payoutError}</p> : null}
        {payoutNotice ? <p role="status" className="mt-2 text-sm text-cyan-200">{payoutNotice}</p> : null}
      </section>

      {settings && statementPartner ? (
        <PartnerStatement
          partners={partners ?? []}
          selectedId={statementPartner.id}
          onSelect={setStatementId}
          moves={capital ?? []}
          share={shareOf(statementPartner)}
          periodProfit={statementRow?.amount ?? 0}
          monthlyNet={canSplit ? figures.monthlyNet : 0}
          basisDays={figures.basisDays}
          reinvest={reinvest}
          from={from}
          to={to}
          settings={settings}
        />
      ) : null}

      <section className="glass rounded-3xl p-5" aria-label="Capital para mercadería">
        <h3 className="text-lg font-semibold">Control de capital para mercadería</h3>
        <p className="mt-1 text-sm text-slate-400">Registra el dinero que cada socio envía para comprar mercadería y compáralo con las compras realizadas.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Figure label="Enviado para mercadería" value={money(merchandiseTotal)} />
          <Figure label="Aplicado en compras" value={money(goodsUsed)} />
          <Figure label="Saldo disponible" value={money(goodsLeft)} strong />
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Capital de mercadería utilizado" aria-valuenow={pct(goodsUsed, merchandiseTotal)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-cyan-400" style={{ width: `${pct(goodsUsed, merchandiseTotal)}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-400">{pct(goodsUsed, merchandiseTotal)}% utilizado desde el primer envío.</p>

        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <select aria-label="Tipo de movimiento" value={capitalKind} onChange={(event) => setCapitalKind(event.target.value as CapitalKind)} className="field">
            {(['merchandise', 'capital', 'withdrawal'] as CapitalKind[]).map((kind) => <option key={kind} value={kind}>{CAPITAL_LABELS[kind]}</option>)}
          </select>
          <select aria-label="Socio" value={capitalPartner} onChange={(event) => setCapitalPartner(event.target.value)} className="field">
            <option value="">Socio</option>
            {(partners ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
          </select>
          <input aria-label="Fecha" type="date" value={capitalDate} onChange={(event) => setCapitalDate(event.target.value)} className="field" />
          <input value={capitalAmount} onChange={(event) => setCapitalAmount(event.target.value)} className="field" inputMode="decimal" placeholder="Monto" aria-label="Monto" />
          {capitalKind === 'merchandise' ? <input value={capitalPurpose} onChange={(event) => setCapitalPurpose(event.target.value)} className="field" placeholder="Destino, por ejemplo cemento y varilla" aria-label="Destino de la mercadería" /> : null}
          <input value={capitalNote} onChange={(event) => setCapitalNote(event.target.value)} className="field" placeholder="Comprobante o nota" aria-label="Comprobante o nota" />
        </div>
        <button type="button" onClick={() => void handleCapital()} className="mt-3 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium">Registrar movimiento</button>
        {capitalError ? <p role="alert" className="mt-2 text-sm text-orange-300">{capitalError}</p> : null}
        {capitalNotice ? <p role="status" className="mt-2 text-sm text-cyan-200">{capitalNotice}</p> : null}
        <ul className="mt-4 space-y-2">
          {(capital ?? []).length === 0 ? <li className="text-sm text-slate-400">Todavía no hay movimientos de capital.</li> : null}
          {capitalPage.page.map((move) => {
            const kind = kindOf(move)
            const out = kind === 'withdrawal' || kind === 'payout'
            return (
              <li key={move.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/5 px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{move.partnerName} · <span className="text-cyan-200">{kind === 'payout' && !move.periodFrom ? 'Retiro de utilidades' : CAPITAL_LABELS[kind]}</span></p>
                  <p className="text-xs text-slate-400">{[move.purpose, move.note].filter(Boolean).join(' · ') || 'Sin nota'} · {new Date(move.createdAt).toLocaleDateString(locale)}</p>
                </div>
                <span className={`font-semibold tabular-nums ${out ? 'text-orange-300' : ''}`}>{out ? '-' : '+'}{money(move.amount)}</span>
              </li>
            )
          })}
        </ul>
        {capitalPage.more}
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="glass rounded-3xl p-5">
          <h3 className="mb-4 text-lg font-semibold">Socios registrados</h3>
          {(partners ?? []).length === 0 ? <p className="text-sm text-slate-400">Registra al menos un socio.</p> : null}
          <ul className="space-y-3">
            {partnersPage.page.map((partner) => {
              const data = of(partner)
              return (
                <li key={partner.id} className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 p-4">
                  <div className="min-w-0">
                    <p className="font-medium">{partner.name}</p>
                    <p className="text-xs text-slate-400">{partner.active ? 'Activo' : 'Inactivo'} · {shareOf(partner)}% · capital {money(data.capital)} · mercadería {money(data.merchandise)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <button type="button" onClick={() => openStatement(partner)} aria-label={`Estado de cuenta de ${partner.name}`} className="rounded-xl bg-cyan-400/15 px-3 py-2 text-xs text-cyan-200">Estado de cuenta</button>
                    <button type="button" onClick={() => startEdit(partner)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Editar</button>
                  </div>
                </li>
              )
            })}
          </ul>
          {partnersPage.more}
        </section>

        <section className="glass rounded-3xl p-5">
          <h3 className="text-lg font-semibold">{editing ? 'Editar socio' : 'Nuevo socio'}</h3>
          <p className="mt-1 text-xs text-slate-500">Agrega a cada socio con su porcentaje. El total activo debe quedar en 100% o menos mientras completas el registro.</p>
          <div className="mt-4 grid gap-3">
            <input value={name} onChange={(event) => setName(event.target.value)} className="field" placeholder="Nombre del socio" />
            <input value={percent} onChange={(event) => setPercent(event.target.value)} className="field" inputMode="decimal" placeholder="Porcentaje acordado" />
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
              Socio activo
            </label>
            {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
            {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
            <button type="button" onClick={() => void handleSave()} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Guardar socio</button>
            {editing ? <button type="button" onClick={() => startEdit()} className="rounded-2xl bg-white/10 py-3 text-sm">Cancelar</button> : null}
          </div>
        </section>
      </div>
    </div>
  )
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <article className={`rounded-2xl p-4 ${strong ? 'bg-cyan-400/10 ring-1 ring-cyan-400/30' : 'bg-white/5'}`}>
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
    </article>
  )
}

function Margin({ label, value, before, hint, inverse = false }: { label: string; value: number; before: number; hint: string; inverse?: boolean }) {
  const diff = roundMoney(value - before)
  const good = inverse ? diff <= 0 : diff >= 0
  return (
    <article className="rounded-2xl bg-white/5 p-4">
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}%</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full ${value < 0 ? 'bg-orange-500' : 'bg-cyan-400'}`} style={{ width: `${Math.max(0, Math.min(100, Math.abs(value)))}%` }} />
      </div>
      <p className="mt-2 text-xs text-slate-400">{hint}</p>
      <p className={`mt-1 text-xs ${good ? 'text-cyan-200' : 'text-orange-300'}`}>{diff >= 0 ? '+' : ''}{diff} pts vs. periodo anterior</p>
    </article>
  )
}
