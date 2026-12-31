import { useState } from 'react'
import { useSession } from '../context/SessionContext'
import { canReviewLeave, cancelLeave, reviewLeave } from '../db/payroll'
import { formatDateTime } from '../lib/dates'
import { rangeLabel } from '../lib/payroll'
import { LEAVE_KIND_LABELS, LEAVE_STATUS_LABELS, type LeaveRequest, type LeaveStatus } from '../types'
import { useShowMore } from './ShowMore'

const TONE: Record<LeaveStatus, string> = { pending: 'status-low', approved: 'status-ok', rejected: 'status-out', cancelled: 'bg-white/10 text-slate-400' }

export function LeaveActions({ request }: { request: LeaveRequest }) {
  const [error, setError] = useState('')
  const act = (status: 'approved' | 'rejected') => void reviewLeave(request.id!, status).catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo revisar.'))
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" onClick={() => act('approved')} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950">Aprobar</button>
      <button type="button" onClick={() => act('rejected')} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white">Rechazar</button>
      {error ? <p role="alert" className="basis-full text-xs text-orange-300">{error}</p> : null}
    </div>
  )
}

export function LeaveList({ requests, locale, review = false }: { requests: LeaveRequest[]; locale: string; review?: boolean }) {
  const session = useSession()
  const [error, setError] = useState('')
  const sorted = [...requests].sort((a, b) => (review ? Number(b.status === 'pending') - Number(a.status === 'pending') : 0) || b.createdAt - a.createdAt)
  const page = useShowMore(sorted, review ? 10 : 5)
  const reviewer = review && canReviewLeave(session.user)
  if (!sorted.length) return <p className="py-8 text-center text-sm text-slate-400">{review ? 'No hay solicitudes de descanso o permiso.' : 'Todavía no has enviado solicitudes.'}</p>
  return (
    <div>
      {error ? <p role="alert" className="mb-2 text-sm text-orange-300">{error}</p> : null}
      <ul className="space-y-2" aria-label="Solicitudes de descanso">
        {page.page.map((item) => (
          <li key={item.id} className="rounded-2xl bg-white/5 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{review ? `${item.userName} · ` : ''}{LEAVE_KIND_LABELS[item.kind]}</p>
              <span className={`rounded-full px-2 py-0.5 text-xs ${TONE[item.status]}`}>{LEAVE_STATUS_LABELS[item.status]}</span>
            </div>
            <p className="mt-1 text-xs text-slate-300">{rangeLabel(item.from, item.to, locale)} · {item.days} {item.days === 1 ? 'día' : 'días'}</p>
            <p className="mt-1 break-words text-xs text-slate-400">{item.reason}</p>
            <p className="mt-1 text-[11px] text-slate-500">Enviada {formatDateTime(item.createdAt, locale)}{item.reviewedBy ? ` · Revisó ${item.reviewedBy}` : ''}</p>
            {reviewer && item.status === 'pending' && (session.admin || item.userId !== session.user?.id) ? <LeaveActions request={item} /> : null}
            {!review && item.status === 'pending' ? <button type="button" onClick={() => void cancelLeave(item.id!).catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo cancelar.'))} className="mt-2 rounded-lg bg-white/10 px-3 py-1.5 text-xs">Cancelar solicitud</button> : null}
          </li>
        ))}
      </ul>
      {page.more}
    </div>
  )
}
