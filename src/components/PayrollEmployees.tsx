import { HardHat, Pencil, Trash2, UserCheck, UserPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useSession } from '../context/SessionContext'
import { deletePayrollEmployee, payEmployee, recordEmployeeLeave, savePayrollEmployee, setOvertimeHours } from '../db/payroll'
import { toDateInput } from '../lib/dates'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { annualSalary, bonusLabel, overtimeBonus, PAYS_PER_YEAR, payrollStatus, rangeLabel, salesBonusDue, scheduleLabel, shortDate, vacationBalance, WEEKDAYS } from '../lib/payroll'
import { EXPENSE_METHOD_LABELS, LEAVE_KIND_LABELS, PAY_FREQUENCY_LABELS, type LeaveKind, type AppSettings, type AppUser, type ExpenseMethod, type LeaveRequest, type PayFrequency, type PayrollEmployee, type PayrollPayment, type Sale, type SaleReturn, type SalesBonusMode, type SalesBonusPayout, type VacationRule } from '../types'
import { PosDialog } from './PosTools'
import { ConfirmDelete } from './RecordDialogs'
import { Switch } from './Switch'

type Form = {
  mode: 'linked' | 'external'; name: string; position: string; phone: string; email: string; userId: string; salary: string; frequency: PayFrequency; weekday: number; payDay: string; secondPayDay: string; hireDate: string
  vacationEnabled: boolean; vacationDays: string; vacationRule: VacationRule; vacationEvery: string; vacationEarn: string
  salesBonusEnabled: boolean; salesBonusMode: SalesBonusMode; salesBonusValue: string; salesGoal: string; salesBonusPayout: SalesBonusPayout; salesBonusDate: string
  overtimeEnabled: boolean; overtimeRate: string; active: boolean
}

const empty = (): Form => ({ mode: 'linked', name: '', position: '', phone: '', email: '', userId: '', salary: '', frequency: 'biweekly', weekday: 5, payDay: '15', secondPayDay: '30', hireDate: toDateInput(Date.now()), vacationEnabled: true, vacationDays: '12', vacationRule: 'year', vacationEvery: '2', vacationEarn: '1', salesBonusEnabled: false, salesBonusMode: 'percent', salesBonusValue: '', salesGoal: '', salesBonusPayout: 'each', salesBonusDate: '', overtimeEnabled: false, overtimeRate: '', active: true })

function toForm(item: PayrollEmployee): Form {
  return {
    mode: item.userId ? 'linked' : 'external', name: item.userName, position: item.position ?? '', phone: item.phone ?? '', email: item.email ?? '', userId: item.userId ? String(item.userId) : '', salary: String(item.salary), frequency: item.frequency, weekday: item.weekday, payDay: String(item.payDay), secondPayDay: String(item.secondPayDay), hireDate: item.hireDate,
    vacationEnabled: item.vacationEnabled, vacationDays: String(item.vacationDays), vacationRule: item.vacationRule === 'days' || item.vacationRule === 'months' ? item.vacationRule : 'year', vacationEvery: String(item.vacationEvery ?? 2), vacationEarn: String(item.vacationEarn ?? 1),
    salesBonusEnabled: item.salesBonusEnabled, salesBonusMode: item.salesBonusMode,
    salesBonusValue: item.salesBonusValue ? String(item.salesBonusValue) : '', salesGoal: item.salesGoal ? String(item.salesGoal) : '', salesBonusPayout: item.salesBonusPayout === 'year' || item.salesBonusPayout === 'date' ? item.salesBonusPayout : 'each', salesBonusDate: item.salesBonusDate ?? '', overtimeEnabled: item.overtimeEnabled, overtimeRate: item.overtimeRate ? String(item.overtimeRate) : '', active: item.active,
  }
}

