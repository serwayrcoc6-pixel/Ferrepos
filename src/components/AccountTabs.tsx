import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, ChevronLeft, ChevronRight, Receipt, UserRound } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { confirmPayrollReceived, markLeaveSeen, requestLeave } from '../db/payroll'
import { formatDateTime, fromDateInput, toDateInput } from '../lib/dates'
import { formatMoney, roundMoney } from '../lib/money'
import { bonusLabel, daysBetween, payrollCode, payrollStatus, rangeLabel, scheduleLabel, shortDate, totalBonus, vacationBalance } from '../lib/payroll'
import { LEAVE_KIND_LABELS, PAY_FREQUENCY_LABELS, type AppSettings, type LeaveKind, type LeaveRequest, type PayrollPayment } from '../types'
import { LeaveList } from './LeaveRequests'
import { PayrollReceipt } from './PayrollReceipt'
import { ProfileHero, ProfilePanel } from './ProfilePanel'
import { useShowMore } from './ShowMore'

export type AccountTab = 'perfil' | 'nominas' | 'descanso'

const TABS: { id: AccountTab; label: string; icon: typeof UserRound }[] = [
  { id: 'perfil', label: 'Perfil', icon: UserRound },
  { id: 'nominas', label: 'Mis Nóminas y Pagos', icon: Receipt },
  { id: 'descanso', label: 'Solicitar Descanso / Permiso', icon: CalendarDays },
]

export function AccountTabs({ wide = false, tab, onTab }: { wide?: boolean; tab: AccountTab; onTab: (tab: AccountTab) => void }) {
  const settings = useLiveQuery(() => getSettings())
  if (!settings?.modules.payroll) {
    return (
      <div className="space-y-4">
        <ProfileHero />
        <ProfilePanel wide={wide} />
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <ProfileHero />
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white/5 p-1" role="tablist" aria-label="Secciones de mi cuenta">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => onTab(item.id)} className={`flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-center text-xs leading-tight ${wide ? 'sm:flex-row sm:gap-2 sm:text-sm' : ''} ${tab === item.id ? 'bg-cyan-400 font-semibold text-slate-950' : 'text-slate-300'}`}>
            <item.icon className="h-4 w-4 shrink-0" />{item.label}
          </button>
        ))}
      </div>
      {tab === 'perfil' ? <ProfilePanel wide={wide} /> : tab === 'nominas' ? <MyPayroll settings={settings} wide={wide} /> : <LeaveRequestPanel settings={settings} wide={wide} />}
    </div>
  )
}

function useMine() {
  const session = useSession()
  const id = session.user?.id ?? 0
  return useLiveQuery(async () => ({
    employee: await db.payrollEmployees.where('userId').equals(id).first(),
    payments: (await db.payrollPayments.where('userId').equals(id).toArray()).filter((item) => item.kind === 'employee').sort((a, b) => b.createdAt - a.createdAt),
    requests: await db.leaveRequests.where('userId').equals(id).toArray(),
  }), [id])
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-white/5 p-3">
      <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p> : null}
    </div>
  )
}

