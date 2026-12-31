import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { allowedInstallmentMax, CREDIT_UNIT as UNIT, creditInterest, creditTermsProblem, MAX_INSTALLMENTS, previewCreditPlan, resolveCreditTerms } from '../lib/credit'
import { formatDate } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { CREDIT_FREQUENCY_LABELS, type CreditFrequency, type CreditRules, type CreditTerms } from '../types'

export function CreditTermsEditor({ value, onChange, amount, locale, currency, previewLabel = 'Plan de pagos', maxInstallments = MAX_INSTALLMENTS, frequencies = Object.keys(CREDIT_FREQUENCY_LABELS) as CreditFrequency[], rules, locked = false }: {
  value: CreditTerms
  onChange: (terms: CreditTerms) => void
  amount: number
  locale: string
  currency: string
  previewLabel?: string
  maxInstallments?: number
  frequencies?: CreditFrequency[]
  rules?: CreditRules
  locked?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const resolved = rules ? resolveCreditTerms(rules, value) : value
  const limit = rules ? allowedInstallmentMax(rules, resolved.frequency) : maxInstallments
  const problem = rules ? creditTermsProblem(rules, { ...resolved, installments: value.installments }) : value.installments > limit ? `El máximo permitido es de ${limit} cuotas.` : ''
  const interest = rules ? creditInterest(rules, resolved.frequency, value.installments) : null
  const plan = previewCreditPlan(amount, rules ? { ...resolved, installments: value.installments, interestRate: interest?.rate ?? 0 } : value)
  const money = (n: number) => formatMoney(n, locale, currency)
  const [one, many] = UNIT[resolved.frequency]
  const rows = plan ? (expanded ? plan.schedule : plan.schedule.slice(0, 4)) : []

  function choose(frequency: CreditFrequency) {
    if (locked) return
    const nextMax = rules ? allowedInstallmentMax(rules, frequency) : maxInstallments
    const installments = Math.min(Math.max(1, value.installments || 1), nextMax)
    onChange(rules ? resolveCreditTerms(rules, { ...value, frequency, installments }) : { ...value, frequency, installments })
  }

  return (
    <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/5 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold"><CalendarClock className="h-4 w-4 text-cyan-300" /> Crédito / Fiado a plazos</p>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(1, frequencies.length)}, minmax(0, 1fr))` }} role="group" aria-label="Frecuencia de pago">
        {frequencies.map((frequency) => (
          <button
            key={frequency}
            type="button"
            disabled={locked}
            aria-pressed={resolved.frequency === frequency}
            onClick={() => choose(frequency)}
            className={`rounded-xl px-1 py-2 text-xs disabled:opacity-70 ${resolved.frequency === frequency ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}
          >
            {CREDIT_FREQUENCY_LABELS[frequency]}
          </button>
        ))}
      </div>
      <label className="block text-xs text-slate-400">
        Número de cuotas ({many})
        <input
          type="number"
          min={1}
          max={limit}
          step={1}
          disabled={locked}
          value={value.installments || ''}
          onChange={(event) => {
            const installments = Math.floor(Number(event.target.value))
            onChange(rules ? resolveCreditTerms(rules, { ...resolved, installments }) : { ...value, installments })
          }}
          className="field mt-1 disabled:opacity-70"
        />
      </label>
      <p className="text-xs text-slate-400">Máximo para {CREDIT_FREQUENCY_LABELS[resolved.frequency].toLowerCase()}: {limit} {limit === 1 ? one : many}.</p>
      {problem ? <p role="alert" className="text-xs text-orange-300">{problem}</p> : null}
      {interest && plan ? (
        interest.free ? (
          <p className="rounded-xl bg-emerald-300 px-3 py-2 text-xs font-bold text-emerald-950">✓ SIN INTERÉS (0%)</p>
        ) : (
          <p className="rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950">⚠️ INTERÉS APLICADO: {interest.rate}% (+{money(plan.interest)})</p>
        )
      ) : null}
      {plan ? (
        <div className="rounded-xl bg-black/20 p-2.5 text-xs" aria-live="polite">
          <p className="font-semibold">{previewLabel}: {plan.installments} {plan.installments === 1 ? 'cuota' : 'cuotas'} de {money(plan.schedule[0].amount)}</p>
          <p className="mt-0.5 text-slate-400">
            {plan.installments} {plan.installments === 1 ? one : many}
          </p>
          {plan.interest > 0 ? <p className="mt-1 text-sm font-bold text-amber-300">Recargo por interés: {money(plan.interest)}</p> : null}
          <p className="mt-0.5 text-slate-300">Total a pagar <strong className="text-slate-100">{money(plan.total)}</strong></p>
          <ol className="mt-2 max-h-48 space-y-1 overflow-auto">
            {rows.map((item) => (
              <li key={item.number} className="flex justify-between gap-2 tabular-nums">
                <span className="text-slate-400">#{item.number} · {formatDate(item.dueAt, locale)}</span>
                <span>{money(item.amount)}</span>
              </li>
            ))}
          </ol>
          {plan.schedule.length > 4 ? (
            <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-1.5 text-cyan-300 underline">
              {expanded ? 'Ocultar cuotas' : `Ver las ${plan.schedule.length} cuotas`}
            </button>
          ) : null}
        </div>
      ) : (
        <p className="text-xs status-text-out">Indica de 1 a {limit} cuotas.</p>
      )}
    </div>
  )
}
