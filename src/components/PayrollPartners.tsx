import { useLiveQuery } from 'dexie-react-hooks'
import { Handshake } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db/database'
import { payPartner, savePayrollSettings, setPartnerReinvest } from '../db/payroll'
import { fromDateInput, periodRange, toDateInput } from '../lib/dates'
import { profitSummary, stockFinance } from '../lib/finance'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { companyValue, partnerCapital, partnerShares, profitMoveInPeriod, payrollSettings, reinvestedShares } from '../lib/payroll'
import { EXPENSE_METHOD_LABELS, type AppSettings, type ExpenseMethod, type Partner, type PayrollPayment } from '../types'
import { ProfitBreakdown } from './ProfitBreakdown'
import { Switch } from './Switch'

export function PayrollPartners({ settings, onPaid }: { settings: AppSettings; onPaid: (payment: PayrollPayment) => void }) {
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const config = payrollSettings(settings)
  const partners = useLiveQuery(() => db.partners.orderBy('name').toArray(), [], [])
  const moves = useLiveQuery(() => db.capitalMoves.toArray(), [], [])
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const [from, setFrom] = useState(() => toDateInput(periodRange('month').start))
  const [to, setTo] = useState(() => toDateInput(Date.now()))
  const [method, setMethod] = useState<ExpenseMethod>('transfer')
  const [valueDraft, setValueDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const valid = Boolean(from && to && from <= to)
  const period = useLiveQuery(async () => {
    if (!valid) return null
    const start = fromDateInput(from)
    const end = fromDateInput(to, true)
    const [sales, returns, expenses, payments] = await Promise.all([
      db.sales.where('createdAt').between(start, end, true, true).toArray(),
      db.returns.where('createdAt').between(start, end, true, true).toArray(),
      db.cashMovements.where('createdAt').between(start, end, true, true).toArray(),
      db.payrollPayments.where('createdAt').between(start, end, true, true).toArray(),
    ])
    const known = new Set(sales.map((sale) => sale.id))
    const missing = [...new Set(returns.map((entry) => entry.saleId).filter((id) => !known.has(id)))]
    const earlier = (await db.sales.bulkGet(missing)).filter((sale) => sale !== undefined)
    return profitSummary(sales, returns, expenses, payments, [...sales, ...earlier])
  }, [from, to, valid])
  const inventory = useMemo(() => stockFinance(products ?? []).invested, [products])
  const list = partners ?? []
  const ledger = moves ?? []
  const mode = settings.partnerShareMode ?? 'fixed'
  const shares = partnerShares(list, ledger, mode)
  const capital = partnerCapital(ledger)
  const value = companyValue(settings, ledger, inventory)
  const net = period?.net ?? 0
  const reservePercent = Math.min(100, Math.max(0, settings.partnerReinvest ?? 0))
  const distributable = net > 0 ? roundMoney(net - roundMoney(net * reservePercent / 100)) : 0

  function settled(partner: Partner) {
    return roundMoney(ledger.filter((move) => move.partnerId === partner.id && profitMoveInPeriod(move, from, to)).reduce((sum, move) => sum + move.amount, 0))
  }

  async function run(task: () => Promise<void>) {
    setError('')
    try { await task() } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo guardar.') }
  }

  return (
    <section className="glass space-y-4 rounded-3xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold"><Handshake className="h-5 w-5 text-cyan-300" />Nómina y utilidades de socios</h3>
        <Link to="/socios" className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ir a Socios</Link>
      </div>
      <Switch label="Incluir socios en Nómina" help="Permite pagar utilidades a los socios o reinvertirlas en su capital." checked={config.partnersEnabled} onChange={(partnersEnabled) => void run(() => savePayrollSettings({ partnersEnabled }))} />
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {config.partnersEnabled ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-slate-400">Desde<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="field mt-1" /></label>
            <label className="text-xs text-slate-400">Hasta<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="field mt-1" /></label>
            <label className="text-xs text-slate-400">Método de retiro
              <select value={method} onChange={(event) => setMethod(event.target.value as ExpenseMethod)} className="field mt-1">
                {(['transfer', 'cash', 'deposit', 'card'] as ExpenseMethod[]).map((key) => <option key={key} value={key}>{EXPENSE_METHOD_LABELS[key]}</option>)}
              </select>
            </label>
            {mode === 'fixed' ? (
              <label className="text-xs text-slate-400">Valor del negocio
                <input value={valueDraft ?? String(value)} onChange={(event) => setValueDraft(event.target.value)} onBlur={() => { if (valueDraft !== null) void run(async () => { await savePayrollSettings({ companyValue: parseMoney(valueDraft) }); setValueDraft(null) }) }} className="field mt-1" inputMode="decimal" />
              </label>
            ) : null}
          </div>
          <p className="text-xs text-slate-400">
            {mode === 'fixed' ? 'Al reinvertir, las acciones se recalculan sobre el valor del negocio.' : 'Las acciones se calculan según el capital aportado de cada socio.'}
          </p>
          {period ? <div className="rounded-2xl border border-white/10 p-4"><ProfitBreakdown embedded summary={period} money={money} locale={settings.locale} reservePercent={reservePercent} partners={list.filter((partner) => partner.active).map((partner) => ({ name: partner.name, share: shares.get(partner.id ?? 0) ?? 0 }))} onSelectMonth={(a, b) => { setFrom(a); setTo(b) }} /></div> : null}
          {list.filter((partner) => partner.active).length === 0 ? <p className="py-6 text-center text-sm text-slate-400">No hay socios activos.</p> : null}
          <div className="grid gap-3 lg:grid-cols-2">
            {list.filter((partner) => partner.active).map((partner) => {
              const share = shares.get(partner.id ?? 0) ?? 0
              const suggested = roundMoney(Math.max(0, distributable * share / 100 - (valid ? settled(partner) : 0)))
              return <PartnerCard key={`${partner.id}-${from}-${to}`} partner={partner} share={share} capital={capital.get(partner.id ?? 0) ?? 0} suggested={suggested} money={money} valid={valid}
                preview={(amount) => mode === 'capital'
                  ? partnerShares(list, [...ledger, { partnerId: partner.id!, partnerName: partner.name, amount, kind: 'reinvest', createdAt: 0, syncStatus: 'pending' }], mode).get(partner.id!) ?? share
                  : value > 0 && amount > 0 ? reinvestedShares(list, partner.id!, amount, value).get(partner.id!) ?? share : share}
                onPay={async (amount, reinvest) => onPaid(await payPartner({ partnerId: partner.id!, amount, reinvest, from, to, method }))} />
            })}
          </div>
        </>
      ) : null}
    </section>
  )
}

