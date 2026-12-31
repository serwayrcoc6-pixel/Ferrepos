import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type ReactNode } from 'react'
import { payCustomerCredit } from '../db/admin'
import { db, getSettings } from '../db/database'
import { collectCod, updateExpense, updateSaleDetails } from '../db/records'
import { saveTicketWidth } from '../db/operations'
import { customerSchedule, DOWN_PAYMENT_METHODS, overdueDays } from '../lib/credit'
import { formatDate } from '../lib/dates'
import { saleFolio } from '../lib/folio'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { PAYMENT_LABELS, type AppSettings, type CashMovement, type CreditPayment, type DownPaymentMethod, type PaymentMethod, type Sale } from '../types'
import { CreditPaymentTicket } from './CreditPaymentTicket'
import { PosDialog } from './PosTools'

const ABONO_METHODS: PaymentMethod[] = ['cash', 'transfer', 'card']
const ABONO_LABELS: Record<PaymentMethod, string> = { cash: 'Efectivo en caja', transfer: 'Transferencia', card: 'Tarjeta', credit: 'Crédito', cod: 'Contra entrega' }

function useMoney() {
  const settings = useLiveQuery(() => getSettings())
  return (value: number) => formatMoney(value, settings?.locale ?? 'es-MX', settings?.currency ?? 'MXN')
}

function ActionDialog({ title, onClose, onSubmit, submit, danger = false, disabled = false, children }: { title: string; onClose: () => void; onSubmit: () => Promise<void>; submit: string; danger?: boolean; disabled?: boolean; children: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run() {
    setBusy(true)
    setError('')
    try {
      await onSubmit()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.')
      setBusy(false)
    }
  }
  return (
    <PosDialog title={title} onClose={onClose}>
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void run() }}>
        {children}
        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl bg-white/10 px-4 py-2 text-sm">Cancelar</button>
          <button type="submit" disabled={busy || disabled} className={`rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${danger ? 'bg-orange-500 text-white' : 'bg-cyan-400 text-slate-950'}`}>{busy ? 'Guardando…' : submit}</button>
        </div>
      </form>
    </PosDialog>
  )
}

export function ConfirmDelete({ title, message, onConfirm, onClose }: { title: string; message: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  return (
    <ActionDialog title={title} onClose={onClose} onSubmit={onConfirm} submit="Sí, eliminar" danger>
      <p className="text-sm text-slate-300">{message}</p>
    </ActionDialog>
  )
}

export function CodCollectDialog({ kind, id, label, amount, onClose, onDone }: { kind: 'sale' | 'purchase'; id: number; label: string; amount?: number; onClose: () => void; onDone: (message: string) => void }) {
  const money = useMoney()
  const [method, setMethod] = useState<DownPaymentMethod>('cash')
  return (
    <ActionDialog title="Cobrar contra entrega" onClose={onClose} submit="Registrar cobro" onSubmit={async () => {
      await collectCod(kind, id, method)
      onDone(`Cobro contra entrega de ${label} registrado.`)
    }}>
      <p className="text-sm text-slate-300">{label}{amount !== undefined ? ` · ${money(amount)}` : ''}</p>
      <label className="block text-xs text-slate-400">
        Forma de cobro
        <select value={method} onChange={(event) => setMethod(event.target.value as DownPaymentMethod)} className="field mt-1">
          {DOWN_PAYMENT_METHODS.map((item) => <option key={item} value={item}>{PAYMENT_LABELS[item]}</option>)}
        </select>
      </label>
      <p className="text-xs text-slate-400">{kind === 'sale' ? 'El cobro se suma al turno de caja abierto.' : 'Marca el pedido del cliente como cobrado. El pago al proveedor se registra por separado.'}</p>
    </ActionDialog>
  )
}

export function CreditPayDialog({ customerId, onClose, onDone }: { customerId?: number; onClose: () => void; onDone: (message: string) => void }) {
  const settings = useLiveQuery(() => getSettings())
  const money = (value: number) => formatMoney(value, settings?.locale ?? 'es-MX', settings?.currency ?? 'MXN')
  const debtors = useLiveQuery(async () => {
    const [customers, credits, sales, returns] = await Promise.all([
      db.customers.orderBy('name').toArray(),
      db.credits.toArray(),
      db.sales.where('paymentMethod').equals('credit').toArray(),
      db.returns.toArray(),
    ])
    const now = Date.now()
    return customers.flatMap((customer) => {
      const balance = credits.find((credit) => credit.customerName === customer.name)?.balance ?? 0
      if (!customer.id || balance <= 0) return []
      const schedule = customerSchedule(sales.filter((sale) => sale.customerId === customer.id || sale.customerName === customer.name), returns, balance, now)
      const open = schedule.filter((item) => item.status !== 'paid')
      const next = open[0]
      const late = overdueDays(schedule, now)
      return [{
        id: customer.id,
        name: customer.name,
        balance,
        remaining: open.length,
        nextAt: next?.dueAt,
        nextDue: next ? roundMoney(next.amount - next.paid) : balance,
        late,
      }]
    })
  }, [])
  const [selected, setSelected] = useState(customerId ? String(customerId) : '')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<CreditPayment | null>(null)
  const debtor = debtors?.find((item) => String(item.id) === selected)

  async function save() {
    if (!debtor) return
    setBusy(true)
    setError('')
    try {
      const payment = await payCustomerCredit(debtor.id, parseMoney(amount), note.trim() || undefined, method)
      onDone(`Abono de ${debtor.name} registrado.`)
      setReceipt(payment)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el abono.')
      setBusy(false)
    }
  }

  if (receipt && settings) {
    return <CreditPaymentTicket payment={receipt} settings={settings as AppSettings} justPaid onClose={onClose} onWidthChange={(width) => void saveTicketWidth(width)} />
  }

  return (
    <PosDialog title="Abonar crédito" onClose={onClose}>
      {debtors && debtors.length === 0 ? <p className="text-sm text-slate-400">No hay clientes con deuda pendiente.</p> : (
        <div className="space-y-3">
          {!customerId ? (
            <ul className="max-h-64 space-y-2 overflow-y-auto" aria-label="Clientes con deuda">
              {(debtors ?? []).map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => { setSelected(String(item.id)); setAmount(String(item.nextDue)) }} aria-pressed={selected === String(item.id)} className={`w-full rounded-2xl px-3 py-3 text-left ring-1 ${selected === String(item.id) ? 'bg-cyan-400/15 ring-cyan-400/40' : 'bg-white/5 ring-white/10'}`}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-medium">{item.name}</span>
                      {item.late > 0 ? (
                        <span className="animate-pulse rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">VENCIDO / ATRASADO ({item.late} {item.late === 1 ? 'día' : 'días'})</span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300">AL DÍA</span>
                      )}
                    </span>
                    <span className="mt-1 block text-sm text-slate-300">Saldo pendiente {money(item.balance)}</span>
                    <span className="mt-0.5 block text-xs text-slate-400">
                      {item.remaining} {item.remaining === 1 ? 'cuota pendiente' : 'cuotas pendientes'}
                      {item.nextAt ? ` · próximo pago ${formatDate(item.nextAt, settings?.locale ?? 'es-MX')}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : debtor ? (
            <div className="rounded-2xl bg-white/5 p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{debtor.name}</p>
                {debtor.late > 0 ? (
                  <span className="animate-pulse rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">VENCIDO / ATRASADO ({debtor.late} {debtor.late === 1 ? 'día' : 'días'})</span>
                ) : (
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300">AL DÍA</span>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-300">Saldo pendiente {money(debtor.balance)}</p>
              <p className="text-xs text-slate-400">{debtor.remaining} {debtor.remaining === 1 ? 'cuota pendiente' : 'cuotas pendientes'}{debtor.nextAt ? ` · próximo pago ${formatDate(debtor.nextAt, settings?.locale ?? 'es-MX')}` : ''}</p>
            </div>
          ) : <p className="text-sm text-slate-400">Este cliente no tiene saldo pendiente.</p>}
          {debtor ? (
            <>
              <label className="block text-xs text-slate-400">
                Monto del abono
                <input value={amount} onChange={(event) => setAmount(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
              </label>
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Método de pago">
                {ABONO_METHODS.map((option) => (
                  <button key={option} type="button" aria-pressed={method === option} onClick={() => setMethod(option)} className={`rounded-xl px-1 py-2 text-xs ${method === option ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{ABONO_LABELS[option]}</button>
                ))}
              </div>
              <label className="block text-xs text-slate-400">
                Nota (opcional)
                <input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-1" />
              </label>
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              <button type="button" disabled={busy} onClick={() => void save()} className="w-full rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? 'Registrando…' : 'Confirmar abono'}</button>
            </>
          ) : null}
        </div>
      )}
    </PosDialog>
  )
}