export function PayrollEmployees({ settings, users, employees, payments, requests, sales, returns, onPaid }: {
  settings: AppSettings; users: AppUser[]; employees: PayrollEmployee[]; payments: PayrollPayment[]; requests: LeaveRequest[]; sales: Sale[]; returns: SaleReturn[]; onPaid: (payment: PayrollPayment) => void
}) {
  const session = useSession()
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const [form, setForm] = useState<Form>(empty)
  const [editing, setEditing] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [paying, setPaying] = useState<PayrollEmployee | null>(null)
  const [removing, setRemoving] = useState<PayrollEmployee | null>(null)
  const [hoursFor, setHoursFor] = useState<PayrollEmployee | null>(null)
  const [hours, setHours] = useState('')
  const [leaveFor, setLeaveFor] = useState<PayrollEmployee | null>(null)
  const available = users.filter((user) => user.active && !employees.some((item) => item.userId === user.id))
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }))
  const canForm = session.can(editing ? 'adminEdit' : 'adminCreate')
  const nameOf = (item: PayrollEmployee) => (item.userId ? users.find((user) => user.id === item.userId)?.name : undefined) ?? item.userName

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(''); setNotice('')
    try {
      await savePayrollEmployee({
        id: editing ?? undefined, userId: form.mode === 'linked' ? Number(form.userId) : undefined, userName: form.name, position: form.position, phone: form.phone, email: form.email, salary: parseMoney(form.salary), frequency: form.frequency, weekday: form.weekday,
        payDay: Number(form.payDay), secondPayDay: Number(form.secondPayDay) || 30, hireDate: form.hireDate,
        vacationEnabled: form.vacationEnabled, vacationDays: parseMoney(form.vacationDays), vacationRule: form.vacationRule, vacationEvery: parseMoney(form.vacationEvery), vacationEarn: parseMoney(form.vacationEarn),
        salesBonusEnabled: form.salesBonusEnabled, salesBonusMode: form.salesBonusMode, salesBonusValue: parseMoney(form.salesBonusValue), salesGoal: parseMoney(form.salesGoal), salesBonusPayout: form.salesBonusPayout, salesBonusDate: form.salesBonusDate,
        overtimeEnabled: form.overtimeEnabled, overtimeRate: parseMoney(form.overtimeRate), active: form.active,
      })
      setNotice(editing ? 'Nómina actualizada.' : 'Empleado agregado a la nómina.')
      setEditing(null); setForm(empty())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la nómina.')
    }
  }

  const preview = parseMoney(form.salary)
  return (
    <div className="space-y-4">
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      <div className={`grid gap-4 ${canForm ? 'xl:grid-cols-[minmax(0,1fr)_26rem]' : ''}`}>
        <section className="glass min-w-0 rounded-3xl p-4">
          {employees.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="font-medium">Todavía no hay empleados en nómina</p>
              <p className="mt-1 text-sm text-slate-400">Vincula un usuario del sistema o registra un empleado externo y configura su salario, frecuencia de pago y bonos.</p>
            </div>
          ) : (
            <ul className="space-y-3" aria-label="Empleados en nómina">
              {employees.map((item) => {
                const status = payrollStatus(item, payments)
                const vacation = vacationBalance(item, requests)
                const bonus = salesBonusDue(item, sales, returns, payments, status.periodFrom, status.periodTo, status.payDate).bonus + overtimeBonus(item, item.overtimeHours ?? 0)
                const name = nameOf(item)
                return (
                  <li key={item.id} className={`rounded-2xl bg-white/5 p-4 ${item.active ? '' : 'opacity-60'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold">{name}{item.userId ? null : <span className="ml-2 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-normal text-slate-300">Sin acceso al sistema</span>}{item.active ? '' : <span className="ml-2 text-xs text-slate-400">Pausada</span>}</p>
                        {item.position || item.phone || item.email ? <p className="break-words text-xs text-slate-300">{[item.position, item.phone ? `Tel. ${item.phone}` : '', item.email ?? ''].filter(Boolean).join(' · ')}</p> : null}
                        <p className="text-xs text-slate-400">{PAY_FREQUENCY_LABELS[item.frequency]} · {scheduleLabel(item)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-semibold tabular-nums">{money(item.salary)}</p>
                        <p className="text-xs text-slate-400">{money(annualSalary(item))} al año</p>
                      </div>
                    </div>
                    <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                      <div><dt className="text-slate-400">{status.due.length ? 'Pago pendiente' : 'Próximo pago'}</dt><dd className={`mt-0.5 ${status.due.length ? 'font-semibold text-orange-300' : ''}`}>{shortDate(status.payDate, settings.locale)}{status.due.length > 1 ? ` (+${status.due.length - 1})` : ''}</dd></div>
                      <div><dt className="text-slate-400">Bonos</dt><dd className="mt-0.5">{bonusLabel(item, money)}{bonus ? ` · ${money(bonus)} acumulado` : ''}</dd></div>
                      <div><dt className="text-slate-400">Vacaciones</dt><dd className="mt-0.5">{vacation ? `${vacation.available} días disponibles · ${vacation.ruleLabel}` : 'Desactivadas'}</dd></div>
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {item.active && session.can('adminPay') ? <button type="button" onClick={() => setPaying(item)} aria-label={`Pagar nómina de ${name}`} className="rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950">Pagar nómina</button> : null}
                      {item.overtimeEnabled && session.can('adminEdit') ? <button type="button" onClick={() => { setHoursFor(item); setHours(String(item.overtimeHours ?? '')) }} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Horas extra{item.overtimeHours ? ` (${item.overtimeHours})` : ''}</button> : null}
                      {session.can('adminEdit') ? <button type="button" onClick={() => setLeaveFor(item)} aria-label={`Registrar descanso de ${name}`} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Registrar descanso</button> : null}
                      {session.can('adminEdit') ? <button type="button" onClick={() => { setEditing(item.id!); setForm(toForm(item)); setError(''); setNotice('') }} aria-label={`Editar nómina de ${name}`} className="rounded-xl bg-white/10 p-2"><Pencil className="h-4 w-4" /></button> : null}
                      {session.can('adminDelete') ? <button type="button" onClick={() => setRemoving(item)} aria-label={`Quitar a ${name} de la nómina`} className="rounded-xl bg-white/10 p-2 status-text-out"><Trash2 className="h-4 w-4" /></button> : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {canForm ? (
          <form onSubmit={(event) => void submit(event)} className="glass h-fit space-y-3 rounded-3xl p-5" aria-label="Configuración de nómina">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-semibold"><UserPlus className="h-5 w-5 text-cyan-300" />{editing ? 'Editar nómina' : 'Agregar empleado'}</h3>
              {editing ? <button type="button" onClick={() => { setEditing(null); setForm(empty()) }} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cancelar</button> : null}
            </div>
            {editing ? null : (
              <div className="grid gap-2" role="radiogroup" aria-label="Tipo de empleado">
                {([['linked', UserCheck, 'Vincular a un usuario existente del sistema', 'Cajeros y vendedores que ya entran con su PIN.'], ['external', HardHat, 'Registrar empleado externo / sin acceso al sistema', 'Choferes, bodegueros o ayudantes, sin usuario ni PIN.']] as const).map(([mode, Icon, label, hint]) => (
                  <button key={mode} type="button" role="radio" aria-checked={form.mode === mode} onClick={() => set({ mode })} className={`flex items-start gap-3 rounded-2xl p-3 text-left ring-1 ${form.mode === mode ? 'bg-cyan-400/10 ring-cyan-400/50' : 'bg-white/5 ring-transparent'}`}>
                    <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${form.mode === mode ? 'text-cyan-300' : 'text-slate-400'}`} />
                    <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-slate-400">{hint}</span></span>
                  </button>
                ))}
              </div>
            )}
            {form.mode === 'linked' ? (
              <>
                <label className="block text-xs text-slate-400">Empleado
                  <select value={form.userId} disabled={Boolean(editing)} onChange={(event) => { const user = users.find((item) => String(item.id) === event.target.value); set({ userId: event.target.value, hireDate: user ? toDateInput(user.createdAt) : form.hireDate }) }} className="field mt-1" required>
                    <option value="">Elige un usuario</option>
                    {(editing ? users.filter((user) => String(user.id) === form.userId) : available).map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
                  </select>
                </label>
                {!editing && available.length === 0 ? <p className="text-xs text-slate-400">Todos los usuarios activos ya están en nómina. Puedes registrar un empleado externo.</p> : null}
              </>
            ) : (
              <>
                <label className="block text-xs text-slate-400">Nombre completo
                  <input value={form.name} onChange={(event) => set({ name: event.target.value })} className="field mt-1" placeholder="Ej. Carlos Méndez" maxLength={80} required />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-slate-400">Cargo / Puesto
                    <input value={form.position} onChange={(event) => set({ position: event.target.value })} className="field mt-1" placeholder="Ej. Chofer" list="payroll-positions" maxLength={60} required />
                    <datalist id="payroll-positions">{['Chofer', 'Bodeguero', 'Ayudante', 'Repartidor', 'Limpieza'].map((item) => <option key={item} value={item} />)}</datalist>
                  </label>
                  <label className="block text-xs text-slate-400">Teléfono
                    <input type="tel" value={form.phone} onChange={(event) => set({ phone: event.target.value })} className="field mt-1" placeholder="55 1234 5678" maxLength={25} />
                  </label>
                </div>
              </>
            )}
            <label className="block text-xs text-slate-400">Correo para comprobantes
              <input type="email" value={form.email} onChange={(event) => set({ email: event.target.value })} className="field mt-1" placeholder={(form.mode === 'linked' && users.find((user) => String(user.id) === form.userId)?.email) || 'empleado@correo.com'} maxLength={120} />
              <span className="mt-1 block">Recibe aquí su comprobante de pago cuando el envío de correo está activo.</span>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-slate-400">Salario base por pago
                <input value={form.salary} onChange={(event) => set({ salary: event.target.value })} className="field mt-1" inputMode="decimal" placeholder="0.00" required />
              </label>
              <label className="block text-xs text-slate-400">Frecuencia de pago
                <select value={form.frequency} onChange={(event) => { const frequency = event.target.value as PayFrequency; set({ frequency, payDay: frequency === 'monthly' ? '30' : '15', secondPayDay: '30' }) }} className="field mt-1">
                  {(Object.keys(PAY_FREQUENCY_LABELS) as PayFrequency[]).map((key) => <option key={key} value={key}>{PAY_FREQUENCY_LABELS[key]}</option>)}
                </select>
              </label>
            </div>
            {preview > 0 ? <p className="text-xs text-slate-400">Salario anual: {money(preview * PAYS_PER_YEAR[form.frequency])} ({PAYS_PER_YEAR[form.frequency]} pagos).</p> : null}
            {form.frequency === 'weekly' ? (
              <label className="block text-xs text-slate-400">Día de pago
                <select value={form.weekday} onChange={(event) => set({ weekday: Number(event.target.value) })} className="field mt-1">
                  {WEEKDAYS.map((day, index) => <option key={day} value={index}>Cada {day.toLowerCase()}</option>)}
                </select>
              </label>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-slate-400">{form.frequency === 'biweekly' ? 'Primer día de pago' : 'Día de pago'}
                  <input type="number" min={1} max={31} value={form.payDay} onChange={(event) => set({ payDay: event.target.value })} className="field mt-1" required />
                </label>
                {form.frequency === 'biweekly' ? (
                  <label className="block text-xs text-slate-400">Segundo día de pago
                    <input type="number" min={1} max={31} value={form.secondPayDay} onChange={(event) => set({ secondPayDay: event.target.value })} className="field mt-1" required />
                  </label>
                ) : null}
                <p className="text-xs text-slate-400 sm:col-span-2">Si el mes es más corto, se paga el último día del mes.</p>
              </div>
            )}
            <label className="block text-xs text-slate-400">Fecha de ingreso
              <input type="date" value={form.hireDate} onChange={(event) => set({ hireDate: event.target.value })} className="field mt-1" required />
            </label>
            <Switch label="Vacaciones" help="Acumula automáticamente los días de vacaciones desde la fecha de ingreso." checked={form.vacationEnabled} onChange={(vacationEnabled) => set({ vacationEnabled })} />
            {form.vacationEnabled ? (
              <div className="space-y-3">
                <label className="block text-xs text-slate-400">Regla de acumulación
                  <select value={form.vacationRule} onChange={(event) => set({ vacationRule: event.target.value as VacationRule })} className="field mt-1">
                    <option value="year">Por año (días de vacaciones al año)</option>
                    <option value="days">Por días trabajados</option>
                    <option value="months">Por meses cumplidos</option>
                  </select>
                </label>
                {form.vacationRule === 'year' ? (
                  <label className="block text-xs text-slate-400">Días de vacaciones por año
                    <input value={form.vacationDays} onChange={(event) => set({ vacationDays: event.target.value })} className="field mt-1" inputMode="decimal" />
                  </label>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs text-slate-400">{form.vacationRule === 'days' ? 'Cada cuántos días trabajados' : 'Cada cuántos meses cumplidos'}
                      <input value={form.vacationEvery} onChange={(event) => set({ vacationEvery: event.target.value })} className="field mt-1" inputMode="numeric" />
                    </label>
                    <label className="block text-xs text-slate-400">Días de descanso que acumula
                      <input value={form.vacationEarn} onChange={(event) => set({ vacationEarn: event.target.value })} className="field mt-1" inputMode="decimal" />
                    </label>
                    <p className="text-xs text-slate-400 sm:col-span-2">{form.vacationRule === 'days' ? `Cada ${form.vacationEvery || 'X'} días trabajados acumula ${form.vacationEarn || 'Y'} día(s) de descanso.` : `Cada ${form.vacationEvery || 'X'} mes(es) acumula ${form.vacationEarn || 'Y'} día(s) de descanso.`}</p>
                  </div>
                )}
              </div>
            ) : null}
            {form.mode === 'linked' ? <>
            <Switch label="Bono por ventas" help="Se calcula con las ventas que registró el empleado en el periodo." checked={form.salesBonusEnabled} onChange={(salesBonusEnabled) => set({ salesBonusEnabled })} />
            {form.salesBonusEnabled ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-slate-400 sm:col-span-2">Tipo de bono
                  <select value={form.salesBonusMode} onChange={(event) => set({ salesBonusMode: event.target.value as SalesBonusMode })} className="field mt-1">
                    <option value="percent">Porcentaje de sus ventas</option>
                    <option value="goal">Monto fijo por meta</option>
                  </select>
                </label>
                <label className="block text-xs text-slate-400">{form.salesBonusMode === 'percent' ? 'Porcentaje (%)' : 'Monto del bono'}
                  <input value={form.salesBonusValue} onChange={(event) => set({ salesBonusValue: event.target.value })} className="field mt-1" inputMode="decimal" placeholder={form.salesBonusMode === 'percent' ? '2' : '500'} />
                </label>
                {form.salesBonusMode === 'goal' ? (
                  <label className="block text-xs text-slate-400">Meta de ventas
                    <input value={form.salesGoal} onChange={(event) => set({ salesGoal: event.target.value })} className="field mt-1" inputMode="decimal" placeholder="20000" />
                  </label>
                ) : null}
                <label className="block text-xs text-slate-400 sm:col-span-2">Cuándo se paga el bono
                  <select value={form.salesBonusPayout} onChange={(event) => set({ salesBonusPayout: event.target.value as SalesBonusPayout })} className="field mt-1">
                    <option value="each">Cada mes (se suma en cada pago)</option>
                    <option value="year">A fin de año (se acumula y se entrega en diciembre)</option>
                    <option value="date">En una fecha específica</option>
                  </select>
                </label>
                {form.salesBonusPayout === 'date' ? (
                  <label className="block text-xs text-slate-400 sm:col-span-2">Fecha de entrega del bono
                    <input type="date" value={form.salesBonusDate} onChange={(event) => set({ salesBonusDate: event.target.value })} className="field mt-1" required />
                  </label>
                ) : null}
              </div>
            ) : null}
            </> : null}
            <Switch label="Bono por horas extra" help="Paga cada hora extra registrada en el periodo." checked={form.overtimeEnabled} onChange={(overtimeEnabled) => set({ overtimeEnabled })} />
            {form.overtimeEnabled ? (
              <label className="block text-xs text-slate-400">Pago por hora extra
                <input value={form.overtimeRate} onChange={(event) => set({ overtimeRate: event.target.value })} className="field mt-1" inputMode="decimal" placeholder="80" />
              </label>
            ) : null}
            <Switch label="Nómina activa" checked={form.active} onChange={(active) => set({ active })} />
            {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
            <button type="submit" className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Guardar nómina</button>
          </form>
        ) : null}
      </div>
      {leaveFor ? <LeaveDialog employee={leaveFor} name={nameOf(leaveFor)} onClose={() => setLeaveFor(null)} onDone={() => { setLeaveFor(null); setNotice('Descanso registrado.') }} /> : null}
      {paying ? <PayEmployeeDialog employee={paying} name={nameOf(paying)} settings={settings} payments={payments} sales={sales} returns={returns} onClose={() => setPaying(null)} onPaid={(payment) => { setPaying(null); onPaid(payment) }} /> : null}
      {removing ? <ConfirmDelete title="Quitar de la nómina" message={`${nameOf(removing)} dejará de estar en nómina. Su historial de pagos se conserva.`} onClose={() => setRemoving(null)} onConfirm={async () => { await deletePayrollEmployee(removing.id!); if (editing === removing.id) { setEditing(null); setForm(empty()) } setNotice('Empleado retirado de la nómina.') }} /> : null}
      {hoursFor ? (
        <PosDialog title={`Horas extra de ${nameOf(hoursFor)}`} onClose={() => setHoursFor(null)}>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void setOvertimeHours(hoursFor.id!, parseMoney(hours)).then(() => { setHoursFor(null); setNotice('Horas extra registradas.') }, (err: unknown) => { setHoursFor(null); setNotice(err instanceof Error ? err.message : 'No se pudieron guardar las horas.') }) }}>
            <label className="block text-xs text-slate-400">Horas extra del periodo
              <input value={hours} onChange={(event) => setHours(event.target.value)} className="field mt-1" inputMode="decimal" autoFocus />
            </label>
            <p className="text-xs text-slate-400">Bono: {money(overtimeBonus(hoursFor, parseMoney(hours)))}</p>
            <button type="submit" className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Guardar horas</button>
          </form>
        </PosDialog>
      ) : null}
    </div>
  )
}

