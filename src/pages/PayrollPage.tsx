import { sendPayrollReceipt } from '../db/mail'
import { useLiveQuery } from 'dexie-react-hooks'
import { Banknote, CalendarDays, Copy, HandCoins, History, Mail, PiggyBank, Receipt, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExecutiveCard } from '../components/ExecutiveCard'
import { LeaveList } from '../components/LeaveRequests'
import { PayrollEmployees } from '../components/PayrollEmployees'
import { PayrollPartners } from '../components/PayrollPartners'
import { PayrollReceipt } from '../components/PayrollReceipt'
import { PdfActions } from '../components/PdfActions'
import { ConfirmDelete } from '../components/RecordDialogs'
import { useShowMore } from '../components/ShowMore'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { savePayrollSettings, voidEmployeePayment } from '../db/payroll'
import { formatDateTime, fromDateInput, periodRange } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { adminEmail, duePayroll, paymentOwner, payrollCode, payrollEmail, payrollTotals, rangeLabel, totalBonus } from '../lib/payroll'
import { payrollDocument } from '../lib/premiumPdf'
import type { PayrollPayment } from '../types'

type Tab = 'empleados' | 'socios' | 'historial' | 'solicitudes'

export function PayrollPage() {
  const session = useSession()
  const [params, setParams] = useSearchParams()
  const settings = useLiveQuery(() => getSettings())
  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const employees = useLiveQuery(() => db.payrollEmployees.toArray(), [], [])
  const payments = useLiveQuery(() => db.payrollPayments.orderBy('createdAt').reverse().toArray(), [], [])
  const requests = useLiveQuery(() => db.leaveRequests.toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const [today] = useState(() => Date.now())
  const since = (employees ?? []).reduce((min, item) => Math.min(min, fromDateInput(item.startDate)), today)
  const salesFrom = since - 63 * 86_400_000
  const sales = useLiveQuery(() => db.sales.where('createdAt').aboveOrEqual(salesFrom).toArray(), [salesFrom], [])
  const [receipt, setReceipt] = useState<PayrollPayment | null>(null)
  const [voiding, setVoiding] = useState<PayrollPayment | null>(null)
  const [filter, setFilter] = useState('')
  const [emailDraft, setEmailDraft] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const visible = useMemo(() => (payments ?? []).filter((item) => session.admin || item.kind === 'employee'), [payments, session.admin])
  const history = visible.filter((item) => !filter || paymentOwner(item) === filter)
  const page = useShowMore(history, 10, filter)
  const due = useMemo(() => duePayroll(employees ?? [], payments ?? [], sales ?? [], returns ?? []), [employees, payments, sales, returns])
  if (!settings) return <p className="text-sm text-slate-400">Cargando nómina…</p>

  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const month = payrollTotals(visible.filter((item) => item.createdAt >= periodRange('month').start))
  const pendingLeave = (requests ?? []).filter((item) => item.status === 'pending').length
  const tabs: { id: Tab; label: string; icon: typeof Users; count?: number }[] = [
    { id: 'empleados', label: 'Empleados', icon: Users },
    ...(session.admin && settings.modules.partners ? [{ id: 'socios' as Tab, label: 'Socios', icon: HandCoins }] : []),
    { id: 'historial', label: 'Historial', icon: History },
    { id: 'solicitudes', label: 'Descansos y permisos', icon: CalendarDays, count: pendingLeave },
  ]
  const wanted = params.get('tab') as Tab | null
  const tab = tabs.some((item) => item.id === wanted) ? wanted! : 'empleados'
  const email = payrollEmail(due, settings, users ?? [])
  const people = [...new Map(visible.map((item) => [paymentOwner(item), item.name])).entries()]
  const canExport = session.can('adminExport')

  async function save(patch: Parameters<typeof savePayrollSettings>[0], done: string) {
    setMessage(null)
    try { await savePayrollSettings(patch); setEmailDraft(null); setMessage({ ok: true, text: done }) } catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo guardar.' }) }
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h2 className="mt-1 text-3xl font-semibold">Nómina</h2>
        <p className="mt-1 text-sm text-slate-400">Salarios, bonos, utilidades de socios y solicitudes de descanso.</p>
      </div>

      <section className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <ExecutiveCard icon={Banknote} label="Nómina del mes" value={money(month.employees)} hint={`${month.employeeCount} pagos · Bonos ${money(month.bonuses)}`} />
        <ExecutiveCard icon={Receipt} tone="amber" label="Pagos pendientes" value={money(email.total)} hint={`${due.length} ${due.length === 1 ? 'empleado' : 'empleados'} por pagar`} />
        {session.admin && settings.modules.partners ? <>
          <ExecutiveCard icon={HandCoins} tone="violet" label="Retiros de socios" value={money(month.withdrawn)} hint="Este mes" />
          <ExecutiveCard icon={PiggyBank} tone="emerald" label="Capital reinvertido" value={money(month.reinvested)} hint="Este mes" />
        </> : null}
      </section>

      {due.length ? (
        <section className="glass space-y-3 rounded-3xl p-4" aria-label="Día de pago">
          <h3 className="flex items-center gap-2 font-semibold"><Mail className="h-5 w-5 text-cyan-300" />Día de pago: resumen para el administrador</h3>
          <pre className="whitespace-pre-wrap rounded-2xl bg-white/5 p-3 font-sans text-sm text-slate-300">{email.body}</pre>
          <div className="flex flex-wrap items-center gap-2">
            <a href={email.href} className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950"><Mail className="h-4 w-4" />Enviar por correo{email.to ? ` a ${email.to}` : ''}</a>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(`${email.subject}\n\n${email.body}`).then(() => setMessage({ ok: true, text: 'Resumen copiado.' }), () => setMessage({ ok: false, text: 'No se pudo copiar el resumen.' }))} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-xs"><Copy className="h-4 w-4" />Copiar resumen</button>
            {!email.to ? <span className="text-xs text-slate-400">Agrega el correo del administrador abajo para que se llene solo.</span> : null}
          </div>
        </section>
      ) : null}

      <div className="flex w-fit max-w-full flex-wrap gap-1 rounded-3xl bg-white/5 p-1 text-sm" role="tablist" aria-label="Secciones de nómina">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setParams(item.id === 'empleados' ? {} : { tab: item.id }, { replace: true })} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 ${tab === item.id ? 'bg-cyan-400 text-slate-950' : ''}`}>
            <item.icon className="h-4 w-4" />{item.label}
            {item.count ? <span className="rounded-full bg-[#dc2626] px-1.5 text-[11px] font-bold text-white">{item.count}</span> : null}
          </button>
        ))}
      </div>

      {message ? <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}

      {tab === 'empleados' ? (
        <>
          <PayrollEmployees settings={settings} users={users ?? []} employees={employees ?? []} payments={payments ?? []} requests={requests ?? []} sales={sales ?? []} returns={returns ?? []} onPaid={(payment) => {
            const base = `Pago ${payrollCode(payment.id)} registrado.`
            setMessage({ ok: true, text: base })
            if (canExport) setReceipt(payment)
            void sendPayrollReceipt(payment).then((result) => { if (result) setMessage({ ok: result.ok, text: `${base} ${result.text}` }) }).catch(() => undefined)
          }} />
          {session.can('adminEdit') ? (
            <section className="glass rounded-3xl p-5" aria-label="Ajustes de nómina">
              <form className="flex max-w-xl items-end gap-2" onSubmit={(event) => { event.preventDefault(); void save({ adminEmail: emailDraft ?? '' }, 'Correo del administrador guardado.') }}>
                <label className="block min-w-0 flex-1 text-xs text-slate-400">Correo del administrador para avisos de pago
                  <input type="email" value={emailDraft ?? adminEmail(settings, users ?? [])} onChange={(event) => setEmailDraft(event.target.value)} className="field mt-1" placeholder="admin@ferreteria.com" />
                </label>
                <button type="submit" disabled={emailDraft === null} className="rounded-xl bg-white/10 px-3 py-3 text-xs disabled:opacity-40">Guardar</button>
              </form>
              <p className="mt-3 text-xs text-slate-400">Cada pago de nómina se descuenta automáticamente de la utilidad neta del periodo.</p>
            </section>
          ) : null}
        </>
      ) : null}

      {tab === 'socios' ? <PayrollPartners settings={settings} onPaid={(payment) => { setMessage({ ok: true, text: payment.reinvested ? `${payment.name} reinvirtió ${money(payment.total)}. Sus acciones pasaron de ${payment.shareBefore}% a ${payment.shareAfter}%.` : `Retiro de ${money(payment.total)} registrado para ${payment.name}.` }); setReceipt(payment) }} /> : null}

      {tab === 'historial' ? (
        <section className="glass space-y-3 rounded-3xl p-4">
          <select aria-label="Filtrar historial" value={filter} onChange={(event) => setFilter(event.target.value)} className="field sm:!w-72">
            <option value="">Todos los pagos</option>
            {people.map(([key, name]) => <option key={key} value={key}>{name}{key.startsWith('partner') ? ' (socio)' : ''}</option>)}
          </select>
          {history.length === 0 ? <p className="py-10 text-center text-sm text-slate-400">Todavía no hay pagos de nómina registrados.</p> : (
            <ul className="space-y-2" aria-label="Historial de nómina">
              {page.page.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/5 p-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{payrollCode(item.id)} · {item.name} · {money(item.total)}</p>
                    <p className="text-xs text-slate-400">{formatDateTime(item.createdAt, settings.locale)} · Periodo {rangeLabel(item.periodFrom, item.periodTo, settings.locale)}</p>
                    <p className="text-xs text-slate-400">{item.kind === 'partner' ? `${item.reinvested ? 'Reinversión' : 'Retiro'} de socio · Acciones ${item.shareBefore}% → ${item.shareAfter}%` : `Salario ${money(item.base)} · Bonos ${money(totalBonus(item))}${item.deductions ? ` · Deducciones ${money(item.deductions)}` : ''}`}</p>
                    {item.kind === 'employee' ? <p className={`text-xs ${item.receivedAt ? 'text-cyan-200' : 'text-orange-300'}`}>{item.receivedAt ? `Recibido el ${formatDateTime(item.receivedAt, settings.locale)}${item.receivedBy ? ` · ${item.receivedBy}` : ''}` : 'Pendiente de confirmación del empleado'}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canExport ? <>
                      <button type="button" onClick={() => setReceipt(item)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ticket</button>
                      <PdfActions compact build={() => payrollDocument(item, settings)} settings={settings} />
                    </> : null}
                    {item.kind === 'employee' && session.can('adminDelete') ? <button type="button" onClick={() => setVoiding(item)} className="rounded-xl bg-white/10 px-3 py-2 text-xs status-text-out">Anular</button> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {page.more}
        </section>
      ) : null}

      {tab === 'solicitudes' ? <section className="glass rounded-3xl p-4"><LeaveList requests={requests ?? []} locale={settings.locale} review /></section> : null}

      {receipt ? <PayrollReceipt payment={receipt} settings={settings} onClose={() => setReceipt(null)} /> : null}
      {voiding ? <ConfirmDelete title="Anular pago de nómina" message={`Se anulará el pago ${payrollCode(voiding.id)} de ${voiding.name} y el periodo volverá a quedar pendiente.`} onClose={() => setVoiding(null)} onConfirm={async () => { await voidEmployeePayment(voiding.id!); setMessage({ ok: true, text: 'Pago anulado.' }) }} /> : null}
    </div>
  )
}
