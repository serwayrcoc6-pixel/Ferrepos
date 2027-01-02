import { saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { Banknote, ClipboardCheck, CreditCard, Gift, Landmark } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '../context/SessionContext'
import { db, getOpenShift, getSettings } from '../db/database'
import { registerReturn } from '../db/operations'
import { creditRefund } from '../lib/credit'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { pointsRefundAvailable, refundLabel, refundPoints, refundTotal, returnDestinationLabel, returnLineKey } from '../lib/returns'
import { PAYMENT_LABELS, REFUND_LABELS, type PaymentMethod, type RefundCreditKind, type ReturnCondition, type ReturnDestination, type Sale } from '../types'

const METHODS: [Exclude<PaymentMethod, 'cod'>, typeof Banknote][] = [['cash', Banknote], ['card', CreditCard], ['transfer', Landmark], ['credit', Gift]]

export function ReturnDialog({ sale, onClose, onDone }: { sale: Sale; onClose: () => void; onDone: (message: string) => void }) {
  const session = useSession()
  const returns = useLiveQuery(() => db.returns.where('saleId').equals(sale.id ?? 0).toArray(), [sale.id], [])
  const settings = useLiveQuery(() => getSettings())
  const shift = useLiveQuery(() => getOpenShift(session.user?.id), [session.user?.id])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const credits = useLiveQuery(() => db.credits.toArray(), [], [])
  const [qty, setQty] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const [method, setMethod] = useState<PaymentMethod>(sale.paymentMethod === 'cod' ? sale.cod?.method ?? 'cash' : sale.paymentMethod)
  const [creditKind, setCreditKind] = useState<RefundCreditKind>('credit')
  const [holderId, setHolderId] = useState(sale.customerId ? String(sale.customerId) : '')
  const [condition, setCondition] = useState<ReturnCondition | null>(null)
  const [destination, setDestination] = useState<ReturnDestination | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lines = sale.items.filter((item, index) => sale.items.findIndex((other) => returnLineKey(other) === returnLineKey(item)) === index)
  const money = (value: number) => formatMoney(value, settings?.locale ?? 'es-MX', settings?.currency ?? 'MXN')

  const selected = lines.map((item) => ({ ...item, qty: Math.max(0, parseMoney(qty[returnLineKey(item)] || '0')) })).filter((item) => item.qty > 0)
  const total = refundTotal(sale, selected)
  const pointsOn = settings ? pointsRefundAvailable(settings) : false
  const kind: RefundCreditKind = pointsOn ? creditKind : 'credit'
  const holder = (customers ?? []).find((customer) => String(customer.id) === holderId)
  const debt = holder ? (credits ?? []).find((credit) => credit.customerName === holder.name)?.balance ?? 0 : 0
  const owed = holder && sale.paymentMethod === 'credit' && sale.customerName === holder.name ? creditRefund(sale, total) : total
  const toDebt = roundMoney(Math.min(owed, Math.max(0, debt)))
  const toCredit = roundMoney(Math.max(0, total - toDebt))
  const inspected = condition === 'intact' || (condition === 'damaged' && destination !== null)
  const missing = !selected.length ? 'Indica cuántas piezas regresan.'
    : !condition ? 'Completa la lista de verificación.'
    : !inspected ? 'Indica si el artículo regresa a stock o va a merma.'
    : method === 'credit' && !holder ? 'Selecciona el cliente que recibe el saldo a favor.'
    : !shift ? 'Abre la caja para registrar una devolución.'
    : ''

  async function submit() {
    if (!sale.id || !condition || missing) return
    setError('')
    setBusy(true)
    try {
      const record = await registerReturn({
        saleId: sale.id,
        items: selected.map((item) => ({ productId: item.productId, qty: item.qty, saleUnit: item.saleUnit ?? 'unit' })),
        reason,
        cashierName: session.user?.name,
        refundMethod: method,
        condition,
        destination: destination ?? undefined,
        creditKind: method === 'credit' ? kind : undefined,
        customerId: method === 'credit' ? holder?.id : undefined,
      })
      onDone(`Devolución aprobada: ${money(record.total)} · ${refundLabel(record)}. ${returnDestinationLabel(record)}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la devolución.')
    } finally {
      setBusy(false)
    }
  }

  const choice = (active: boolean, tone = 'bg-cyan-400/15 ring-1 ring-cyan-400/60') => `rounded-2xl px-3 py-2.5 text-sm ${active ? tone : 'bg-white/5'}`

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/70 p-3 sm:p-4">
      <div role="dialog" aria-label="Registrar devolución" className="panel-solid flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-3xl">
        <div className="min-h-0 flex-1 overflow-auto p-5">
        <h3 className="text-lg font-semibold">Devolver venta {saleFolio(sale.id)}</h3>
        <p className="mt-1 text-sm text-slate-400">{sale.customerName || 'Cliente mostrador'} · Pagado con {PAYMENT_LABELS[sale.paymentMethod]}</p>
        <ul className="mt-4 space-y-2">
          {lines.map((item) => {
            const key = returnLineKey(item)
            const label = lines.some((other) => other !== item && other.productId === item.productId) ? `${item.name} (${item.unitLabel ?? 'Unidad'})` : item.name
            const left = roundMoney(item.qty - (returns ?? []).flatMap((entry) => entry.items).filter((entry) => returnLineKey(entry) === key).reduce((sum, entry) => sum + entry.qty, 0))
            return (
              <li key={key} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0">{label} <span className="text-slate-400">· quedan {left}</span></span>
                <span className="w-24 shrink-0">
                  <input aria-label={`Cantidad a devolver de ${label}`} value={qty[key] ?? ''} onChange={(event) => setQty((current) => ({ ...current, [key]: event.target.value }))} className="field" inputMode="decimal" placeholder="0" disabled={left <= 0} />
                </span>
              </li>
            )
          })}
        </ul>
        <input aria-label="Motivo de la devolución" value={reason} onChange={(event) => setReason(event.target.value)} className="field mt-3" placeholder="Motivo (opcional)" />

        <fieldset className="mt-4 rounded-2xl border border-white/10 p-3">
          <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-cyan-300"><ClipboardCheck className="h-4 w-4" />Lista de verificación obligatoria</legend>
          <p id="return-check" className="text-sm font-medium">¿El artículo y empaque están intactos, completos y sin uso?</p>
          <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="return-check">
            <button type="button" role="radio" aria-checked={condition === 'intact'} onClick={() => { setCondition('intact'); setDestination(null) }} className={choice(condition === 'intact')}>Sí, está intacto</button>
            <button type="button" role="radio" aria-checked={condition === 'damaged'} onClick={() => setCondition('damaged')} className={choice(condition === 'damaged', 'bg-orange-500/15 ring-1 ring-orange-400/60')}>No, está dañado o abierto</button>
          </div>
          {condition === 'intact' ? <p className="mt-2 text-xs text-cyan-200">El artículo regresa al stock.</p> : null}
          {condition === 'damaged' ? (
            <div className="mt-3">
              <p id="return-destination" className="text-sm font-medium">¿Regresa a stock o va a merma?</p>
              <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="return-destination">
                <button type="button" role="radio" aria-checked={destination === 'stock'} onClick={() => setDestination('stock')} className={choice(destination === 'stock')}>Regresa a stock</button>
                <button type="button" role="radio" aria-checked={destination === 'waste'} onClick={() => setDestination('waste')} className={choice(destination === 'waste', 'bg-orange-500/15 ring-1 ring-orange-400/60')}>Va a merma</button>
              </div>
              {destination === 'waste' ? <p className="mt-2 text-xs text-orange-300">No se suma al inventario y su costo queda como pérdida.</p> : null}
            </div>
          ) : null}
        </fieldset>

        <div className="mt-4">
          <p id="refund-method" className="text-sm font-medium">Método de reembolso</p>
          <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="refund-method">
            {METHODS.map(([id, Icon]) => (
              <button key={id} type="button" role="radio" aria-checked={method === id} onClick={() => setMethod(id)} className={`flex items-center gap-2 text-left ${choice(method === id)}`}>
                <Icon className="h-4 w-4 shrink-0 text-cyan-300" />{REFUND_LABELS[id]}
              </button>
            ))}
          </div>
          {method === 'cash' ? <p className="mt-2 text-xs text-slate-400">{shift ? `Se descontará ${money(total)} de la caja abierta de ${shift.cashier}.` : 'La caja está cerrada. Abre un turno para reembolsar en efectivo.'}</p> : null}
          {method === 'card' || method === 'transfer' ? <p className="mt-2 text-xs text-slate-400">El efectivo de la caja no cambia.</p> : null}
          {method === 'credit' ? (
            <div className="mt-2 grid gap-2 rounded-2xl bg-white/5 p-3">
              <label className="text-xs text-slate-400">Cliente que recibe el saldo
                <select value={holderId} onChange={(event) => setHolderId(event.target.value)} className="field mt-1">
                  <option value="">Selecciona un cliente</option>
                  {(customers ?? []).map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de saldo a favor">
                <button type="button" role="radio" aria-checked={kind === 'credit'} onClick={() => setCreditKind('credit')} className={choice(kind === 'credit')}>Crédito a favor</button>
                <button type="button" role="radio" disabled={!pointsOn} aria-checked={kind === 'points'} onClick={() => setCreditKind('points')} className={`${choice(kind === 'points')} disabled:opacity-40`}>Puntos</button>
              </div>
              <p className="text-xs text-cyan-200">
                {kind === 'points' ? `Se abonarán ${refundPoints(total, settings?.loyaltyPointValue ?? 0)} puntos al cliente.`
                  : toDebt > 0 ? `${money(toDebt)} se aplican a su deuda${toCredit > 0 ? ` y ${money(toCredit)} quedan como saldo a favor` : ''}.`
                  : `${money(total)} quedan como saldo a favor para su próxima compra.`}
              </p>
            </div>
          ) : null}
          {sale.paymentMethod === 'credit' && method !== 'credit' ? <p className="mt-2 text-xs text-orange-300">Esta venta fue a crédito. Con este método la deuda del cliente no cambia.</p> : null}
        </div>

        </div>
        <div className="shrink-0 border-t border-white/10 px-5 py-3">
        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-400">Total a reembolsar</span>
          <span className="text-xl font-semibold tabular-nums">{money(total)}</span>
        </div>
        {error ? <p role="alert" className="mt-1 text-sm text-orange-300">{error}</p> : missing ? <p className="mt-1 text-xs text-slate-400">{missing}</p> : null}
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy || Boolean(missing)} onClick={() => void submit()} className="flex-1 rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Registrando…' : 'Aprobar devolución'}</button>
          <button type="button" onClick={onClose} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">Cancelar</button>
        </div>
        </div>
      </div>
    </div>
  )
}