function toLocal(value: number): string {
  return new Date(value - new Date(value).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function SaleEditDialog({ sale, onClose, onDone }: { sale: Sale; onClose: () => void; onDone: (message: string) => void }) {
  const [phone, setPhone] = useState(sale.customerPhone ?? '')
  const [at, setAt] = useState(sale.deliveryAt ? toLocal(sale.deliveryAt) : '')
  return (
    <ActionDialog title={`Editar ${saleFolio(sale.id)}`} onClose={onClose} submit="Guardar cambios" onSubmit={async () => {
      await updateSaleDetails(sale.id!, { customerPhone: phone, deliveryAt: at ? new Date(at).getTime() : undefined })
      onDone(`Datos de ${saleFolio(sale.id)} actualizados.`)
    }}>
      <label className="block text-xs text-slate-400">
        Teléfono del cliente
        <input value={phone} onChange={(event) => setPhone(event.target.value)} className="field mt-1" inputMode="tel" />
      </label>
      {sale.deliveryMode === 'delivery' ? (
        <label className="block text-xs text-slate-400">
          Fecha y hora de entrega
          <input type="datetime-local" value={at} onChange={(event) => setAt(event.target.value)} className="field mt-1" />
        </label>
      ) : null}
    </ActionDialog>
  )
}

export function ExpenseEditDialog({ expense, onClose, onDone }: { expense: CashMovement; onClose: () => void; onDone: (message: string) => void }) {
  const [concept, setConcept] = useState(expense.concept)
  const [amount, setAmount] = useState(String(expense.amount))
  return (
    <ActionDialog title="Editar gasto" onClose={onClose} submit="Guardar gasto" onSubmit={async () => {
      await updateExpense(expense.id!, { concept, amount: parseMoney(amount) })
      onDone('Gasto actualizado.')
    }}>
      <label className="block text-xs text-slate-400">
        Concepto
        <input value={concept} onChange={(event) => setConcept(event.target.value)} className="field mt-1" required />
      </label>
      <label className="block text-xs text-slate-400">
        Monto
        <input value={amount} onChange={(event) => setAmount(event.target.value)} className="field mt-1" inputMode="decimal" required />
      </label>
    </ActionDialog>
  )
}