function PayEmployeeDialog({ employee, name, settings, payments, sales, returns, onClose, onPaid }: { employee: PayrollEmployee; name: string; settings: AppSettings; payments: PayrollPayment[]; sales: Sale[]; returns: SaleReturn[]; onClose: () => void; onPaid: (payment: PayrollPayment) => void }) {
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const [status] = useState(() => payrollStatus(employee, payments))
  const [hours, setHours] = useState(String(employee.overtimeHours ?? ''))
  const [extra, setExtra] = useState('')
  const [deductions, setDeductions] = useState('')
  const [method, setMethod] = useState<ExpenseMethod>('transfer')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dueBonus = salesBonusDue(employee, sales, returns, payments, status.periodFrom, status.periodTo, status.payDate)
  const salesTotal = dueBonus.salesTotal
  const bonus = dueBonus.bonus
  const overtime = overtimeBonus(employee, parseMoney(hours))
  const total = roundMoney(employee.salary + bonus + overtime + parseMoney(extra) - parseMoney(deductions))
  const methods = Object.keys(EXPENSE_METHOD_LABELS) as ExpenseMethod[]

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      onPaid(await payEmployee({ employeeId: employee.id!, payDate: status.payDate, overtimeHours: parseMoney(hours), extraBonus: parseMoney(extra), deductions: parseMoney(deductions), method, note }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pago.')
      setBusy(false)
    }
  }

  return createPortal(
    <PosDialog title={`Pagar nómina de ${name}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <p className="text-xs text-slate-400">Periodo {rangeLabel(status.periodFrom, status.periodTo, settings.locale)}{status.due.length ? '' : ' · Pago anticipado'}</p>
        <dl className="space-y-1.5 rounded-2xl bg-white/5 p-3 text-sm">
          <div className="flex justify-between"><dt>Salario base</dt><dd>{money(employee.salary)}</dd></div>
          {employee.salesBonusEnabled ? <div className="flex justify-between gap-2"><dt>Bono por ventas <span className="block text-xs text-slate-400">Vendió {money(salesTotal)}{employee.salesBonusMode === 'goal' ? ` de ${money(employee.salesGoal)}` : ''}{dueBonus.note ? ` · ${dueBonus.note}` : ''}</span></dt><dd>{money(bonus)}</dd></div> : null}
          {employee.overtimeEnabled ? <div className="flex justify-between"><dt>Horas extra</dt><dd>{money(overtime)}</dd></div> : null}
          <div className="flex justify-between border-t border-white/10 pt-1.5 font-semibold"><dt>Total a pagar</dt><dd>{money(total)}</dd></div>
        </dl>
        <div className="grid gap-3 sm:grid-cols-2">
          {employee.overtimeEnabled ? <label className="block text-xs text-slate-400 sm:col-span-2">Horas extra<input value={hours} onChange={(event) => setHours(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0" /></label> : null}
          <label className="block text-xs text-slate-400">Bono adicional<input value={extra} onChange={(event) => setExtra(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" /></label>
          <label className="block text-xs text-slate-400">Deducciones<input value={deductions} onChange={(event) => setDeductions(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" /></label>
        </div>
        <label className="block text-xs text-slate-400">Método de pago
          <select value={method} onChange={(event) => setMethod(event.target.value as ExpenseMethod)} className="field mt-1">{methods.map((key) => <option key={key} value={key}>{EXPENSE_METHOD_LABELS[key]}</option>)}</select>
        </label>
        <label className="block text-xs text-slate-400">Nota (opcional)<input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-1" maxLength={200} /></label>
        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        <button type="submit" disabled={busy || total <= 0} className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? 'Registrando…' : 'Registrar pago'}</button>
      </form>
    </PosDialog>,
    document.body,
  )
}

function LeaveDialog({ employee, name, onClose, onDone }: { employee: PayrollEmployee; name: string; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<LeaveKind>(employee.vacationEnabled ? 'vacation' : 'rest')
  const [from, setFrom] = useState(() => toDateInput(Date.now()))
  const [to, setTo] = useState(() => toDateInput(Date.now()))
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    try { await recordEmployeeLeave(employee.id!, { kind, from, to, reason }); onDone() } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo registrar el descanso.') }
  }
  return createPortal(
    <PosDialog title={`Registrar descanso de ${name}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <label className="block text-xs text-slate-400">Tipo
          <select value={kind} onChange={(event) => setKind(event.target.value as LeaveKind)} className="field mt-1">
            {(Object.keys(LEAVE_KIND_LABELS) as LeaveKind[]).filter((key) => key !== 'vacation' || employee.vacationEnabled).map((key) => <option key={key} value={key}>{LEAVE_KIND_LABELS[key]}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-400">Desde<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); if (event.target.value > to) setTo(event.target.value) }} className="field mt-1" required /></label>
          <label className="block text-xs text-slate-400">Hasta<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="field mt-1" required /></label>
        </div>
        <label className="block text-xs text-slate-400">Motivo (opcional)<input value={reason} onChange={(event) => setReason(event.target.value)} className="field mt-1" maxLength={200} /></label>
        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        <button type="submit" className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Guardar descanso</button>
      </form>
    </PosDialog>,
    document.body,
  )
}
