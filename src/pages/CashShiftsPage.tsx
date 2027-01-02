import { useLiveQuery } from 'dexie-react-hooks'
import { useShowMore } from '../components/ShowMore'
import { useState } from 'react'
import { ExcelButton } from '../components/ExcelButton'
import { ConfirmDelete } from '../components/RecordDialogs'
import { deleteCashMovement } from '../db/records'
import { downloadExcel } from '../lib/excel'
import { CashDrawerButton } from '../components/CashDrawerButton'
import { CashTicketModal } from '../components/CashTicketModal'
import { HandoverAlerts } from '../components/HandoverAlerts'
import { useSession } from '../context/SessionContext'
import { CashRegistersOverview } from '../components/CashRegistersOverview'
import { db, getOpenShift, getSettings } from '../db/database'
import { addCashExpense, addCashIncome, closeShift, lastClosedShift, openShift, saveTicketWidth, shiftCashSummary } from '../db/operations'
import { playPosSound } from '../lib/soundEffects'
import { formatDateTime } from '../lib/dates'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { ReceiptAskDialog } from '../components/ReceiptAskDialog'
import { LinesAskTicket, ShiftAskTicket } from '../components/ReceiptTickets'
import { cashMoveDocument, linesTicketText, shiftCloseDocument, shiftTicketText } from '../lib/receiptDocs'
import { cashMoveLines, OperationReceipt } from '../components/OperationReceipt'
import { printMode, pulseCashDrawer } from '../lib/printRules'
import type { AppSettings, CashMovement, CashShift, ShiftCloseMode, TicketWidth } from '../types'

