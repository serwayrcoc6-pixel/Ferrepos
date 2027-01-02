import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useSession } from '../context/SessionContext'
import { db } from '../db/database'
import { shiftCashSummary } from '../db/operations'
import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import type { AppSettings, CashShift } from '../types'

function shiftOwner(shift: CashShift): string {
  return shift.openedBy || shift.cashier || 'Cajero'
}

function matchesCashier(shift: CashShift, filter: string): boolean {
  if (!filter || filter === 'all') return true
  if (shift.userId && String(shift.userId) === filter) return true
  return shiftOwner(shift) === filter
}

export function CashRegistersOverview({ settings }: { settings: AppSettings | undefined }) {
  const session = useSession()
  const [cashier, setCashier] = useState(session.admin ? 'all' : String(session.user?.id ?? ''))
  const shifts = useLiveQuery(() => db.shifts.orderBy('openedAt').reverse().toArray(), [], [])
  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const admin = session.admin
  const ownId = session.user?.id

  const cashierOptions = useMemo(() => {
    const names = new Map<string, string>()
    for (const user of users ?? []) {
      if (user.id) names.set(String(user.id), user.name)
    }
    for (const shift of shifts ?? []) {
      if (shift.userId && !names.has(String(shift.userId))) names.set(String(shift.userId), shiftOwner(shift))
      if (!shift.userId) names.set(shiftOwner(shift), shiftOwner(shift))
    }
    return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'))
  }, [shifts, users])

  const visible = (shifts ?? []).filter((shift) => {
    if (!admin) {
      if (ownId && shift.userId) return shift.userId === ownId
      return matchesCashier(shift, session.user?.name ?? '')
    }
    return matchesCashier(shift, cashier)
  })
  const openShifts = visible.filter((shift) => shift.status === 'open')
  const summaries = useLiveQuery(async () => {
    const rows = await Promise.all(openShifts.map(async (shift) => {
      if (!shift.id) return { id: 0, expectedCash: shift.openingAmount }
      try {
        const summary = await shiftCashSummary(shift.id)
        return { id: shift.id, expectedCash: summary.expectedCash }
      } catch {
        return { id: shift.id, expectedCash: shift.openingAmount }
      }
    }))
    return Object.fromEntries(rows.map((row) => [row.id, row.expectedCash]))
  }, [openShifts.map((shift) => shift.id).join(',')])

  const expectedTotal = openShifts.reduce((total, shift) => total + (shift.id ? (summaries?.[shift.id] ?? shift.openingAmount) : shift.openingAmount), 0)

  if (!session.can('cash') && !admin) return null

  return (
    <section className="glass space-y-3 rounded-3xl p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{admin ? 'Cajas del negocio' : 'Tu caja'}</h3>
          <p className="mt-1 text-sm text-slate-400">
            {admin ? 'Cada usuario abre y cierra su propio turno. Elige un cajero o revisa el efectivo total.' : 'Aquí ves el estado de tu turno individual.'}
          </p>
        </div>
        {admin ? (
          <label className="text-xs text-slate-400">
            Cajero
            <select value={cashier} onChange={(event) => setCashier(event.target.value)} className="field mt-1 min-w-48">
              <option value="all">Todos los cajeros</option>
              {cashierOptions.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <p className="text-sm text-cyan-200">
        Efectivo esperado {cashier === 'all' && admin ? 'de todas las cajas abiertas' : 'de la caja seleccionada'}: {formatMoney(expectedTotal, locale, currency)}
      </p>
      {visible.length === 0 ? (
        <p className="text-sm text-slate-400">No hay turnos para este filtro.</p>
      ) : (
        <ul className="space-y-2">
          {visible.slice(0, 12).map((shift) => (
            <li key={shift.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/5 px-3 py-3 text-sm">
              <div>
                <p className="font-medium">
                  {shift.status === 'open' ? 'Abierta' : 'Cerrada'} · {shiftOwner(shift)}
                </p>
                <p className="text-xs text-slate-400">
                  {formatDateTime(shift.openedAt, locale)}
                  {shift.closedAt ? ` · cerró ${formatDateTime(shift.closedAt, locale)}` : ''}
                </p>
              </div>
              <span>
                {formatMoney(shift.status === 'open' && shift.id ? (summaries?.[shift.id] ?? shift.openingAmount) : (shift.expectedCash ?? shift.countedCash ?? shift.openingAmount), locale, currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