function MyPayroll({ settings, wide }: { settings: AppSettings; wide: boolean }) {
  const data = useMine()
  const [receipt, setReceipt] = useState<PayrollPayment | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const payments = data?.payments ?? []
  const page = useShowMore(payments, wide ? 10 : 5)
  if (!data) return <p className="text-sm text-slate-400">Cargando tus pagos…</p>
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const { employee, requests } = data
  const vacation = employee ? vacationBalance(employee, requests) : null
  const status = employee ? payrollStatus(employee, payments) : null
  const paid = roundMoney(payments.reduce((sum, item) => sum + item.total, 0))
  const bonuses = roundMoney(payments.reduce((sum, item) => sum + totalBonus(item), 0))
  return (
    <div className="space-y-4">
      {employee && status ? (
        <div className="rounded-2xl bg-cyan-400/10 p-3 text-sm ring-1 ring-cyan-400/25">
          <p className="font-semibold">Salario {PAY_FREQUENCY_LABELS[employee.frequency].toLowerCase()}: {money(employee.salary)}</p>
          <p className="mt-0.5 text-xs text-slate-300">{scheduleLabel(employee)} · {status.due.length ? 'Pago pendiente' : 'Próximo pago'}: {shortDate(status.payDate, settings.locale)}</p>
          <p className="mt-0.5 text-xs text-slate-300">Bonos: {bonusLabel(employee, money)}</p>
        </div>
      ) : <p className="rounded-2xl bg-white/5 p-3 text-sm text-slate-400">Todavía no tienes una nómina configurada. El administrador puede agregarte desde Nómina.</p>}
      <div className={`grid gap-2 ${wide ? 'sm:grid-cols-3' : 'grid-cols-2'}`}>
        <Stat label="Total pagado" value={money(paid)} hint={`${payments.length} ${payments.length === 1 ? 'pago' : 'pagos'}`} />
        <Stat label="Bonos recibidos" value={money(bonuses)} />
        <div className={wide ? '' : 'col-span-2'}>
          <Stat label="Vacaciones acumuladas" value={vacation ? `${vacation.available} días` : 'No aplica'} hint={vacation ? `${vacation.accrued} acumulados · ${vacation.used} usados · ${vacation.ruleLabel}` : undefined} />
        </div>
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold">Historial de pagos</h3>
        {error ? <p role="alert" className="mb-2 text-sm text-orange-300">{error}</p> : null}
        {notice ? <p role="status" className="mb-2 text-sm text-cyan-200">{notice}</p> : null}
        {payments.length === 0 ? <p className="py-6 text-center text-sm text-slate-400">Aún no tienes pagos registrados.</p> : (
          <ul className="space-y-2" aria-label="Mis pagos">
            {page.page.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/5 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{money(item.total)} <span className="text-xs font-normal text-slate-400">{payrollCode(item.id)}</span></p>
                  <p className="text-xs text-slate-400">{formatDateTime(item.createdAt, settings.locale)} · {rangeLabel(item.periodFrom, item.periodTo, settings.locale)}</p>
                  <p className="text-xs text-slate-400">Salario {money(item.base)}{totalBonus(item) ? ` · Bonos ${money(totalBonus(item))}` : ''}{item.deductions ? ` · Deducciones ${money(item.deductions)}` : ''}</p>
                  {item.receivedAt ? <p className="text-xs text-cyan-200">Recibí mi pago el {formatDateTime(item.receivedAt, settings.locale)}</p> : <p className="text-xs text-orange-300">Pendiente de confirmar</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!item.receivedAt && item.id ? (
                    <button type="button" onClick={() => { setError(''); setNotice(''); void confirmPayrollReceived(item.id!).then(() => setNotice('Pago marcado como recibido.'), (err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo confirmar el pago.')) }} className="rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950">Marcar como recibido / Confirmar pago</button>
                  ) : null}
                  <button type="button" onClick={() => setReceipt(item)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ver comprobante</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {page.more}
      </div>
      {receipt ? <PayrollReceipt payment={receipt} settings={settings} onClose={() => setReceipt(null)} /> : null}
    </div>
  )
}

function LeaveRequestPanel({ settings, wide }: { settings: AppSettings; wide: boolean }) {
  const data = useMine()
  const [today] = useState(() => toDateInput(Date.now()))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [kind, setKind] = useState<LeaveKind>('rest')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const requests = data?.requests ?? []
  const unseen = requests.some((item) => (item.status === 'approved' || item.status === 'rejected') && !item.seen)
  useEffect(() => { if (unseen) void markLeaveSeen() }, [unseen])
  const vacation = data?.employee ? vacationBalance(data.employee, requests) : null
  const end = to || from
  const days = from ? daysBetween(from, end) : 0

  function pick(day: string) {
    setError(''); setNotice('')
    if (!from || to) { setFrom(day); setTo('') }
    else if (day < from) setFrom(day)
    else setTo(day)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await requestLeave({ kind, from, to: end, reason })
      setFrom(''); setTo(''); setReason('')
      setNotice('Solicitud enviada. El administrador ya recibió la notificación.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.')
    } finally { setBusy(false) }
  }

  return (
    <div className={`grid gap-4 ${wide ? 'lg:grid-cols-2' : ''}`}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <LeaveCalendar today={today} from={from} to={end} requests={requests} locale={settings.locale} onPick={pick} />
        <div className="flex items-center justify-between gap-2 text-sm">
          <p aria-live="polite">{from ? <><strong>{rangeLabel(from, end, settings.locale)}</strong> · {days} {days === 1 ? 'día' : 'días'}</> : <span className="text-slate-400">Toca un día para empezar. Toca otro para elegir un rango.</span>}</p>
          {from ? <button type="button" onClick={() => { setFrom(''); setTo('') }} className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs">Limpiar</button> : null}
        </div>
        <label className="block text-xs text-slate-400">Tipo de solicitud
          <select value={kind} onChange={(event) => setKind(event.target.value as LeaveKind)} className="field mt-1">
            <option value="rest">{LEAVE_KIND_LABELS.rest}</option>
            <option value="leave">{LEAVE_KIND_LABELS.leave}</option>
            {vacation ? <option value="vacation">{LEAVE_KIND_LABELS.vacation} ({Math.max(0, Math.round((vacation.available - vacation.pending) * 10) / 10)} días disponibles)</option> : null}
          </select>
        </label>
        <label className="block text-xs text-slate-400">Nota o motivo
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={500} className="field mt-1 resize-y" placeholder="Ej. Cita médica o asunto familiar" />
        </label>
        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
        <button type="submit" disabled={busy || !from} className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-40">{busy ? 'Enviando…' : 'Enviar solicitud'}</button>
      </form>
      <div>
        <h3 className="mb-2 text-sm font-semibold">Mis solicitudes</h3>
        <LeaveList requests={requests} locale={settings.locale} />
      </div>
    </div>
  )
}

function LeaveCalendar({ today, from, to, requests, locale, onPick }: { today: string; from: string; to: string; requests: LeaveRequest[]; locale: string; onPick: (day: string) => void }) {
  const [month, setMonth] = useState(() => { const date = new Date(fromDateInput(today)); return new Date(date.getFullYear(), date.getMonth(), 1) })
  const year = month.getFullYear()
  const index = month.getMonth()
  const lead = (month.getDay() + 6) % 7
  const count = new Date(year, index + 1, 0).getDate()
  const title = month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
  const first = toDateInput(month.getTime())
  const move = (delta: number) => setMonth(new Date(year, index + delta, 1))
  return (
    <div className="rounded-2xl bg-white/5 p-3" role="group" aria-label="Calendario de descansos">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => move(-1)} disabled={first <= today} aria-label="Mes anterior" className="rounded-full bg-white/10 p-1.5 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
        <p className="text-sm font-semibold">{title.charAt(0).toUpperCase() + title.slice(1)}</p>
        <button type="button" onClick={() => move(1)} aria-label="Mes siguiente" className="rounded-full bg-white/10 p-1.5"><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-400">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((day) => <span key={day} className="py-1">{day}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const day = toDateInput(new Date(year, index, i + 1).getTime())
          const booked = requests.find((item) => (item.status === 'pending' || item.status === 'approved') && item.from <= day && item.to >= day)
          const selected = Boolean(from) && day >= from && day <= to
          const edge = day === from || day === to
          const past = day < today
          return (
            <button key={day} type="button" disabled={past || Boolean(booked)} onClick={() => onPick(day)} aria-pressed={selected} aria-label={`${shortDate(day, locale)}${booked ? `, ${booked.status === 'approved' ? 'aprobado' : 'pendiente'}` : ''}`}
              className={`h-10 rounded-lg text-sm tabular-nums transition ${selected ? (edge ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-cyan-400/30 text-cyan-100') : booked ? (booked.status === 'approved' ? 'status-ok' : 'status-low') : past ? 'text-slate-600' : 'hover:bg-white/10'} ${day === today && !selected ? 'ring-1 ring-cyan-400/60' : ''}`}>
              {i + 1}
            </button>
          )
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-400">
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-cyan-400" />Selección</span>
        <span className="flex items-center gap-1"><span className="status-low h-2.5 w-2.5 rounded" />Pendiente</span>
        <span className="flex items-center gap-1"><span className="status-ok h-2.5 w-2.5 rounded" />Aprobado</span>
      </div>
    </div>
  )
}
