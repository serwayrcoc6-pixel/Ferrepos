import { useLiveQuery } from 'dexie-react-hooks'
import { Building2, CircleHelp, Droplets, Truck, UtensilsCrossed, Wrench, X } from 'lucide-react'
import { useState } from 'react'
import { getOpenShift, getSettings } from '../db/database'
import { registerExpense, saveTicketWidth } from '../db/operations'
import { ReceiptAskDialog } from './ReceiptAskDialog'
import { LinesAskTicket } from './ReceiptTickets'
import { expenseDocument, linesTicketText } from '../lib/receiptDocs'
import { cashMoveLines, OperationReceipt } from './OperationReceipt'
import { useSession } from '../context/SessionContext'
import { printMode, pulseCashDrawer } from '../lib/printRules'
import type { AppSettings, CashMovement } from '../types'
import { formatDate, fromDateInput, stampForDate, toDateInput } from '../lib/dates'
import { formatMoney, parseMoney } from '../lib/money'
import { EXPENSE_CATEGORIES, EXPENSE_METHOD_LABELS, type ExpenseCategory, type ExpenseMethod } from '../types'

const GUIDES: Record<ExpenseCategory, { icon: typeof Truck; concept: string; hint: string; payee: string; payeeHint: string }> = {
  Flete: { icon: Truck, concept: '¿Qué mercancía se transportó?', hint: 'Ej. Traslado de cemento a la bodega', payee: '¿Quién hizo el flete?', payeeHint: 'Transportista o empresa' },
  'Luz/Agua': { icon: Droplets, concept: '¿Qué servicio y de qué periodo?', hint: 'Ej. Recibo de luz de diciembre', payee: '¿A qué compañía se pagó?', payeeHint: 'Compañía de luz o agua' },
  Alquiler: { icon: Building2, concept: '¿Qué espacio y qué mes se paga?', hint: 'Ej. Renta del local de diciembre', payee: '¿Quién es el arrendador?', payeeHint: 'Nombre del propietario' },
  Comida: { icon: UtensilsCrossed, concept: '¿Para quién fue la comida?', hint: 'Ej. Almuerzo del equipo de bodega', payee: '¿Dónde se compró?', payeeHint: 'Restaurante o tienda' },
  Mantenimiento: { icon: Wrench, concept: '¿Qué se reparó o mantuvo?', hint: 'Ej. Reparación de la cortina metálica', payee: '¿Quién realizó el trabajo?', payeeHint: 'Técnico o proveedor' },
  Otro: { icon: CircleHelp, concept: '¿En qué se gastó?', hint: 'Describe el gasto', payee: '¿A quién se le pagó?', payeeHint: 'Persona o negocio' },
}

const METHODS = Object.entries(EXPENSE_METHOD_LABELS) as [ExpenseMethod, string][]
const STEPS = ['Categoría', 'Detalle', 'Pago', 'Confirmar']