export function CashShiftsPage() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const shift = useLiveQuery(() => getOpenShift(session.user?.id), [session.user?.id])
  const history = useLiveQuery(() => db.shifts.orderBy('openedAt').reverse().toArray(), [], [])
  const lastClosed = useLiveQuery(async () => (await lastClosedShift(session.user?.id)) ?? null, [session.user?.id])
  const movements = useLiveQuery(
    () => (shift?.id ? db.cashMovements.where('shiftId').equals(shift.id).reverse().toArray() : Promise.resolve([] as CashMovement[])),
    [shift?.id],
    [] as CashMovement[],
  )
  const summary = useLiveQuery(
    () => (shift?.id ? shiftCashSummary(shift.id) : Promise.resolve(null)),
    [shift?.id],
  )
  const [openingDraft, setOpeningDraft] = useState<string | null>(null)
  const [openStep, setOpenStep] = useState<0 | 1 | 2>(0)
  const [opening, setOpening] = useState(false)
  const [handoverReason, setHandoverReason] = useState('')
  const [closeStep, setCloseStep] = useState<0 | 1 | 2>(0)
  const [closing, setClosing] = useState(false)
  const [moveKind, setMoveKind] = useState<'in' | 'out'>('out')
  const [moveAmount, setMoveAmount] = useState('')
  const [moveConcept, setMoveConcept] = useState('')
  const [countedCash, setCountedCash] = useState('')
  const [note, setNote] = useState('')
  const [closeMode, setCloseMode] = useState<ShiftCloseMode>('withdraw_all')
  const [leftForNext, setLeftForNext] = useState('')
  const [error, setError] = useState('')
  const [ticket, setTicket] = useState<CashShift | null>(null)
  const [ticketAsk, setTicketAsk] = useState<CashShift | null>(null)
  const [ticketAuto, setTicketAuto] = useState(false)
  const [moveReceipt, setMoveReceipt] = useState<{ kind: 'in' | 'out'; amount: number; concept: string; auto: boolean } | null>(null)
  const [moveAsk, setMoveAsk] = useState<{ kind: 'in' | 'out'; amount: number; concept: string } | null>(null)
  const [removing, setRemoving] = useState<CashMovement | null>(null)

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'

  const cashier = session.user?.name ?? 'Cajero'
  const expectedFloat = lastClosed?.leftForNext ?? 0
  const openingAmount = openingDraft ?? expectedFloat.toFixed(2)
  const openingValue = roundMoney(parseMoney(openingAmount))
  const adjustment = roundMoney(openingValue - expectedFloat)

  function startOpen() {
    setError('')
    if (!/^\d+([.,]\d{0,2})?$/.test(openingAmount.trim())) {
      setError('Escribe un monto inicial válido, por ejemplo 100.00 o 0.00.')
      return
    }
    setOpenStep(1)
  }

  async function handleOpen() {
    setError('')
    setOpening(true)
    try {
      await openShift(openingValue, cashier, handoverReason)
      playPosSound('cashOpen')
      setOpeningDraft(null)
      setHandoverReason('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir la caja.')
    } finally {
      setOpening(false)
      setOpenStep(0)
    }
  }

  function startClose() {
    setError('')
    if (!countedCash.trim()) {
      setError('Escribe el efectivo contado antes de cerrar la caja.')
      return
    }
    const counted = parseMoney(countedCash)
    if (counted < 0) {
      setError('El efectivo contado no puede ser negativo.')
      return
    }
    if (closeMode === 'leave_float') {
      const keep = parseMoney(leftForNext)
      if (keep <= 0) {
        setError('Indica cuánto queda para el próximo turno.')
        return
      }
      if (keep > counted) {
        setError('El fondo que dejas no puede ser mayor que el efectivo contado.')
        return
      }
    }
    setCloseStep(1)
  }

  async function handleMovement() {
    setError('')
    try {
      const amount = parseMoney(moveAmount)
      const concept = moveConcept
      if (moveKind === 'in') await addCashIncome(amount, concept)
      else await addCashExpense(amount, concept)
      setMoveAmount('')
      setMoveConcept('')
      const mode = printMode(settings, moveKind === 'in' ? 'cashIn' : 'cashOut')
      if (mode === 'off') {
        if (settings) void pulseCashDrawer(settings as AppSettings)
      } else if (mode === 'ask') setMoveAsk({ kind: moveKind, amount, concept })
      else setMoveReceipt({ kind: moveKind, amount, concept, auto: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.')
    }
  }

  async function handleClose() {
    setError('')
    setClosing(true)
    try {
      const closed = await closeShift(
        parseMoney(countedCash),
        note,
        closeMode,
        closeMode === 'leave_float' ? parseMoney(leftForNext) : 0,
      )
      playPosSound('cashClose')
      setCountedCash('')
      setNote('')
      setLeftForNext('')
      setCloseMode('withdraw_all')
      setOpeningDraft(null)
      const closeModePrint = printMode(settings, 'shiftClose')
      if (closeModePrint === 'ask') setTicketAsk(closed)
      else if (closeModePrint === 'auto') {
        setTicketAuto(true)
        setTicket(closed)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cerrar la caja.')
    } finally {
      setClosing(false)
      setCloseStep(0)
    }
  }

  async function saveWidth(width: TicketWidth) {
    await saveTicketWidth(width)
  }

  const rows: [string, number][] = [
    ['Fondo inicial', shift?.openingAmount ?? 0],
    ['Ventas en efectivo', summary?.cashSales ?? 0],
    ['Ventas por transferencia', summary?.transferSales ?? 0],
    ['Ventas por tarjeta', summary?.cardSales ?? 0],
    ['Abonos de clientes', summary?.customerPayments ?? 0],
    ['Deudas generadas', summary?.creditSales ?? 0],
    ...(settings?.modules.loyalty !== false || summary?.pointsDiscount ? [['Puntos utilizados', summary?.pointsDiscount ?? 0] as [string, number]] : []),
    ['Entradas manuales de dinero', summary?.cashInTotal ?? 0],
    ['Salidas / Gastos', summary?.expensesTotal ?? 0],
    ['Devoluciones en efectivo', summary?.returnsTotal ?? 0],
  ]
  const ownHistory = (history ?? []).filter((item) => {
    if (session.admin) return true
    if (item.userId && session.user?.id) return item.userId === session.user.id
    const name = (session.user?.name ?? '').trim().toLowerCase()
    return [item.cashier, item.openedBy, item.closedBy].some((value) => (value || '').trim().toLowerCase() === name)
  })
  const movesPage = useShowMore(movements ?? [], 8)
  const historyPage = useShowMore(ownHistory, 8)

  async function exportExcel() {
    if (!settings) return
    await downloadExcel([{
      name: 'Turnos',
      title: 'Historial de turnos',
      columns: [
        { label: 'Turno', kind: 'number' }, { label: 'Estado' }, { label: 'Apertura', kind: 'date' }, { label: 'Cierre', kind: 'date' }, { label: 'Abrió' }, { label: 'Cerró' },
        { label: 'Fondo inicial', kind: 'money' }, { label: 'Efectivo', kind: 'money' }, { label: 'Tarjeta', kind: 'money' }, { label: 'Transferencia', kind: 'money' }, { label: 'Crédito', kind: 'money' },
        { label: 'Esperado', kind: 'money' }, { label: 'Contado', kind: 'money' }, { label: 'Diferencia', kind: 'money' },
      ],
      rows: ownHistory.map((row) => (row.status === 'open' && row.id === shift?.id && summary ? { ...row, ...summary } : row)).map((item) => [item.id ?? 0, item.status === 'open' ? 'Abierto' : 'Cerrado', item.openedAt, item.closedAt ?? null, item.openedBy || item.cashier, item.closedBy ?? '', item.openingAmount, item.cashSales ?? null, item.cardSales ?? null, item.transferSales ?? null, item.creditSales ?? null, item.expectedCash ?? null, item.countedCash ?? null, item.difference ?? null]),
    }], settings, 'turnos-de-caja.xlsx')
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Ventas</p>
          <h2 className="mt-1 text-3xl font-semibold">Caja y turnos</h2>
          <p className="mt-1 text-sm text-slate-400">Cada usuario abre y cierra su propia caja. Sin tu turno abierto, el POS no puede cobrar.</p>
        </div>
        <CashDrawerButton className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium hover:bg-white/15" />
      </div>

      <HandoverAlerts />

      {session.admin ? <CashRegistersOverview settings={settings} /> : null}

      {!shift && !session.can('cashCreate') ? (
        <section className="glass w-full rounded-3xl p-5 text-sm text-slate-400">Tu caja está cerrada. Tu usuario no tiene permiso para abrir turnos.</section>
      ) : !shift ? (
        <section className="glass w-full rounded-3xl p-5">
          <h3 className="text-lg font-semibold">Abrir caja</h3>
          <p className="mt-1 text-sm text-slate-400">Abre el turno: {cashier}</p>
          <div className="mt-4 grid gap-3 lg:max-w-2xl">
            <div className="rounded-2xl bg-cyan-400/10 p-4 text-sm">
              {lastClosed ? (
                <>
                  <p className="font-medium">Cierre anterior: {formatMoney(expectedFloat, locale, currency)}</p>
                  <p className="mt-1 text-slate-400">{lastClosed.closedBy || lastClosed.cashier} dejó este monto en caja{lastClosed.closedAt ? ` el ${formatDateTime(lastClosed.closedAt, locale)}` : ''}. Cámbialo si retiraste o agregaste efectivo.</p>
                </>
              ) : (
                <p className="text-slate-400">Aún no hay un cierre anterior. Escribe el efectivo con el que empiezas.</p>
              )}
            </div>
            <label className="text-sm text-slate-400">
              Monto inicial
              <input value={openingAmount} onChange={(event) => setOpeningDraft(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
            </label>
            {lastClosed && adjustment !== 0 ? (
              <div className="grid gap-2">
                <p className="text-sm text-orange-300">
                  {formatMoney(Math.abs(adjustment), locale, currency)} {adjustment < 0 ? 'menos' : 'más'} que el cierre anterior.{' '}
                  <button type="button" onClick={() => setOpeningDraft(null)} className="underline">Usar el monto del cierre</button>
                </p>
                {adjustment < 0 ? <input value={handoverReason} onChange={(event) => setHandoverReason(event.target.value)} className="field" placeholder="Motivo del ajuste (opcional), por ejemplo retiro de efectivo" /> : null}
              </div>
            ) : null}
            <button type="button" disabled={lastClosed === undefined} onClick={startOpen} className="neon-ember rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white disabled:opacity-50">
              Abrir turno
            </button>
          </div>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="glass rounded-3xl p-5">
            <h3 className="text-lg font-semibold">Tu turno abierto</h3>
            <p className="mt-1 text-sm text-slate-400">
              Abrió: {shift.openedBy || shift.cashier} · {formatDateTime(shift.openedAt, locale)}
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-slate-400">{label}</dt>
                  <dd>{formatMoney(value, locale, currency)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3">
                <dt className="text-slate-400">Total de tickets emitidos</dt>
                <dd>{summary?.salesCount ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-3 text-cyan-200">
                <dt>Efectivo total esperado</dt>
                <dd>{formatMoney(summary?.expectedCash ?? 0, locale, currency)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-slate-500">
              El efectivo esperado suma el fondo, las ventas en efectivo, los abonos en efectivo y las entradas, y resta gastos y devoluciones en efectivo.
            </p>
          </section>

          {session.can('expenses') || session.can('cashDelete') ? (
          <section className="glass rounded-3xl p-5">
            <h3 className="text-lg font-semibold">Entradas y salidas de efectivo</h3>
            {session.can('expenses') ? <>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setMoveKind('in')} className={`rounded-full px-3 py-2 text-sm ${moveKind === 'in' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>Entrada</button>
              <button type="button" onClick={() => setMoveKind('out')} className={`rounded-full px-3 py-2 text-sm ${moveKind === 'out' ? 'bg-orange-500 text-white' : 'bg-white/10'}`}>Salida / gasto</button>
            </div>
            <div className="mt-4 grid gap-3">
              <input value={moveConcept} onChange={(event) => setMoveConcept(event.target.value)} className="field" placeholder={moveKind === 'in' ? 'Concepto de la entrada' : 'Concepto, por ejemplo pago a proveedor'} />
              <input value={moveAmount} onChange={(event) => setMoveAmount(event.target.value)} className="field" inputMode="decimal" placeholder="Monto" />
              <button type="button" onClick={() => void handleMovement()} className="rounded-2xl bg-white/10 py-3 text-sm font-medium">
                {moveKind === 'in' ? 'Registrar entrada' : 'Registrar salida'}
              </button>
            </div>
            </> : null}
            <>
            <ul className="mt-4 space-y-2">
              {(movements ?? []).length === 0 ? <li className="text-sm text-slate-400">No hay movimientos en este turno.</li> : null}
              {movesPage.page.map((item) => (
                <li key={item.id} className="flex justify-between rounded-2xl bg-white/5 px-3 py-2 text-sm">
                  <span>{item.kind === 'in' ? 'Entrada' : 'Salida'} · {item.concept}</span>
                  <span className="flex shrink-0 items-center gap-2">{formatMoney(item.amount, locale, currency)}{session.can('cashDelete') && !item.purchaseId && !item.supplierPaymentId && !item.payrollId ? <button type="button" onClick={() => setRemoving(item)} aria-label={`Eliminar ${item.concept}`} className="rounded-lg bg-white/10 px-2 py-1 text-xs status-text-out">Eliminar</button> : null}</span>
                </li>
              ))}
            </ul>
            {movesPage.more}
            </>
          </section>
          ) : null}

          {session.can('cashEdit') ? <section className="glass rounded-3xl p-5 lg:col-span-2">
            <h3 className="text-lg font-semibold">Cierre y arqueo</h3>
            <p className="mt-1 text-sm text-slate-400">Cuenta el efectivo del cajón, elige qué hacer con el dinero y compáralo con lo esperado.</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setCloseMode('withdraw_all')}
                className={`rounded-2xl px-4 py-3 text-left text-sm ${closeMode === 'withdraw_all' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}
              >
                Retirar todo el efectivo (dejar caja en 0)
              </button>
              <button
                type="button"
                onClick={() => setCloseMode('leave_float')}
                className={`rounded-2xl px-4 py-3 text-left text-sm ${closeMode === 'leave_float' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}
              >
                Dejar fondo base para el siguiente turno
              </button>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <input value={countedCash} onChange={(event) => setCountedCash(event.target.value)} className="field" inputMode="decimal" placeholder="Efectivo contado" />
              <input value={note} onChange={(event) => setNote(event.target.value)} className="field" placeholder="Nota del cierre (opcional)" />
              {closeMode === 'leave_float' ? (
                <input value={leftForNext} onChange={(event) => setLeftForNext(event.target.value)} className="field" inputMode="decimal" placeholder="Cuánto queda para el próximo turno" />
              ) : null}
            </div>
            <button type="button" onClick={startClose} className="neon-cyan mt-4 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">
              Cerrar caja
            </button>
          </section> : null}
        </div>
      )}

      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}

      <section className="glass rounded-3xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Historial de turnos</h3>
          {session.can('cashExport') ? <ExcelButton onExport={exportExcel} disabled={!settings || ownHistory.length === 0} /> : null}
        </div>
        {ownHistory.length === 0 ? (
          <p className="text-sm text-slate-400">Todavía no hay turnos registrados.</p>
        ) : (
          <>
          <ul className="space-y-2">
            {historyPage.page.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/5 px-3 py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {item.status === 'open' ? 'Abierto' : 'Cerrado'} · Abrió: {item.openedBy || item.cashier}
                    {item.status === 'closed' ? ` · Cerró: ${item.closedBy || item.cashier}` : ''}
                  </p>
                  {session.admin && (item.handoverShortage ?? 0) > 0 ? (
                    <p className="text-xs font-medium text-red-300">Faltante de relevo (-{formatMoney(item.handoverShortage ?? 0, locale, currency)}) · {item.handoverReason}</p>
                  ) : null}
                  <p className="text-xs text-slate-400">
                    {formatDateTime(item.openedAt, locale)}
                    {item.closeMode === 'leave_float' ? ` · dejó ${formatMoney(item.leftForNext ?? 0, locale, currency)}` : ''}
                    {item.closeMode === 'withdraw_all' ? ' · retiró todo el efectivo' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span>{formatMoney(item.openingAmount, locale, currency)}</span>
                  {item.status === 'closed' ? (
                    <button type="button" onClick={() => setTicket(item)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">
                      Ticket
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          {historyPage.more}
          </>
        )}
      </section>

      {openStep > 0 && !shift ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3">
          <div role="dialog" aria-label="Confirmar apertura de caja" className="panel-solid w-full max-w-md rounded-3xl p-5">
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-300">Confirmación {openStep} de 2</p>
            {openStep === 1 ? (
              <>
                <h3 className="mt-1 text-lg font-semibold">¿Este monto está físicamente disponible en caja?</h3>
                <p className="mt-3 text-3xl font-semibold text-cyan-200">{formatMoney(openingValue, locale, currency)}</p>
                <dl className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-400">Cierre anterior</dt><dd>{formatMoney(expectedFloat, locale, currency)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Abre</dt><dd>{cashier}</dd></div>
                </dl>
                <div className="mt-5 flex gap-2">
                  <button type="button" onClick={() => setOpenStep(0)} className="flex-1 rounded-2xl bg-white/10 py-3 text-sm">Corregir monto</button>
                  <button type="button" onClick={() => setOpenStep(2)} className="flex-1 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Sí, está disponible</button>
                </div>
              </>
            ) : (
              <>
                <h3 className="mt-1 text-lg font-semibold">Confirma la apertura del turno</h3>
                <p className="mt-2 text-sm text-slate-400">Verifica que contaste {formatMoney(openingValue, locale, currency)} en el cajón. El turno se abrirá con ese monto inicial.</p>
                <div className="mt-5 flex gap-2">
                  <button type="button" onClick={() => setOpenStep(1)} className="flex-1 rounded-2xl bg-white/10 py-3 text-sm">Volver</button>
                  <button type="button" disabled={opening} onClick={() => void handleOpen()} className="flex-1 rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white disabled:opacity-60">Sí, abrir turno</button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {closeStep > 0 && shift ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3">
          <div role="dialog" aria-label="Confirmar cierre de caja" className="panel-solid w-full max-w-md rounded-3xl p-5">
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-300">Confirmación {closeStep} de 2</p>
            {closeStep === 1 ? (
              <>
                <h3 className="mt-1 text-lg font-semibold">Revisa el cierre de caja</h3>
                <dl className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-400">Efectivo esperado</dt><dd>{formatMoney(summary?.expectedCash ?? 0, locale, currency)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Efectivo contado</dt><dd>{formatMoney(parseMoney(countedCash), locale, currency)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Diferencia</dt><dd>{formatMoney(roundMoney(parseMoney(countedCash) - (summary?.expectedCash ?? 0)), locale, currency)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Queda para el siguiente turno</dt><dd>{formatMoney(closeMode === 'leave_float' ? parseMoney(leftForNext) : 0, locale, currency)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Cierra</dt><dd>{cashier}</dd></div>
                </dl>
                <div className="mt-5 flex gap-2">
                  <button type="button" onClick={() => setCloseStep(0)} className="flex-1 rounded-2xl bg-white/10 py-3 text-sm">Cancelar</button>
                  <button type="button" onClick={() => setCloseStep(2)} className="flex-1 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Continuar</button>
                </div>
              </>
            ) : (
              <>
                <h3 className="mt-1 text-lg font-semibold">¿Seguro que quieres cerrar la caja?</h3>
                <p className="mt-2 text-sm text-slate-400">Se cierra solo tu caja. Los turnos de tus compañeros siguen abiertos.</p>
                <div className="mt-5 flex gap-2">
                  <button type="button" onClick={() => setCloseStep(1)} className="flex-1 rounded-2xl bg-white/10 py-3 text-sm">Volver</button>
                  <button type="button" disabled={closing} onClick={() => void handleClose()} className="flex-1 rounded-2xl bg-red-600 py-3 text-sm font-semibold text-white disabled:opacity-60">Sí, cerrar caja</button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {removing ? <ConfirmDelete title="Eliminar movimiento" message={`Se eliminará "${removing.concept}" por ${formatMoney(removing.amount, locale, currency)}.`} onClose={() => setRemoving(null)} onConfirm={() => deleteCashMovement(removing.id!)} /> : null}

      {ticketAsk && settings ? (
        <ReceiptAskDialog
          settings={settings as AppSettings}
          title="Cierre de turno"
          renderTicket={(width) => <ShiftAskTicket shift={ticketAsk} settings={settings as AppSettings} width={width} />}
          ticketText={shiftTicketText(ticketAsk, settings as AppSettings)}
          document={shiftCloseDocument(ticketAsk, settings as AppSettings)}
          email={session.user?.email}
          drawer
          onClose={() => setTicketAsk(null)}
          onWidthChange={(width) => void saveWidth(width)}
        />
      ) : null}
      {ticket && settings ? (
        <CashTicketModal shift={ticket} autoPrint={ticketAuto} settings={settings as AppSettings} onClose={() => { setTicket(null); setTicketAuto(false) }} onWidthChange={(width) => void saveWidth(width)} />
      ) : null}
      {moveAsk && settings ? (
        <ReceiptAskDialog
          settings={settings as AppSettings}
          title={moveAsk.kind === 'in' ? 'Entrada de caja' : 'Salida de caja'}
          renderTicket={(width) => <LinesAskTicket title={moveAsk.kind === 'in' ? 'Entrada de caja' : 'Salida de caja'} lines={cashMoveLines(moveAsk.kind, moveAsk.amount, moveAsk.concept, settings as AppSettings)} settings={settings as AppSettings} width={width} />}
          ticketText={linesTicketText(moveAsk.kind === 'in' ? 'Entrada de caja' : 'Salida de caja', cashMoveLines(moveAsk.kind, moveAsk.amount, moveAsk.concept, settings as AppSettings), settings as AppSettings)}
          document={cashMoveDocument(moveAsk.kind, moveAsk.amount, moveAsk.concept, settings as AppSettings)}
          email={session.user?.email}
          drawer
          onClose={() => setMoveAsk(null)}
          onWidthChange={(width) => void saveWidth(width)}
        />
      ) : null}
      {moveReceipt && settings ? <OperationReceipt title={moveReceipt.kind === 'in' ? 'Entrada de caja' : 'Salida de caja'} lines={cashMoveLines(moveReceipt.kind, moveReceipt.amount, moveReceipt.concept, settings as AppSettings)} settings={settings as AppSettings} autoPrint={moveReceipt.auto} drawer={Boolean(settings.cashDrawerAuto)} onClose={() => setMoveReceipt(null)} onWidthChange={(width) => void saveWidth(width)} /> : null}
    </div>
  )
}
