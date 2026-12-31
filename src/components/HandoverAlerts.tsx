import { useLiveQuery } from 'dexie-react-hooks'
import { TriangleAlert } from 'lucide-react'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { reviewHandoverShortage } from '../db/operations'
import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'

export function HandoverAlerts() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const alerts = useLiveQuery(async () => {
    const shifts = await db.shifts.toArray()
    return shifts
      .filter((shift) => (shift.handoverShortage ?? 0) > 0 && !shift.handoverReviewedAt)
      .sort((a, b) => b.openedAt - a.openedAt)
  }, [], [])
  if (!session.admin || !alerts?.length) return null
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'

  return (
    <div className="space-y-2">
      {alerts.map((shift) => (
        <div key={shift.id} role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/50 bg-red-600/15 px-4 py-3 text-red-300">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">Faltante de relevo (-{formatMoney(shift.handoverShortage ?? 0, locale, currency)})</p>
              <p className="text-sm">
                {shift.openedBy || shift.cashier} abrió con {formatMoney(shift.openingAmount, locale, currency)} de {formatMoney(shift.handoverExpected ?? 0, locale, currency)} esperados · {formatDateTime(shift.openedAt, locale)}
              </p>
              <p className="text-sm">Motivo: {shift.handoverReason}</p>
            </div>
          </div>
          <button type="button" onClick={() => shift.id && void reviewHandoverShortage(shift.id)} className="rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white">
            Marcar como revisado
          </button>
        </div>
      ))}
    </div>
  )
}
