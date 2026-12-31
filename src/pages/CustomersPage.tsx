import { saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CheckCircle2, Clock, Megaphone, Plus, Search, UserRound, Wallet } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExecutiveCard } from '../components/ExecutiveCard'
import { useShowMore } from '../components/ShowMore'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { ExcelButton } from '../components/ExcelButton'
import { downloadExcel } from '../lib/excel'
import { payCustomerCredit, saveCustomer } from '../db/admin'
import { CreditPaymentTicket } from '../components/CreditPaymentTicket'
import { saveTicketWidth } from '../db/operations'
import type { AppSettings, CreditPayment, Customer, PaymentMethod } from '../types'
import { ConfirmDelete } from '../components/RecordDialogs'
import { deleteCustomer } from '../db/records'
import { creditLimitOf, downPaymentLabel, creditRefund, creditRules, creditTermsLabel, customerCreditTerms, customerSchedule, type ScheduledInstallment } from '../lib/credit'
import { formatDate, formatDateTime, toDateInput } from '../lib/dates'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { PAYMENT_LABELS } from '../types'

const RECENT_PAYMENT_MS = 7 * 86_400_000

interface CustomerStatus {
  balance: number
  tone: 'green' | 'amber' | 'red'
  label: string
  recent: boolean
  schedule: ScheduledInstallment[]
  next?: ScheduledInstallment
  spent: number
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?'
}

function StatusBadge({ status }: { status: CustomerStatus }) {
  const Icon = status.tone === 'red' ? AlertTriangle : status.tone === 'amber' ? Clock : CheckCircle2
  return <span className="client-badge inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"><Icon className="h-3.5 w-3.5" />{status.label}</span>
}

