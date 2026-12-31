import { Bell, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { STATUS_META, useStockAlerts, type StockStatus } from '../hooks/useStockAlerts'
import { useNotifications } from '../hooks/useNotifications'
import { productStatus, reviewHandoverShortage } from '../db/operations'
import { baseUnit } from '../types'
import { LeaveActions } from './LeaveRequests'

export function StatusBadge({ status }: { status: StockStatus }) {
  const meta = STATUS_META[status]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-xl px-2 py-1 text-xs leading-tight ${meta.className}`}>
      <span className="status-dot h-1.5 w-1.5 shrink-0 rounded-full" />
      {meta.label}
    </span>
  )
}

function summary(low: number, out: number) {
  const parts: string[] = []
  if (out) parts.push(`${out} ${out === 1 ? 'agotado' : 'agotados'}`)
  if (low) parts.push(`${low} con stock bajo`)
  return parts.join(' · ')
}

export function StockBell({ showStock }: { showStock: boolean }) {
  const session = useSession()
  const stock = useStockAlerts()
  const alerts = showStock ? stock.alerts : []
  const notices = useNotifications()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const count = alerts.length + notices.length
  const signature = [...notices.map((item) => item.id), ...alerts.map((product) => `${product.id}:${productStatus(product)}`)].join(',')

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div ref={ref} className="sm:relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={count ? `Notificaciones: ${count} pendientes` : 'Notificaciones'}
        aria-expanded={open}
        className={`relative grid h-9 w-9 place-items-center rounded-full ${count ? 'status-out' : 'bg-white/10 text-slate-300'}`}
      >
        <span key={signature} className={`grid place-items-center ${count && !open ? 'bell-shake' : ''}`}>
          <Bell className="h-4 w-4" />
        </span>
        {count ? (
          <span aria-hidden className="absolute -right-0.5 -top-0.5 flex h-3 w-3">
            <span className="bell-pulse absolute inline-flex h-full w-full rounded-full bg-[#ef4444]" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-[#ef4444] ring-2 ring-[#10151c]" />
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="notify-in panel-solid absolute inset-x-3 top-full z-50 mt-1 max-h-[75dvh] overflow-auto rounded-2xl p-3 sm:inset-x-auto sm:right-0 sm:w-96">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Notificaciones</p>
            {count ? <span className="rounded-full bg-[#dc2626] px-2 py-0.5 text-[11px] font-bold text-white">{count}</span> : null}
          </div>
          {count === 0 ? <p className="py-6 text-center text-sm text-slate-400">No tienes notificaciones pendientes.</p> : null}
          {notices.length ? (
            <ul className="mt-3 space-y-1.5">
              {notices.map((notice) => (
                <li key={notice.id} className={`rounded-xl px-2.5 py-2 text-xs ${notice.kind === 'handover' ? 'status-out' : 'bg-white/5'}`}>
                  <Link to={notice.to} onClick={() => setOpen(false)} className="block">
                    <span className="block font-semibold">{notice.title}</span>
                    <span className="mt-0.5 block opacity-80">{notice.detail}</span>
                  </Link>
                  {notice.leave ? <LeaveActions request={notice.leave} /> : null}
                  {notice.email ? <a href={notice.email} className="mt-1.5 inline-block rounded-lg bg-cyan-400 px-2 py-1 font-semibold text-slate-950">Enviar resumen por correo</a> : null}
                  {notice.shiftId ? (
                    <button type="button" onClick={() => void reviewHandoverShortage(notice.shiftId!)} className="mt-1.5 rounded-lg bg-red-600 px-2 py-1 font-semibold text-white">Marcar como revisado</button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {alerts.length ? (
            <>
              <p className="mt-3 text-sm font-semibold">Alertas de inventario</p>
              <p className="text-xs text-slate-400">{summary(stock.low, stock.out)}</p>
              <ul className="mt-2 max-h-60 space-y-1.5 overflow-auto">
                {alerts.map((product) => (
                  <li key={product.id} className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-2 text-xs">
                    <span className="min-w-0 truncate">{product.name}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 ${STATUS_META[productStatus(product)].className}`}>
                      {product.stock <= 0 ? 'Agotado' : `${product.stock} ${baseUnit(product.unit)}`}
                    </span>
                  </li>
                ))}
              </ul>
              {session.can('inventory') ? (
                <Link to="/inventario?estado=alertas" onClick={() => setOpen(false)} className="mt-3 block rounded-xl bg-cyan-400 py-2 text-center text-xs font-semibold text-slate-950">
                  Ver en inventario
                </Link>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function StockAlertBar() {
  const session = useSession()
  const { alerts, low, out } = useStockAlerts()
  const [dismissed, setDismissed] = useState('')
  const signature = alerts.map((product) => `${product.id}:${productStatus(product)}`).join(',')
  if (alerts.length === 0 || dismissed === signature) return null
  const names = alerts.slice(0, 3).map((product) => product.name).join(', ')
  return (
    <div className="panel-solid !border-0 !shadow-none">
    <div role="status" className={`flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs sm:px-5 ${out ? 'status-out' : 'status-low'}`}>
      <Bell className="h-3.5 w-3.5 shrink-0" />
      <p className="min-w-0 flex-1 truncate">
        <strong>Alerta de stock:</strong> {summary(low, out)} — {names}{alerts.length > 3 ? ` y ${alerts.length - 3} más` : ''}
      </p>
      {session.can('inventory') ? <Link to="/inventario?estado=alertas" className="shrink-0 font-semibold underline">Revisar</Link> : null}
      <button type="button" onClick={() => setDismissed(signature)} aria-label="Ocultar alerta de stock" className="shrink-0 rounded-full p-0.5">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
    </div>
  )
}