function PartnerCard({ partner, share, capital, suggested, money, valid, preview, onPay }: { partner: Partner; share: number; capital: number; suggested: number; money: (value: number) => string; valid: boolean; preview: (amount: number) => number; onPay: (amount: number, reinvest: boolean) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const reinvest = Boolean(partner.reinvest)
  const amount = draft === null ? suggested : roundMoney(parseMoney(draft))

  async function pay() {
    setBusy(true); setError('')
    try { await onPay(amount, reinvest); setDraft(null) } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo registrar.') } finally { setBusy(false) }
  }

  return (
    <article className="space-y-3 rounded-2xl bg-white/5 p-4" aria-label={`Socio ${partner.name}`}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-semibold">{partner.name}</p>
          <p className="text-xs text-slate-400">Capital aportado {money(capital)} · Utilidad pendiente {money(suggested)}</p>
        </div>
        <span className="rounded-full bg-cyan-400/15 px-2.5 py-1 text-sm font-semibold text-cyan-200">{share}%</span>
      </div>
      <Switch label="Reinvertir en el negocio" help={reinvest ? 'El monto se suma a su capital y aumenta sus acciones.' : 'Retira su utilidad y conserva su porcentaje.'} checked={reinvest} onChange={(next) => void setPartnerReinvest(partner.id!, next).catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo cambiar.'))} />
      <label className="block text-xs text-slate-400">Monto
        <input value={draft ?? (suggested ? suggested.toFixed(2) : '')} onChange={(event) => setDraft(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
      </label>
      <p className="text-xs text-slate-400">Acciones después: {reinvest && amount > 0 ? `${share}% → ${preview(amount)}%` : `${share}% (sin cambios)`}</p>
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      <button type="button" disabled={busy || !valid || !(amount > 0)} onClick={() => void pay()} className="w-full rounded-2xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-40">{reinvest ? 'Reinvertir utilidad' : 'Registrar retiro'}</button>
    </article>
  )
}