export function CustomersPage() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const credits = useLiveQuery(() => db.credits.toArray(), [], [])
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const payments = useLiveQuery(() => db.creditPayments.orderBy('createdAt').reverse().toArray(), [], [])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [email, setEmail] = useState('')
  const [taxId, setTaxId] = useState('')
  const [editing, setEditing] = useState<Customer | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payNote, setPayNote] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [payTicket, setPayTicket] = useState<CreditPayment | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [removing, setRemoving] = useState(false)
  const [removed, setRemoved] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'debt' | 'clear'>('all')
  const profileRef = useRef<HTMLDivElement>(null)

  const rules = creditRules(settings)
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const money = (value: number) => formatMoney(value, locale, currency)
  const loyalty = settings?.modules?.loyalty !== false
  const selected = (customers ?? []).find((customer) => customer.id === selectedId) ?? null
  const credit = selected ? (credits ?? []).find((item) => item.customerName === selected.name) : undefined

  const statuses = useMemo(() => {
    const now = Date.now()
    const balances = new Map((credits ?? []).map((item) => [item.customerName, item.balance]))
    const map = new Map<number | undefined, CustomerStatus>()
    for (const customer of customers ?? []) {
      const own = (sales ?? []).filter((sale) => sale.customerId === customer.id || sale.customerName === customer.name)
      const balance = balances.get(customer.name) ?? 0
      const schedule = customerSchedule(own, returns ?? [], balance, now)
      const last = (payments ?? []).find((payment) => payment.customerId === customer.id || payment.customerName === customer.name)
      const recent = Boolean(last && now - last.createdAt <= RECENT_PAYMENT_MS)
      const overdue = schedule.some((item) => item.status === 'overdue')
      const tone = balance <= 0 ? 'green' : overdue ? 'red' : 'amber'
      const label = balance <= 0 ? (recent ? 'Abonó recientemente' : 'Al día') : overdue ? 'Cuota vencida' : 'Deuda pendiente'
      map.set(customer.id, {
        balance, tone, label, recent, schedule,
        next: schedule.find((item) => item.status !== 'paid'),
        spent: roundMoney(own.reduce((sum, sale) => sum + sale.total, 0)),
      })
    }
    return map
  }, [customers, credits, sales, returns, payments])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (customers ?? []).filter((customer) => {
      const balance = statuses.get(customer.id)?.balance ?? 0
      if (filter === 'debt' && balance <= 0) return false
      if (filter === 'clear' && balance > 0) return false
      return !q || [customer.name, customer.phone, customer.email, customer.taxId].some((value) => value?.toLowerCase().includes(q))
    })
  }, [customers, statuses, query, filter])
  const directory = useShowMore(list, 9, `${query}|${filter}`)
  const all = [...statuses.values()]
  const debtors = all.filter((item) => item.balance > 0)
  const totalDebt = roundMoney(debtors.reduce((sum, item) => sum + item.balance, 0))
  const status = selected ? statuses.get(selected.id) : undefined

  async function exportExcel() {
    if (!settings) return
    const rows = list.map((customer) => {
      const info = statuses.get(customer.id)
      const limit = creditLimitOf(rules, customer)
      return [
        customer.name, customer.phone ?? '', customer.email ?? '', customer.taxId ?? '', customer.address ?? '',
        info?.label ?? 'Al día', info?.spent ?? 0, info?.balance ?? 0, limit ?? 'Sin límite',
        info?.next?.dueAt ?? '', ...(loyalty ? [customer.points] : []), customer.createdAt,
      ]
    })
    const total = (pick: (info: CustomerStatus) => number) => roundMoney(list.reduce((sum, customer) => { const info = statuses.get(customer.id); return sum + (info ? pick(info) : 0) }, 0))
    await downloadExcel([{
      name: 'Clientes',
      title: 'Clientes',
      subtitle: `${list.length} clientes`,
      columns: [
        { label: 'Cliente' }, { label: 'Teléfono', kind: 'code' }, { label: 'Correo' }, { label: 'RUC / NIT / RFC', kind: 'code' }, { label: 'Dirección' },
        { label: 'Estado' }, { label: 'Compras acumuladas', kind: 'money' }, { label: 'Saldo de deuda', kind: 'money' }, { label: 'Límite de crédito', kind: 'money' },
        { label: 'Próxima cuota', kind: 'day' }, ...(loyalty ? [{ label: 'Puntos', kind: 'number' as const }] : []), { label: 'Alta', kind: 'day' },
      ],
      rows,
      totals: ['Total', null, null, null, null, null, total((info) => info.spent), total((info) => info.balance)],
    }], settings, `ferrepos-clientes-${toDateInput(Date.now())}.xlsx`)
  }

  const purchases = useMemo(() => {
    if (!selected) return []
    return (sales ?? []).filter((sale) => sale.customerId === selected.id || sale.customerName === selected.name)
  }, [selected, sales])

  const pointsHistory = useMemo(() => {
    if (!selected) return []
    return purchases
      .filter((sale) => (sale.pointsEarned ?? 0) > 0 || (sale.pointsRedeemed ?? 0) > 0)
      .map((sale) => ({
        id: sale.id,
        at: sale.createdAt,
        earned: sale.pointsEarned ?? 0,
        redeemed: sale.pointsRedeemed ?? 0,
        total: sale.total,
      }))
  }, [purchases, selected])

  const debtHistory = useMemo(() => {
    if (!selected) return []
    const creditSales = purchases
      .filter((sale) => sale.paymentMethod === 'credit')
      .map((sale) => ({
        id: `sale-${sale.id}`,
        at: sale.createdAt,
        label: `Venta a crédito ${saleFolio(sale.id)}`,
        amount: sale.creditPlan?.total ?? sale.total,
        detail: [sale.creditPlan ? creditTermsLabel(sale.creditPlan) : PAYMENT_LABELS[sale.paymentMethod], downPaymentLabel(sale, (value) => formatMoney(value, locale, currency)), sale.cashierName ? `Atendió ${sale.cashierName}` : '', sale.creditPlan?.interest ? `Interés ${formatMoney(sale.creditPlan.interest, locale, currency)}` : ''].filter(Boolean).join(' · '),
      }))
    const abonos = (payments ?? [])
      .filter((payment) => payment.customerId === selected.id || payment.customerName === selected.name)
      .map((payment) => ({
        id: `pay-${payment.id}`,
        at: payment.createdAt,
        label: 'Abono',
        amount: -payment.amount,
        detail: payment.note || 'Pago de fiado',
      }))
    const creditById = new Map(purchases.filter((sale) => sale.paymentMethod === 'credit').map((sale) => [sale.id, sale]))
    const refunds = (returns ?? []).flatMap((entry) => {
      const sale = creditById.get(entry.saleId)
      if (!sale) return []
      return [{
        id: `return-${entry.id}`,
        at: entry.createdAt,
        label: `Devolución ${saleFolio(entry.saleId)}`,
        amount: -creditRefund(sale, entry.total),
        detail: entry.reason || 'Devolución aplicada al fiado',
      }]
    })
    let running = 0
    return [...creditSales, ...abonos, ...refunds]
      .sort((a, b) => a.at - b.at)
      .map((item) => {
        running = Math.max(0, roundMoney(running + item.amount))
        return { ...item, running }
      })
      .reverse()
  }, [selected, purchases, payments, returns, locale, currency])

  const openSchedule = useMemo(() => (status?.schedule ?? []).filter((item) => item.status !== 'paid'), [status])
  const schedulePage = useShowMore(openSchedule, 5, selectedId)
  const purchasePage = useShowMore(purchases, 5, selectedId)
  const debtPage = useShowMore(debtHistory, 5, selectedId)
  const pointsPage = useShowMore(pointsHistory, 5, selectedId)

  function startEdit(customer?: Customer) {
    setEditing(customer ?? null)
    setName(customer?.name ?? '')
    setPhone(customer?.phone ?? '')
    setAddress(customer?.address ?? '')
    setEmail(customer?.email ?? '')
    setTaxId(customer?.taxId ?? '')
    setError('')
    setNotice('')
  }

  function open(customer?: Customer) {
    setSelectedId(customer?.id ?? null)
    setCreating(!customer)
    setRemoved('')
    startEdit(customer)
    requestAnimationFrame(() => profileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  async function handleSave() {
    setError('')
    try {
      const id = await saveCustomer({ id: editing?.id, name, phone, address, email, taxId })
      setSelectedId(id)
      setCreating(false)
      const saved = await db.customers.get(id)
      if (saved) startEdit(saved)
      setNotice('Cliente guardado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cliente.')
    }
  }

  async function handlePay() {
    if (!selected?.id) return
    setError('')
    try {
      const payment = await payCustomerCredit(selected.id, parseMoney(payAmount), payNote, payMethod)
      setPayAmount('')
      setPayNote('')
      setNotice('Abono registrado.')
      setPayTicket(payment)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el abono.')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Clientes</p>
          <h2 className="mt-1 text-3xl font-semibold">Clientes</h2>
          <p className="mt-1 text-sm text-slate-400">Abre un cliente para editar sus datos y revisar su historial de compras y deuda{loyalty ? ' y puntos' : ''}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {session.can('campaigns') ? <Link to="/campanas" className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium"><Megaphone className="h-4 w-4 text-cyan-300" />Publicidad y Campañas</Link> : null}
          {session.can('clientExport') ? <ExcelButton onExport={exportExcel} disabled={!settings} /> : null}
          {session.can('clientCreate') ? <button type="button" onClick={() => open()} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950"><Plus className="h-4 w-4" /> Nuevo cliente</button> : null}
        </div>
      </div>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <ExecutiveCard icon={UserRound} label="Clientes" value={String((customers ?? []).length)} hint="Registrados en el directorio" />
        <ExecutiveCard icon={CheckCircle2} label="Al día" value={String(all.length - debtors.length)} tone="emerald" hint="Sin deuda pendiente" />
        <ExecutiveCard icon={Wallet} label="Por cobrar" value={money(totalDebt)} tone="amber" hint={`${debtors.length} ${debtors.length === 1 ? 'cliente' : 'clientes'} con deuda`} />
      </section>

      <section className="space-y-3" aria-label="Directorio">
        <div className="glass flex flex-col gap-2 rounded-3xl p-3 sm:flex-row sm:items-center">
          <label className="relative block flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" className="field field-search" />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {([['all', 'Todos'], ['debt', 'Con deuda'], ['clear', 'Al día']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`rounded-full px-3 py-2 text-xs ${filter === id ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{label}</button>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <p className="glass rounded-3xl px-4 py-10 text-center text-sm text-slate-400">{(customers ?? []).length === 0 ? 'Todavía no hay clientes.' : 'Ningún cliente coincide con la búsqueda.'}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {directory.page.map((customer) => {
              const info = statuses.get(customer.id)!
              return (
                <li key={customer.id} className="min-w-0">
                  <button type="button" aria-pressed={selectedId === customer.id} data-tone={info.tone} onClick={() => open(customer)} className="glass client-card flex h-full w-full flex-col gap-3 rounded-3xl p-4 text-left">
                    <div className="flex w-full items-start gap-3">
                      <span className="client-avatar grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-sm font-bold">{initials(customer.name)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{customer.name}</p>
                        <p className="truncate text-xs text-slate-400">{customer.phone || customer.email || customer.address || 'Sin datos de contacto'}</p>
                      </div>
                      <StatusBadge status={info} />
                    </div>
                    <div className="grid w-full grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-white/5 px-2.5 py-2">
                        <p className="text-slate-400">Deuda</p>
                        <p className={`mt-0.5 text-sm font-semibold tabular-nums ${info.tone === 'red' ? 'status-text-out' : info.tone === 'amber' ? 'status-text-low' : ''}`}>{money(info.balance)}</p>
                      </div>
                      <div className="rounded-xl bg-white/5 px-2.5 py-2">
                        <p className="text-slate-400">{loyalty ? 'Compras · Puntos' : 'Compras'}</p>
                        <p className="mt-0.5 truncate text-sm font-semibold tabular-nums">{money(info.spent)}{loyalty ? ` · ${customer.points}` : ''}</p>
                      </div>
                    </div>
                    <div className="flex w-full flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      {info.recent && info.balance > 0 ? <span className="status-ok rounded-full px-2 py-0.5 font-semibold">Abono reciente</span> : null}
                      {info.next ? <span>Próxima cuota {formatDate(info.next.dueAt, locale)} · {money(info.next.amount - info.next.paid)}</span> : customer.creditTerms ? <span>{creditTermsLabel(customer.creditTerms)}</span> : null}
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {directory.more}
      </section>

      {removed ? <p role="status" className="text-sm text-cyan-200">{removed}</p> : null}
      {removing && selected ? <ConfirmDelete title="Eliminar cliente" message={`Se eliminará a ${selected.name}. Sus ventas anteriores se conservan en el historial.`} onClose={() => setRemoving(false)} onConfirm={async () => { await deleteCustomer(selected.id!); setSelectedId(null); startEdit(); setRemoved(`${selected.name} fue eliminado.`) }} /> : null}
      <div ref={profileRef} className="scroll-mt-20">
        {selected || creating ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="glass min-w-0 self-start rounded-3xl p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">{editing ? 'Datos del cliente' : 'Nuevo cliente'}</h3>
                <button type="button" onClick={() => { setSelectedId(null); setCreating(false); startEdit() }} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cerrar</button>
              </div>
              <fieldset disabled={!session.can(editing ? 'clientEdit' : 'clientCreate')} className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-slate-400">Nombre<input value={name} onChange={(event) => setName(event.target.value)} className="field mt-1" placeholder="Nombre del cliente" /></label>
                <label className="text-xs text-slate-400">Teléfono<input value={phone} onChange={(event) => setPhone(event.target.value)} className="field mt-1" inputMode="tel" placeholder="Teléfono" /></label>
                <label className="text-xs text-slate-400 sm:col-span-2">Dirección<input value={address} onChange={(event) => setAddress(event.target.value)} className="field mt-1" placeholder="Calle, número, colonia o referencia" /></label>
                <label className="text-xs text-slate-400">Correo electrónico (opcional)<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="field mt-1" placeholder="cliente@correo.com" /></label>
                <label className="text-xs text-slate-400">RUC / NIT / RFC<input value={taxId} onChange={(event) => setTaxId(event.target.value)} className="field mt-1" placeholder="Identificación fiscal" /></label>
              </fieldset>
              {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
              {notice ? <p role="status" className="mt-3 text-sm text-cyan-200">{notice}</p> : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {session.can(editing ? 'clientEdit' : 'clientCreate') ? <button type="button" onClick={() => void handleSave()} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">Guardar cliente</button> : null}
                {selected && session.can('clientDelete') ? <button type="button" onClick={() => setRemoving(true)} className="rounded-2xl bg-white/10 px-4 py-3 text-sm status-text-out">Eliminar cliente</button> : null}
              </div>
            </section>

            {selected && status ? (
              <div className="min-w-0 space-y-4">
                <section className="glass client-card rounded-3xl p-5" data-tone={status.tone}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">{selected.name}</h3>
                    <StatusBadge status={status} />
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <article className="rounded-2xl bg-white/5 p-3">
                      <p className="text-xs text-slate-400">Saldo de deuda</p>
                      <p className="mt-1 text-xl font-semibold text-orange-200">{money(credit?.balance ?? 0)}</p>
                    </article>
                    {loyalty ? (
                      <article className="rounded-2xl bg-white/5 p-3">
                        <p className="text-xs text-slate-400">Puntos</p>
                        <p className="mt-1 text-xl font-semibold">{selected.points}</p>
                      </article>
                    ) : null}
                    {(selected.storeCredit ?? 0) > 0 ? (
                      <article className="rounded-2xl bg-cyan-400/10 p-3">
                        <p className="text-xs text-slate-400">Saldo a favor</p>
                        <p className="mt-1 text-xl font-semibold text-cyan-200">{money(selected.storeCredit ?? 0)}</p>
                      </article>
                    ) : null}
                    <article className="rounded-2xl bg-white/5 p-3">
                      <p className="text-xs text-slate-400">Compras</p>
                      <p className="mt-1 text-xl font-semibold">{purchases.length}</p>
                    </article>
                  </div>
                  {rules.enabled ? (
                    <div className="mt-3 rounded-2xl bg-white/5 p-3 text-xs text-slate-400">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-100">Crédito / Fiado</p>
                        {session.can('creditSettings') ? <Link to="/creditos" className="text-cyan-300 underline">Configurar reglas</Link> : null}
                      </div>
                      <p className="mt-1">{creditTermsLabel(customerCreditTerms(rules, selected))}</p>
                      {creditLimitOf(rules, selected) != null ? (
                        <p className="mt-1">Límite {money(creditLimitOf(rules, selected)!)} · Disponible {money(Math.max(0, creditLimitOf(rules, selected)! - status.balance))}</p>
                      ) : <p className="mt-1">Sin límite de crédito asignado.</p>}
                    </div>
                  ) : null}
                  {(credit?.balance ?? 0) > 0 && !session.can('creditPayments') ? (
                    <p className="mt-3 text-sm text-slate-400">Tu usuario no tiene permiso para registrar abonos.</p>
                  ) : (credit?.balance ?? 0) > 0 ? (
                    <>
                      <div className="mt-4 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                        <input value={payAmount} onChange={(event) => setPayAmount(event.target.value)} className="field" inputMode="decimal" placeholder="Abono" aria-label="Abono" />
                        <input value={payNote} onChange={(event) => setPayNote(event.target.value)} className="field" placeholder="Nota" />
                        <button type="button" onClick={() => void handlePay()} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">Abonar</button>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-1" role="group" aria-label="Método del abono">
                        {(['cash', 'transfer', 'card'] as PaymentMethod[]).map((method) => (
                          <button key={method} type="button" aria-pressed={payMethod === method} onClick={() => setPayMethod(method)} className={`rounded-xl px-1 py-2 text-xs ${payMethod === method ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{method === 'cash' ? 'Efectivo en caja' : PAYMENT_LABELS[method]}</button>
                        ))}
                      </div>
                      {status.next ? (
                        <button type="button" onClick={() => setPayAmount(String(roundMoney(status.next!.amount - status.next!.paid)))} className="mt-2 text-xs text-cyan-300 underline">
                          Usar monto de la próxima cuota ({money(status.next.amount - status.next.paid)})
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <p className="mt-3 text-sm text-slate-400">Este cliente no tiene deuda pendiente.</p>
                  )}
                </section>

                {openSchedule.length > 0 ? (
                  <section className="glass rounded-3xl p-5">
                    <h4 className="text-sm font-semibold">Cuotas pendientes</h4>
                    <ul className="mt-3 space-y-2">
                      {schedulePage.page.map((item) => (
                        <li key={`${item.saleId}-${item.number}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/5 px-3 py-2 text-sm">
                          <div>
                            <p>Cuota {item.number}/{item.count} · {formatDate(item.dueAt, locale)}</p>
                            <p className="text-xs text-slate-400">{saleFolio(item.saleId)}{item.paid > 0 ? ` · abonado ${money(item.paid)}` : ''}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums">{money(item.amount - item.paid)}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[11px] ${item.status === 'overdue' ? 'status-out' : 'bg-white/10'}`}>{item.status === 'overdue' ? 'Vencida' : 'Pendiente'}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {schedulePage.more}
                  </section>
                ) : null}

                <section className="glass rounded-3xl p-5">
                  <h4 className="text-sm font-semibold">Historial de compras</h4>
                  {purchases.length === 0 ? <p className="mt-2 text-sm text-slate-400">Este cliente todavía no tiene compras.</p> : (
                    <ul className="mt-3 space-y-2">
                      {purchasePage.page.map((sale) => (
                        <li key={sale.id} className="rounded-2xl bg-white/5 px-3 py-2 text-sm">
                          <div className="flex justify-between gap-2">
                            <p className="font-medium">{saleFolio(sale.id)} · {PAYMENT_LABELS[sale.paymentMethod]}</p>
                            <p className="font-semibold tabular-nums">{money(sale.total)}</p>
                          </div>
                          <p className="text-xs text-slate-400">{formatDateTime(sale.createdAt, locale)}{sale.cashierName ? ` · Atendió ${sale.cashierName}` : ''}{sale.deliveryMode === 'delivery' ? ' · Envío a domicilio' : ''}</p>
                          <ul className="mt-1.5 space-y-0.5 border-t border-white/10 pt-1.5 text-xs text-slate-300">
                            {sale.items.map((item, index) => (
                              <li key={index} className="flex justify-between gap-2"><span>{item.qty} × {item.name}</span><span className="tabular-nums">{money(item.qty * item.unitPrice)}</span></li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  )}
                  {purchasePage.more}
                </section>

                <section className="glass rounded-3xl p-5">
                  <h4 className="text-sm font-semibold">Historial de deuda</h4>
                  {debtHistory.length === 0 ? <p className="mt-2 text-sm text-slate-400">No hay movimientos de fiado.</p> : (
                    <ul className="mt-3 space-y-2">
                      {debtPage.page.map((item) => (
                        <li key={item.id} className="rounded-2xl bg-white/5 px-3 py-2 text-sm">
                          <div className="flex justify-between gap-2">
                            <p className="font-medium">{item.label}</p>
                            <p className={`font-semibold tabular-nums ${item.amount < 0 ? 'text-cyan-300' : 'text-orange-300'}`}>{item.amount < 0 ? '-' : '+'}{money(Math.abs(item.amount))}</p>
                          </div>
                          <p className="text-xs text-slate-400">{formatDateTime(item.at, locale)} · {item.detail}</p>
                          <p className="text-xs text-slate-400">Saldo acumulado {money(item.running)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {debtPage.more}
                </section>

                {loyalty ? (
                  <section className="glass rounded-3xl p-5">
                    <h4 className="text-sm font-semibold">Historial de puntos</h4>
                    <p className="mt-1 text-sm text-slate-400">Saldo actual: {selected.points} puntos.</p>
                    {pointsHistory.length === 0 ? <p className="mt-2 text-sm text-slate-400">No hay movimientos de puntos.</p> : (
                      <ul className="mt-3 space-y-2">
                        {pointsPage.page.map((item) => (
                          <li key={item.id} className="rounded-2xl bg-white/5 px-3 py-2 text-sm">
                            <p>+{item.earned} ganados · -{item.redeemed} canjeados</p>
                            <p className="text-xs text-slate-400">{formatDateTime(item.at, locale)} · venta {money(item.total)}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    {pointsPage.more}
                  </section>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="glass rounded-3xl p-5 text-sm text-slate-400">Elige un cliente para ver compras y deuda{loyalty ? ' y puntos' : ''}.</p>
        )}
      </div>
      {payTicket && settings ? <CreditPaymentTicket payment={payTicket} settings={settings as AppSettings} justPaid onClose={() => setPayTicket(null)} onWidthChange={(width) => void saveTicketWidth(width)} /> : null}
    </div>
  )
}
