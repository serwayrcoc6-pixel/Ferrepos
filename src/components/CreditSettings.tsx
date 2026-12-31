import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, Gauge, Lock, Percent, Search, ShieldCheck, SlidersHorizontal, Users, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { saveCreditRules, saveCustomerCredit, saveDefaultCreditLimit, setCreditSelling } from '../db/admin'
import { db, getSettings } from '../db/database'
import { effectivePermissions } from '../lib/auth'
import { allowedInstallmentMax, CREDIT_FREQUENCIES, CREDIT_UNIT, creditFrequencies, creditLimitOf, creditRules, creditTermsLabel, customerCreditTerms, MAX_INSTALLMENTS, previewCreditPlan, resolveCreditTerms } from '../lib/credit'
import { formatDate } from '../lib/dates'
import { formatMoney, parseMoney } from '../lib/money'
import { CREDIT_FREQUENCY_LABELS, type AppSettings, type CreditFrequency, type CreditRules, type CreditTerms, type Customer } from '../types'
import { CreditTermsEditor } from './CreditTermsEditor'
import { useShowMore } from './ShowMore'
import { Switch } from './Switch'

function parseLimit(value: string): number | null {
  const clean = value.trim()
  if (!clean) return null
  if (!/^\d+([.,]\d+)?$/.test(clean)) throw new Error('Escribe un límite de crédito válido.')
  return parseMoney(clean)
}

const FREQUENCY_HELP: Record<CreditFrequency, string> = {
  weekly: 'Una cuota cada 7 días',
  biweekly: 'Una cuota cada 15 días',
  monthly: 'Una cuota cada mes',
}

