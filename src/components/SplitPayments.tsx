import { Plus, Trash2 } from 'lucide-react'
import { parseMoney, roundMoney } from '../lib/money'
import { PURCHASE_PAY_LABELS, type PurchasePayMethod } from '../types'

export interface SplitDraft {
  method: PurchasePayMethod
  amount: string
}

const METHODS = Object.keys(PURCHASE_PAY_LABELS) as PurchasePayMethod[]

export function SplitPayments({ parts, onChange, target, money }: { parts: SplitDraft[]; onChange: (parts: SplitDraft[]) => void; target: number; money: (value: number) => string }) {
  const covered = roundMoney(parts.reduce((sum, part) => sum + Math.max(0, parseMoney(part.amount)), 0))
  const remaining = roundMoney(target - covered)
  const update = (index: number, patch: Partial<SplitDraft>) => onChange(parts.map((part, i) => (i === index ? { ...part, ...patch } : part)))
  const changeMethod = (index: number, method: PurchasePayMethod) => {
    const previous = parts[index].method
    onChange(parts.map((part, i) => (i === index ? { ...part, method } : part.method === method ? { ...part, method: previous } : part)))
  }
  const free = METHODS.find((method) => !parts.some((part) => part.method === method))

  return (
    <div className="space-y-2" role="group" aria-label="Pago mixto">
      {parts.map((part, index) => {
        const own = Math.max(0, parseMoney(part.amount))
        return (
          <div key={index} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <select aria-label={`Método del pago ${index + 1}`} value={part.method} onChange={(event) => changeMethod(index, event.target.value as PurchasePayMethod)} className="field min-w-0 flex-1">
              {METHODS.map((method) => <option key={method} value={method}>{PURCHASE_PAY_LABELS[method]}</option>)}
            </select>
            <span className="w-28 shrink-0">
              <input aria-label={`Monto del pago ${index + 1}`} value={part.amount} onChange={(event) => update(index, { amount: event.target.value })} className="field" inputMode="decimal" placeholder="0.00" />
            </span>
            {remaining > 0 ? (
              <button type="button" aria-label={`Cubrir el resto con el pago ${index + 1}`} title="Cubrir el resto" onClick={() => update(index, { amount: String(roundMoney(own + remaining)) })} className="shrink-0 rounded-xl bg-white/10 px-2 py-2 text-xs">Resto</button>
            ) : null}
            {parts.length > 2 ? (
              <button type="button" aria-label={`Quitar pago ${index + 1}`} onClick={() => onChange(parts.filter((_, i) => i !== index))} className="shrink-0 rounded-xl bg-white/10 p-2.5"><Trash2 className="h-3.5 w-3.5" /></button>
            ) : null}
          </div>
        )
      })}
      {free ? (
        <button type="button" onClick={() => onChange([...parts, { method: free, amount: remaining > 0 ? String(remaining) : '' }])} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs">
          <Plus className="h-3.5 w-3.5" />Agregar forma de pago
        </button>
      ) : null}
      <div className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm ${remaining === 0 && target > 0 ? 'bg-cyan-400/10 text-cyan-200' : 'status-low'}`} role="status" aria-label="Saldo del pago mixto">
        <span>{target <= 0 ? 'Agrega productos para calcular el pago' : remaining > 0 ? 'Falta por cubrir' : remaining < 0 ? 'Excede el monto' : 'Pago cubierto'}</span>
        <span className="font-semibold tabular-nums">{money(remaining === 0 ? covered : Math.abs(remaining))}</span>
      </div>
    </div>
  )
}
