import { saleFolio } from '../lib/folio'
import { PendingBadge } from './PendingBadge'
import { useLiveQuery } from 'dexie-react-hooks'
import { useShowMore } from './ShowMore'
import { X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { saveTicketWidth } from '../db/operations'
import { fromDateInput, formatDateTime, toDateInput } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { saleEmployee, salePayLabel, salePayStatus } from '../lib/sales'
import { ReturnDialog } from './ReturnDialog'
import { TicketModal } from './TicketModal'
import type { AppSettings, Sale, SalePayStatus, TicketWidth } from '../types'

export function PreviousSalesModal({ onClose }: { onClose: () => void }) {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], [])
  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const [from, setFrom] = useState(() => toDateInput(Date.now()))
  const [to, setTo] = useState(() => toDateInput(Date.now()))
  const [status, setStatus] = useState<'all' | SalePayStatus>('all')
  const [employee, setEmployee] = useState('')
  const [ticket, setTicket] = useState<Sale | null>(null)
  const [returnSale, setReturnSale] = useState<Sale | null>(null)
  const [notice, setNotice] = useState('')

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'

  const visible = useMemo(() => {
    const start = fromDateInput(from)
    const end = fromDateInput(to, true)
    return (sales ?? []).filter((sale) => {
      if (sale.createdAt < start || sale.createdAt > end) return false
      if (status !== 'all' && salePayStatus(sale) !== status) return false
      if (employee && saleEmployee(sale) !== employee) return false
      return true
    })
  }, [sales, from, to, status, employee])

  const employees = useMemo(() => {
    const names = new Set<string>()
    for (const user of users ?? []) names.add(user.name)
    for (const sale of sales ?? []) names.add(saleEmployee(sale))
    return [...names].sort((a, b) => a.localeCompare(b, 'es'))
  }, [users, sales])

  async function saveWidth(width: TicketWidth) {
    await saveTicketWidth(width)
  }
  const salesPage = useShowMore(visible, 10)

  return (
    <div className="fixed inset-0 z-50 bg-black/70 p-3 sm:p-6">
      <div className="glass mx-auto flex h-full max-w-5xl flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Ventas anteriores</p>
            <p className="text-xs text-slate-400">Filtra por fecha, estado y empleado. Puedes reimprimir o devolver.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10" aria-label="Cerrar ventas anteriores">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-2 border-b border-white/10 p-4 sm:grid-cols-4">
          <label className="text-xs text-slate-400">
            Desde
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="field mt-1" />
          </label>
          <label className="text-xs text-slate-400">
            Hasta
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="field mt-1" />
          </label>
          <label className="text-xs text-slate-400">
            Estado
            <select value={status} onChange={(event) => setStatus(event.target.value as 'all' | SalePayStatus)} className="field mt-1">
              <option value="all">Todos</option>
              <option value="paid">Pagado</option>
              <option value="debt">Deuda / Crédito</option>
            </select>
          </label>
          <label className="text-xs text-slate-400">
            Empleado
            <select value={employee} onChange={(event) => setEmployee(event.target.value)} className="field mt-1">
              <option value="">Todos</option>
              {employees.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          {notice ? <p role="status" className="mb-3 text-sm text-cyan-200">{notice}</p> : null}
          {visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 px-4 py-12 text-center">
              <p className="font-medium">No hay ventas con esos filtros</p>
              <p className="mt-2 text-sm text-slate-400">Cambia las fechas o el estado para ver tickets anteriores.</p>
            </div>
          ) : (
            <>
            <ul className="space-y-2">
              {salesPage.page.map((sale) => (
                <li key={sale.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/5 px-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {saleFolio(sale.id)} · {formatMoney(sale.total, locale, currency)}
                    </p>
                    <p className="text-xs text-slate-400">
                      {formatDateTime(sale.createdAt, locale)} · {salePayLabel(sale)} · {saleEmployee(sale)}
                      {sale.customerName ? ` · ${sale.customerName}` : ''}
                    </p>
                    {sale.cod?.status === 'pending' ? <div className="mt-1"><PendingBadge kind="cod" /></div> : null}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setTicket(sale)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ticket</button>
                    {settings?.modules.returns && session.can('salesReturns') && sale.cod?.status !== 'pending' ? (
                      <button type="button" onClick={() => setReturnSale(sale)} className="rounded-xl bg-orange-500/20 px-3 py-2 text-xs text-orange-100">Devolver</button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            {salesPage.more}
            </>
          )}
        </div>
      </div>

      {ticket && settings ? (
        <TicketModal
          sale={ticket}
          settings={settings as AppSettings}
          onClose={() => setTicket(null)}
          onWidthChange={(width) => void saveWidth(width)}
        />
      ) : null}

      {returnSale ? (
        <ReturnDialog
          sale={returnSale}
          onClose={() => setReturnSale(null)}
          onDone={(message) => {
            setNotice(message)
            setReturnSale(null)
          }}
        />
      ) : null}
    </div>
  )
}