export function ExpenseDialog({ locale, currency, onClose, onSaved }: { locale: string; currency: string; onClose: () => void; onSaved: (message: string) => void }) {
  const session = useSession()
  const shift = useLiveQuery(() => getOpenShift(session.user?.id), [session.user?.id])
  const settings = useLiveQuery(() => getSettings())
  const [savedMove, setSavedMove] = useState<CashMovement | null>(null)
  const [askPrint, setAskPrint] = useState(false)
  const [showReceipt, setShowReceipt] = useState(false)
  const [autoPrint, setAutoPrint] = useState(false)
  const [step, setStep] = useState(0)
  const [category, setCategory] = useState<ExpenseCategory | null>(null)
  const [amount, setAmount] = useState('')
  const [concept, setConcept] = useState('')
  const [payee, setPayee] = useState('')
  const [date, setDate] = useState(() => toDateInput(Date.now()))
  const [chosen, setMethod] = useState<ExpenseMethod | null>(null)
  const method: ExpenseMethod = chosen ?? (shift?.id ? 'register' : 'cash')
  const [receipt, setReceipt] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const guide = category ? GUIDES[category] : null
  const value = parseMoney(amount)
  const money = (n: number) => formatMoney(n, locale, currency)

  function next() {
    setError('')
    if (step === 0 && !category) return setError('Elige una categoría.')
    if (step === 1) {
      if (value <= 0) return setError('Indica un monto mayor a cero.')
      if (!concept.trim()) return setError('Responde en qué se gastó.')
      if (!date) return setError('Indica la fecha del gasto.')
    }
    if (step === 2 && method === 'register' && !shift?.id) return setError('No hay una caja abierta. Abre la caja o elige otro método de pago.')
    setStep((current) => Math.min(STEPS.length - 1, current + 1))
  }

  async function save() {
    if (!category) return
    setBusy(true)
    setError('')
    try {
      const saved = await registerExpense({
        category,
        amount: value,
        concept,
        payee,
        paymentMethod: method,
        receipt,
        createdAt: stampForDate(date),
      })
      onSaved(`Gasto de ${money(saved.amount)} registrado en ${category}.${saved.shiftId ? ' Se descontó del efectivo de la caja abierta.' : ''}`)
      const mode = printMode(settings, 'cashOut')
      const cash = Boolean(saved.shiftId)
      if (mode === 'off') {
        if (cash && settings) void pulseCashDrawer(settings)
        onClose()
      } else {
        setSavedMove(saved)
        if (mode === 'ask') setAskPrint(true)
        else {
          setAutoPrint(true)
          setShowReceipt(true)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el gasto.')
    } finally {
      setBusy(false)
    }
  }

  if (askPrint && savedMove && settings) {
    const lines = cashMoveLines('out', savedMove.amount, savedMove.concept, settings as AppSettings)
    return (
      <ReceiptAskDialog
        settings={settings as AppSettings}
        title="Gasto de caja"
        renderTicket={(width) => <LinesAskTicket title="Salida de caja" lines={lines} settings={settings as AppSettings} width={width} />}
        ticketText={linesTicketText('Salida de caja', lines, settings as AppSettings)}
        document={expenseDocument(savedMove, settings as AppSettings)}
        email={session.user?.email}
        drawer={Boolean(savedMove.shiftId)}
        onClose={onClose}
        onWidthChange={(width) => void saveTicketWidth(width)}
      />
    )
  }
  if (showReceipt && savedMove && settings) {
    return <OperationReceipt title="Salida de caja" lines={cashMoveLines('out', savedMove.amount, savedMove.concept, settings as AppSettings)} settings={settings as AppSettings} autoPrint={autoPrint} drawer={Boolean(savedMove.shiftId && settings.cashDrawerAuto)} onClose={onClose} onWidthChange={(width) => void saveTicketWidth(width)} />
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3" onClick={onClose}>
      <div role="dialog" aria-label="Registrar gasto" onClick={(event) => event.stopPropagation()} className="panel-solid max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Registrar gasto</h3>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        <ol className="mb-4 grid grid-cols-4 gap-1.5">
          {STEPS.map((label, index) => (
            <li key={label} className="text-[11px] text-slate-400">
              <span className={`mb-1 block h-1.5 rounded-full ${index <= step ? 'bg-cyan-400' : 'bg-white/10'}`} />
              {label}
            </li>
          ))}
        </ol>

        {step === 0 ? (
          <div>
            <p className="mb-3 font-medium">¿Qué tipo de gasto es?</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {EXPENSE_CATEGORIES.map((item) => {
                const Icon = GUIDES[item].icon
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={category === item}
                    onClick={() => { setCategory(item); setError(''); setStep(1) }}
                    className={`flex flex-col items-center gap-2 rounded-2xl px-3 py-4 text-sm ${category === item ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 hover:bg-white/15'}`}
                  >
                    <Icon className="h-5 w-5" />
                    {item}
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {step === 1 && guide ? (
          <div className="grid gap-3">
            <p className="text-xs text-cyan-200">Categoría: {category}</p>
            <label className="text-sm">¿Cuánto se pagó?
              <input autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
            </label>
            <label className="text-sm">{guide.concept}
              <input value={concept} onChange={(event) => setConcept(event.target.value)} className="field mt-1" placeholder={guide.hint} />
            </label>
            <label className="text-sm">{guide.payee} <span className="text-slate-400">(opcional)</span>
              <input value={payee} onChange={(event) => setPayee(event.target.value)} className="field mt-1" placeholder={guide.payeeHint} />
            </label>
            <label className="text-sm">¿Cuándo se hizo el gasto?
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-1" />
            </label>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="grid gap-3">
            <p className="text-sm">¿Cómo se pagó?</p>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={method === id} onClick={() => setMethod(id)} className={`rounded-xl px-2 py-2 text-sm ${method === id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>{label}</button>
              ))}
            </div>
            {method === 'register' ? (
              <p className={`rounded-2xl p-3 text-sm ${shift?.id ? 'bg-cyan-400/10 text-cyan-200' : 'status-low'}`}>
                {shift?.id ? `Se descontarán ${money(value)} automáticamente del efectivo de la caja abierta.` : 'No hay una caja abierta. Abre un turno para pagar con Caja.'}
              </p>
            ) : <p className="text-xs text-slate-400">Este método no modifica el efectivo de la caja.</p>}
            <label className="text-sm">¿Tienes número de factura o recibo? <span className="text-slate-400">(opcional)</span>
              <input value={receipt} onChange={(event) => setReceipt(event.target.value)} className="field mt-1" placeholder="Folio del comprobante" />
            </label>
          </div>
        ) : null}

        {step === 3 ? (
          <dl className="space-y-2 rounded-2xl bg-white/5 p-4 text-sm">
            {[
              ['Categoría', category ?? ''],
              ['Monto', money(value)],
              ['Concepto', concept],
              ['Pagado a', payee || '—'],
              ['Fecha', formatDate(fromDateInput(date), locale)],
              ['Forma de pago', `${EXPENSE_METHOD_LABELS[method]}${method === 'register' ? ' · se descuenta de la caja abierta' : ''}`],
              ['Comprobante', receipt || '—'],
            ].map(([label, detail]) => (
              <div key={label} className="flex justify-between gap-3"><dt className="text-slate-400">{label}</dt><dd className="text-right">{detail}</dd></div>
            ))}
          </dl>
        ) : null}

        {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
        {step > 0 ? (
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => { setError(''); setStep(step - 1) }} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">Atrás</button>
            {step < STEPS.length - 1 ? (
              <button type="button" onClick={next} className="flex-1 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Siguiente</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => void save()} className="flex-1 rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar gasto'}</button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