function Card({ icon: Icon, title, help, children, className = '' }: { icon: LucideIcon; title: string; help: string; children: ReactNode; className?: string }) {
  return (
    <section className={`glass flex min-w-0 flex-col gap-3 rounded-3xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-cyan-400/15 text-cyan-300"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0">
          <h3 className="font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{help}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

export function CreditSettings() {
  const settings = useLiveQuery(() => getSettings())
  if (!settings) return <p className="text-sm text-slate-400">Cargando reglas de crédito…</p>
  return <CreditSettingsForm settings={settings} />
}

function CreditSettingsForm({ settings }: { settings: AppSettings }) {
  const session = useSession()
  const saved = creditRules(settings)
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const credits = useLiveQuery(() => db.credits.toArray(), [], [])
  const roles = useLiveQuery(() => db.roles.orderBy('name').toArray(), [], [])
  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const [rules, setRules] = useState<CreditRules>(saved)
  const [sample, setSample] = useState('1000')
  const [defaultLimit, setDefaultLimit] = useState(saved.defaultLimit != null ? String(saved.defaultLimit) : '')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const balances = new Map((credits ?? []).map((item) => [item.customerName, item.balance]))
  const q = query.trim().toLowerCase()
  const list = (customers ?? []).filter((customer) => !q || customer.name.toLowerCase().includes(q) || customer.phone?.includes(q))
  const page = useShowMore(list, 8, q)
  const patch = (partial: Partial<CreditRules>) => { setRules((current) => ({ ...current, ...partial })); setMessage(null) }
  const patchTerms = (partial: Partial<CreditTerms>) => patch({ terms: { ...rules.terms, ...partial } })
  const frequencies = creditFrequencies(rules)
  const [one, many] = CREDIT_UNIT[rules.terms.frequency]
  const sampleValue = parseMoney(sample)
  const planTerms = resolveCreditTerms(rules, rules.terms)
  const plan = previewCreditPlan(sampleValue, planTerms)
  const defaultMax = allowedInstallmentMax(rules, planTerms.frequency)
  const limitDirty = session.admin && defaultLimit.trim() !== (saved.defaultLimit != null ? String(saved.defaultLimit) : '')
  const dirty = limitDirty || JSON.stringify({ ...rules, defaultLimit: undefined }) !== JSON.stringify({ ...saved, defaultLimit: undefined })
  const owed = (credits ?? []).reduce((sum, item) => sum + Math.max(0, item.balance), 0)
  const debtors = (credits ?? []).filter((item) => item.balance > 0).length

  const sellers = [
    ...(roles ?? []).map((role) => {
      const count = (users ?? []).filter((user) => user.active && (user.roleId === role.id || user.extraRoleIds?.includes(role.id!))).length
      return { key: `r${role.id}`, name: role.name, help: count === 1 ? '1 usuario' : `${count} usuarios`, permissions: effectivePermissions(role), target: { roleId: role.id } }
    }),
    ...(users ?? []).filter((user) => user.active && user.role !== 'admin' && !user.roleId).map((user) => (
      { key: `u${user.id}`, name: user.name, help: 'Empleado sin subrol', permissions: effectivePermissions(user), target: { userId: user.id } }
    )),
  ]

  async function run(task: () => Promise<void>, done: string) {
    setMessage(null)
    try {
      await task()
      setMessage({ ok: true, text: done })
      return true
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo guardar.' })
      return false
    }
  }

  function toggleFrequency(frequency: CreditFrequency, on: boolean) {
    const next = CREDIT_FREQUENCIES.filter((item) => (item === frequency ? on : frequencies.includes(item)))
    if (next.length === 0) return
    patch({ frequencies: next, terms: next.includes(rules.terms.frequency) ? rules.terms : { ...rules.terms, frequency: next[0] } })
  }

  async function saveAll() {
    const ok = await run(async () => {
      const limit = limitDirty ? parseLimit(defaultLimit) : null
      await saveCreditRules(rules)
      if (limitDirty) await saveDefaultCreditLimit(limit)
    }, 'Reglas de crédito guardadas.')
    if (ok) {
      const fresh = creditRules(await getSettings())
      setRules(fresh)
      setDefaultLimit(fresh.defaultLimit != null ? String(fresh.defaultLimit) : '')
    }
  }

  return (
    <div className="space-y-4">
      <section className="glass grid gap-3 rounded-3xl p-5 md:grid-cols-[1.4fr_1fr_1fr] md:items-center" aria-label="Estado del crédito">
        <Switch label="Permitir ventas a crédito" help={rules.enabled ? 'El Punto de Venta y las cotizaciones pueden cobrar con Crédito / Fiado.' : 'Nadie puede vender fiado mientras esté apagado.'} checked={rules.enabled} onChange={(enabled) => patch({ enabled })} />
        <div className="px-1"><p className="text-xs text-slate-400">Dinero fiado por cobrar</p><p className="text-xl font-semibold tabular-nums">{money(owed)}</p></div>
        <div className="px-1"><p className="text-xs text-slate-400">Clientes con deuda</p><p className="text-xl font-semibold tabular-nums">{debtors}</p></div>
      </section>

      <div className={`grid gap-4 lg:grid-cols-2 ${rules.enabled ? '' : 'opacity-60'}`}>
        <Card icon={Gauge} title="Límite de Crédito Global" help="Es lo máximo que un cliente puede deber en total. Si una venta supera ese monto, el Punto de Venta la bloquea. Déjalo vacío para no poner límite.">
          {session.admin ? (
            <label className="text-xs text-slate-400">Monto máximo por cliente
              <input value={defaultLimit} onChange={(event) => { setDefaultLimit(event.target.value); setMessage(null) }} className="field mt-1" inputMode="decimal" placeholder="Sin límite" />
            </label>
          ) : <p className="text-lg font-semibold">{saved.defaultLimit != null ? money(saved.defaultLimit) : 'Sin límite'}</p>}
          <p className="flex items-start gap-1.5 text-xs text-slate-400"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />Solo el administrador puede cambiarlo. Un cliente con límite propio usa el suyo.</p>
        </Card>

        <Card icon={CalendarClock} title="Plazos" help="Activa cada frecuencia y define cuántas cuotas se permiten en Semanal, Quincenal y Mensual.">
          <ul className="space-y-2">
            {CREDIT_FREQUENCIES.map((frequency) => {
              const on = frequencies.includes(frequency)
              const isDefault = rules.terms.frequency === frequency
              const label = CREDIT_FREQUENCY_LABELS[frequency]
              const [, unitMany] = CREDIT_UNIT[frequency]
              const max = rules.maxByFrequency?.[frequency] ?? 12
              const free = rules.interestFreeByFrequency?.[frequency] ?? 0
              const rate = rules.interestRateByFrequency?.[frequency] ?? 0
              const [unitOne] = CREDIT_UNIT[frequency]
              const next = free + 1
              const example = free <= 0
                ? `Desde la primera ${unitOne} se cobra ${rate}% de interés.`
                : next > max
                  ? `Sin interés hasta ${free} ${free === 1 ? unitOne : unitMany}. Con el máximo de ${max} ${max === 1 ? unitOne : unitMany} no se cobra interés.`
                  : `Sin interés hasta ${free} ${free === 1 ? unitOne : unitMany}. A partir de ${next} ${next === 1 ? unitOne : unitMany} se cobra ${rate}%.`
              return (
                <li key={frequency} className={`grid gap-2 rounded-2xl px-3 py-2.5 ${isDefault ? 'bg-cyan-400/10 ring-1 ring-cyan-400/40' : 'bg-white/5'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex min-w-0 cursor-pointer items-center gap-2.5">
                      <input type="checkbox" className="h-4 w-4 accent-cyan-400" checked={on} disabled={on && frequencies.length === 1} onChange={(event) => toggleFrequency(frequency, event.target.checked)} />
                      <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-slate-400">{FREQUENCY_HELP[frequency]}</span></span>
                    </label>
                    {on ? <button type="button" aria-pressed={isDefault} aria-label={`Usar ${label} por defecto`} onClick={() => patchTerms({ frequency })} className={`rounded-full px-3 py-1.5 text-xs ${isDefault ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{isDefault ? 'Por defecto' : 'Usar por defecto'}</button> : <span className="text-xs text-slate-500">Desactivado</span>}
                  </div>
                  {on ? (
                    <>
                      <label className="text-xs text-slate-400">Máximo de cuotas permitidas para {label} ({unitMany})
                        <input type="number" min={1} max={MAX_INSTALLMENTS} value={max || ''} onChange={(event) => patch({ maxByFrequency: { weekly: 12, biweekly: 12, monthly: 12, ...rules.maxByFrequency, [frequency]: Math.floor(Number(event.target.value)) } })} className="field mt-1" />
                      </label>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="text-xs text-slate-400">Sin interés hasta X {unitMany}
                          <input type="number" min={0} max={MAX_INSTALLMENTS} value={free} onChange={(event) => patch({ interestFreeByFrequency: { weekly: 4, biweekly: 2, monthly: 1, ...rules.interestFreeByFrequency, [frequency]: Math.floor(Number(event.target.value)) } })} className="field mt-1" aria-label={`Sin interés hasta X ${unitMany}`} />
                        </label>
                        <label className="text-xs text-slate-400">% de interés a partir de {frequency === 'monthly' ? 'el mes' : `la ${unitOne}`} siguiente
                          <input type="number" min={0} max={100} step="0.5" value={rate} onChange={(event) => patch({ interestRateByFrequency: { weekly: 5, biweekly: 5, monthly: 8, ...rules.interestRateByFrequency, [frequency]: Number(event.target.value) } })} className="field mt-1" aria-label={`Interés ${label} a partir de la cuota siguiente`} />
                        </label>
                      </div>
                      <p className="rounded-xl bg-black/20 px-3 py-2 text-xs text-slate-300" aria-live="polite">{example}</p>
                    </>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <label className="text-xs text-slate-400">Cuotas por defecto ({many})
            <input type="number" min={1} max={defaultMax || MAX_INSTALLMENTS} value={rules.terms.installments || ''} onChange={(event) => patchTerms({ installments: Math.floor(Number(event.target.value)) })} className="field mt-1" />
          </label>
          {rules.terms.installments > defaultMax ? <p role="alert" className="text-xs text-orange-300">El plazo por defecto supera el máximo de cuotas de esa frecuencia.</p> : null}
        </Card>

        <Card icon={Percent} title="Interés al pasar el máximo" help="El interés normal se configura en cada plazo. Aquí se autoriza un máximo mayor y el recargo extra.">
          <Switch label="Autorizar sobrepasar el máximo normal de cuotas" help="Si está apagado, el cajero no puede elegir más cuotas que el máximo de esa frecuencia." checked={Boolean(rules.allowExceedMax)} onChange={(allowExceedMax) => patch({ allowExceedMax })} />
          {rules.allowExceedMax ? (
            <div className="grid gap-2">
              {CREDIT_FREQUENCIES.filter((frequency) => frequencies.includes(frequency)).map((frequency) => (
                <label key={frequency} className="text-xs text-slate-400">Máximo autorizado para {CREDIT_FREQUENCY_LABELS[frequency]}
                  <input type="number" min={rules.maxByFrequency?.[frequency] ?? 1} max={MAX_INSTALLMENTS} value={rules.authorizedMaxByFrequency?.[frequency] ?? ''} onChange={(event) => patch({ authorizedMaxByFrequency: { weekly: 12, biweekly: 12, monthly: 12, ...rules.authorizedMaxByFrequency, [frequency]: Math.floor(Number(event.target.value)) } })} className="field mt-1" />
                </label>
              ))}
              <label className="text-xs text-slate-400">Interés extra si se sobrepasa el máximo normal (%)
                <input type="number" min={0} max={100} step="0.5" value={rules.extraInterestRate ?? 0} onChange={(event) => patch({ extraInterestRate: Number(event.target.value) })} className="field mt-1" />
              </label>
            </div>
          ) : null}
          <Switch label="El cajero puede elegir la frecuencia y las cuotas en el POS" help="Si está apagado, el Punto de Venta usa el plazo del cliente o el plazo por defecto." checked={rules.allowPosOverride} onChange={(allowPosOverride) => patch({ allowPosOverride })} />
          {plan ? <p className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-300">Ejemplo con el plazo por defecto: si fías {money(plan.principal)}, el cliente paga {money(plan.total)}{plan.interest > 0 ? ` (${money(plan.interest)} de interés)` : ', sin interés (0%)'}.</p> : null}
        </Card>

        <Card icon={ShieldCheck} title="¿Quién puede vender fiado?" help="Solo los roles activados ven la opción Crédito / Fiado al cobrar. Los cambios en esta tarjeta se guardan al instante.">
          <Switch label="Administrador" help="Siempre puede vender fiado." checked disabled onChange={() => undefined} />
          {sellers.map((seller) => {
            const hasPos = seller.permissions.includes('pos')
            return (
              <Switch key={seller.key} label={seller.name} help={hasPos ? seller.help : 'Sin acceso al Punto de Venta'} checked={seller.permissions.includes('posCredit')} disabled={!session.admin || !hasPos}
                onChange={(allowed) => void run(() => setCreditSelling(seller.target, allowed), allowed ? `${seller.name} ahora puede vender fiado.` : `${seller.name} ya no puede vender fiado.`)} />
            )
          })}
          {sellers.length === 0 ? <p className="text-xs text-slate-400">Aún no hay otros roles o empleados.</p> : null}
          {session.admin ? <Link to="/usuarios" className="text-xs text-cyan-300 underline">Administrar roles en Usuarios</Link> : <p className="text-xs text-slate-400">Solo el administrador puede cambiar estos permisos.</p>}
        </Card>

        <Card icon={SlidersHorizontal} title="Reglas al cobrar" help="Controles extra para proteger tu dinero cuando se vende fiado.">
          <Switch label="Exigir cliente registrado" help="Impide vender a crédito escribiendo solo un nombre." checked={rules.requireRegistered} onChange={(requireRegistered) => patch({ requireRegistered })} />
          <label className="block text-xs text-slate-400">
            Días de tolerancia antes de marcar mora
            <input value={String(rules.graceDays ?? 0)} onChange={(event) => patch({ graceDays: Math.max(0, Math.floor(Number(event.target.value) || 0)) })} className="field mt-1" inputMode="numeric" aria-label="Días de tolerancia antes de marcar mora" />
          </label>
          <p className="text-xs text-slate-400">Pasados estos días después del vencimiento, la cuota queda en mora. Un cliente en mora no puede recibir un nuevo crédito en el POS, salvo que un administrador o un usuario autorizado lo desbloquee con su PIN.</p>
        </Card>

        <Card icon={CalendarClock} title="Simulación" help="Así se vería una venta fiada con la configuración actual.">
          <label className="text-xs text-slate-400">Monto de ejemplo
            <input value={sample} onChange={(event) => setSample(event.target.value)} className="field mt-1" inputMode="decimal" />
          </label>
          {plan ? (
            <div className="rounded-2xl bg-white/5 p-3 text-xs" aria-live="polite">
              <p className="text-sm font-semibold">{plan.installments} {plan.installments === 1 ? 'cuota' : 'cuotas'} de {money(plan.schedule[0].amount)}</p>
              <p className="mt-0.5 text-slate-400">{plan.installments} {plan.installments === 1 ? one : many} · Total a pagar {money(plan.total)}</p>
              <ol className="mt-2 max-h-40 space-y-1 overflow-auto">
                {plan.schedule.map((item) => (
                  <li key={item.number} className="flex justify-between gap-2 tabular-nums"><span className="text-slate-400">#{item.number} · {formatDate(item.dueAt, settings.locale)}</span><span>{money(item.amount)}</span></li>
                ))}
              </ol>
            </div>
          ) : <p className="text-xs status-text-out">Indica de 1 a {MAX_INSTALLMENTS} cuotas y un interés entre 0% y 100%.</p>}
        </Card>
      </div>

      <Card icon={Users} title="Crédito por cliente" help="Da a un cliente un límite o un plazo distinto al general. Los demás usan las reglas de arriba.">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} className="field field-search" placeholder="Buscar cliente" aria-label="Buscar cliente para crédito" />
        </label>
        {list.length === 0 ? <p className="text-sm text-slate-400">No hay clientes que coincidan.</p> : null}
        <ul className="space-y-2">
          {page.page.map((customer) => {
            const limit = creditLimitOf(saved, customer)
            const debt = balances.get(customer.name) ?? 0
            return (
              <li key={customer.id} className="rounded-2xl bg-white/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{customer.name}</p>
                    <p className="text-xs text-slate-400">
                      Límite {limit != null ? money(limit) : 'sin definir'} · Deuda {money(debt)}{limit != null ? ` · Disponible ${money(Math.max(0, limit - Math.max(0, debt)))}` : ''} · {customer.creditTerms ? creditTermsLabel(customerCreditTerms(saved, customer)) : 'Condiciones generales'}
                    </p>
                  </div>
                  <button type="button" onClick={() => setEditing(editing === customer.id ? null : customer.id ?? null)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">{editing === customer.id ? 'Cerrar' : 'Configurar'}</button>
                </div>
                {editing === customer.id ? (
                  <CustomerCreditForm customer={customer} rules={saved} settings={settings} admin={session.admin} sample={sampleValue} onSave={async (input) => {
                    if (await run(() => saveCustomerCredit(customer.id!, input), `Crédito de ${customer.name} actualizado.`)) setEditing(null)
                  }} />
                ) : null}
              </li>
            )
          })}
        </ul>
        {page.more}
      </Card>

      <div className="panel-solid sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-2xl p-2.5 sm:p-3 shadow-lg ring-1 ring-white/10">
        {message ? <p role={message.ok ? 'status' : 'alert'} className={`min-w-0 text-xs sm:text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p>
          : <p className="min-w-0 text-xs text-slate-400 sm:text-sm">{dirty ? 'Tienes cambios sin guardar.' : creditTermsLabel(saved.terms)}</p>}
        <button type="button" onClick={() => void saveAll()} className="shrink-0 rounded-2xl bg-cyan-400 px-3 py-2.5 text-xs font-semibold text-slate-950 sm:px-4 sm:py-3 sm:text-sm">Guardar reglas de crédito</button>
      </div>
    </div>
  )
}

function CustomerCreditForm({ customer, rules, settings, admin, sample, onSave }: {
  customer: Customer
  rules: CreditRules
  settings: AppSettings
  admin: boolean
  sample: number
  onSave: (input: { terms: CreditTerms | null; limit?: number | null }) => Promise<void>
}) {
  const [custom, setCustom] = useState(Boolean(customer.creditTerms))
  const [terms, setTerms] = useState<CreditTerms>(customerCreditTerms(rules, customer))
  const [limit, setLimit] = useState(customer.creditLimit != null ? String(customer.creditLimit) : '')
  const [error, setError] = useState('')

  function submit() {
    setError('')
    try {
      void onSave({ terms: custom ? terms : null, ...(admin ? { limit: parseLimit(limit) } : {}) })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa el límite.')
    }
  }

  return (
    <div className="mt-3 grid gap-3 border-t border-white/10 pt-3">
      <label className="text-xs text-slate-400">Límite de crédito del cliente
        <input value={limit} disabled={!admin} onChange={(event) => setLimit(event.target.value)} className="field mt-1 disabled:opacity-60" inputMode="decimal" placeholder="Usar límite global" />
        {!admin ? <span className="mt-1 block">Solo el administrador puede modificar el límite de crédito.</span> : null}
      </label>
      <Switch label="Condiciones personalizadas" help="Usa un plazo o interés distinto al general para este cliente." checked={custom} onChange={setCustom} />
      {custom ? <CreditTermsEditor rules={rules} frequencies={creditFrequencies(rules)} value={terms} onChange={setTerms} amount={sample} locale={settings.locale} currency={settings.currency} previewLabel="Simulación" /> : null}
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      <button type="button" onClick={submit} className="justify-self-start rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">Guardar crédito del cliente</button>
    </div>
  )
}
